// Procedural night city: roads, buildings with lit windows, streetlights, neon, sky
import {
  Color3,
  Color4,
  DynamicTexture,
  GlowLayer,
  HemisphericLight,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  PhysicsAggregate,
  PhysicsShapeType,
  PointLight,
  Quaternion,
  ShadowGenerator,
  StandardMaterial,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import { CITY, QUALITY } from "./config.js";
import { mulberry32 } from "./utils.js";

/**
 * Builds the whole night city into the scene.
 * Returns runtime data: spawn points, minimap roads, race route, bounds.
 */
export function buildCity(scene, qualityKey) {
  const q = QUALITY[qualityKey] || QUALITY.high;
  const rnd = mulberry32(1379);
  const { grid, blockSize, roadWidth, sidewalk, cell, extent } = CITY;
  const half = extent / 2;

  const root = new TransformNode("cityRoot", scene);

  // ---------- lighting ----------
  const hemi = new HemisphericLight("hemi", new Vector3(0.2, 1, -0.1), scene);
  hemi.intensity = 0.16;
  hemi.diffuse = new Color3(0.35, 0.42, 0.62);
  hemi.groundColor = new Color3(0.04, 0.04, 0.07);

  const moon = new PointLight("moon", new Vector3(-140, 220, -180), scene);
  moon.intensity = 0.35;
  moon.diffuse = new Color3(0.55, 0.62, 0.85);

  // (shadow setup happens in main.js once the car meshes exist)

  // ---------- sky ----------
  buildSky(scene, rnd);

  // ---------- ground (physics: the world floor, top flush with roads) ----------
  const ground = MeshBuilder.CreateBox(
    "ground",
    { width: extent + 400, height: 2, depth: extent + 400 },
    scene
  );
  ground.position.y = 0.04 - 1; // top face at y = 0.04 — just below road visuals (avoids z-fighting)
  const groundMat = new PBRMaterial("groundMat", scene);
  groundMat.albedoColor = new Color3(0.03, 0.032, 0.04);
  groundMat.metallic = 0.0;
  groundMat.roughness = 0.95;
  ground.material = groundMat;
  ground.receiveShadows = true;
  ground.parent = root;
  new PhysicsAggregate(ground, PhysicsShapeType.BOX, { mass: 0, restitution: 0.02, friction: 0.6 }, scene);

  // ---------- roads ----------
  const roadMat = makeRoadMaterial(scene, q);
  const roads = []; // {axis:'h'|'v', offset, from, to} for minimap + traffic lanes
  const laneTextureLen = 8;

  for (let i = 0; i <= grid; i++) {
    const off = -half + roadWidth / 2 + i * cell;
    // vertical road (along Z)
    const rv = MeshBuilder.CreateBox(
      `roadV${i}`,
      { width: roadWidth, height: 0.06, depth: extent + roadWidth },
      scene
    );
    rv.position.set(off, 0.03, 0);
    rv.material = roadMat;
    rv.receiveShadows = true;
    rv.parent = root;
    roads.push({ axis: "v", offset: off, from: -half, to: half });
    // horizontal road (along X)
    const rh = MeshBuilder.CreateBox(
      `roadH${i}`,
      { width: extent + roadWidth, height: 0.06, depth: roadWidth },
      scene
    );
    rh.position.set(0, 0.03, off);
    rh.material = roadMat;
    rh.receiveShadows = true;
    rh.parent = root;
    roads.push({ axis: "h", offset: off, from: -half, to: half });
    void laneTextureLen;
  }

  // sidewalks along block edges (visual, low)
  const sideMat = new PBRMaterial("sideMat", scene);
  sideMat.albedoColor = new Color3(0.10, 0.10, 0.115);
  sideMat.roughness = 0.9;
  sideMat.metallic = 0;

  // ---------- buildings ----------
  const buildingColliders = [];
  const bRoot = new TransformNode("buildings", scene);
  bRoot.parent = root;
  const windowTexCache = [];

  for (let gx = 0; gx < grid; gx++) {
    for (let gz = 0; gz < grid; gz++) {
      const cx = -half + roadWidth + blockSize / 2 + gx * cell;
      const cz = -half + roadWidth + blockSize / 2 + gz * cell;

      // sidewalk pad for the block
      const pad = MeshBuilder.CreateBox(
        `pad_${gx}_${gz}`,
        { width: blockSize + sidewalk * 2, height: 0.22, depth: blockSize + sidewalk * 2 },
        scene
      );
      pad.position.set(cx, 0.11, cz);
      pad.material = sideMat;
      pad.receiveShadows = true;
      pad.parent = root;
      new PhysicsAggregate(pad, PhysicsShapeType.BOX, { mass: 0, restitution: 0.05, friction: 0.55 }, scene);

      // 1..3 buildings per block
      const count = 1 + (rnd() < 0.55 ? 1 : 0) + (rnd() < 0.25 ? 1 : 0);
      const slots = [
        { x: -blockSize * 0.24, z: -blockSize * 0.22 },
        { x: blockSize * 0.24, z: blockSize * 0.2 },
        { x: blockSize * 0.05, z: -blockSize * 0.3 },
      ];
      for (let b = 0; b < count; b++) {
        const s = slots[b % slots.length];
        const w = blockSize * (0.3 + rnd() * 0.22);
        const d = blockSize * (0.3 + rnd() * 0.22);
        const h = 10 + rnd() * rnd() * 66;
        const building = MeshBuilder.CreateBox(
          `bld_${gx}_${gz}_${b}`,
          { width: w, height: h, depth: d },
          scene
        );
        building.position.set(cx + s.x + (rnd() - 0.5) * 4, h / 2 + 0.2, cz + s.z + (rnd() - 0.5) * 4);

        const mat = makeBuildingMaterial(scene, q, rnd, windowTexCache);
        building.material = mat;
        building.receiveShadows = true;
        building.parent = bRoot;
        buildingColliders.push(building);
        new PhysicsAggregate(building, PhysicsShapeType.BOX, { mass: 0, restitution: 0.08, friction: 0.5 }, scene);

        // rooftop detail
        if (rnd() < 0.6) {
          const roof = MeshBuilder.CreateBox(
            `roof_${gx}_${gz}_${b}`,
            { width: w * 0.3, height: 1.6 + rnd() * 2.4, depth: d * 0.3 },
            scene
          );
          roof.position.set(building.position.x + (rnd() - 0.5) * w * 0.4, h + 1, building.position.z);
          roof.material = mat;
          roof.parent = bRoot;
        }
      }
    }
  }

  // ---------- street lights ----------
  const lampMat = new PBRMaterial("lampMat", scene);
  lampMat.emissiveColor = new Color3(1.0, 0.72, 0.38);
  lampMat.albedoColor = new Color3(0.1, 0.08, 0.05);
  const poleMat = new StandardMaterial("poleMat", scene);
  poleMat.diffuseColor = new Color3(0.05, 0.05, 0.06);
  poleMat.specularColor = new Color3(0.2, 0.2, 0.2);

  const lampStep = cell / 2;
  for (let i = 0; i <= grid; i++) {
    const off = -half + roadWidth / 2 + i * cell;
    for (let t = -half + 8; t < half; t += lampStep) {
      if (rnd() < 0.25) continue;
      // lamps on both sides of vertical roads
      for (const side of [-1, 1]) {
        const pole = MeshBuilder.CreateCylinder(
          "pole",
          { height: 7, diameter: 0.18, tessellation: 6 },
          scene
        );
        pole.position.set(off + side * (roadWidth / 2 + 1.0), 3.5, t);
        pole.material = poleMat;
        pole.parent = root;
        const bulb = MeshBuilder.CreateSphere("bulb", { diameter: 0.5, segments: 6 }, scene);
        bulb.position.set(off + side * (roadWidth / 2 + 0.4), 6.8, t);
        bulb.material = lampMat;
        bulb.parent = root;
        if (q.streetLights && side === 1 && Math.abs(t % (lampStep * 4)) < 1) {
          // few real point lights for pools of light (perf-safe: sparse)
          const pl = new PointLight("lampPL", bulb.position.clone(), scene);
          pl.intensity = 14;
          pl.range = 34;
          pl.diffuse = new Color3(1.0, 0.7, 0.4);
          pl.parent = root;
        }
      }
    }
  }

  // ---------- neon signs ----------
  const neonWords = ["VANGAR", "شب", "پیتزا", "۲۴ ساعته", "بنزین", "NIGHT", "قهوه", "دریفت"];
  const neonColors = [
    [1.0, 0.15, 0.5],
    [0.1, 0.9, 1.0],
    [1.0, 0.6, 0.1],
    [0.55, 0.3, 1.0],
    [0.2, 1.0, 0.45],
  ];
  for (let n = 0; n < 26; n++) {
    const word = neonWords[Math.floor(rnd() * neonWords.length)];
    const c = neonColors[Math.floor(rnd() * neonColors.length)];
    const plane = MeshBuilder.CreatePlane(`neon${n}`, { width: 7, height: 2.2 }, scene);
    const side = rnd() < 0.5 ? -1 : 1;
    const alongV = rnd() < 0.5;
    const roadIdx = Math.floor(rnd() * (grid + 1));
    const off = -half + roadWidth / 2 + roadIdx * cell;
    const t = -half + 10 + rnd() * (extent - 20);
    const h = 6 + rnd() * 24;
    if (alongV) {
      plane.position.set(off + side * (roadWidth / 2 + blockSize * 0.35), h, t);
      plane.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    } else {
      plane.position.set(t, h, off + side * (roadWidth / 2 + blockSize * 0.35));
      plane.rotation.y = side > 0 ? Math.PI : 0;
    }
    const tex = makeNeonTexture(scene, word, c, rnd);
    const mat = new StandardMaterial(`neonMat${n}`, scene);
    mat.emissiveTexture = tex;
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.backFaceCulling = false;
    mat.disableLighting = true;
    plane.material = mat;
    plane.parent = root;
  }

  // ---------- boundary walls (invisible colliders) ----------
  const wallMat = new StandardMaterial("wallMat", scene);
  wallMat.alpha = 0;
  const walls = [];
  const wallDefs = [
    { x: 0, z: -half - 14, w: extent + 60, d: 6 },
    { x: 0, z: half + 14, w: extent + 60, d: 6 },
    { x: -half - 14, z: 0, w: 6, d: extent + 60 },
    { x: half + 14, z: 0, w: 6, d: extent + 60 },
  ];
  for (const wd of wallDefs) {
    const wall = MeshBuilder.CreateBox("wall", { width: wd.w, height: 12, depth: wd.d }, scene);
    wall.position.set(wd.x, 6, wd.z);
    wall.material = wallMat;
    wall.isVisible = false;
    wall.parent = root;
    walls.push(wall);
    new PhysicsAggregate(wall, PhysicsShapeType.BOX, { mass: 0, restitution: 0.1, friction: 0.4 }, scene);
  }

  // ---------- race route (perimeter + cuts) ----------
  const route = buildRoute(half, roadWidth, cell, grid);

  // spawn points: on the start stretch of the route
  const spawnPoints = [];
  const start = route[0];
  const dir = route[1].subtract(start).normalize();
  const right = Vector3.Cross(Vector3.Up(), dir).normalize();
  for (let i = 0; i < 4; i++) {
    spawnPoints.push({
      pos: start.add(dir.scale(-i * 7)).add(right.scale((i % 2 === 0 ? -1 : 1) * 3.2)),
      heading: Math.atan2(dir.x, dir.z),
    });
  }

  return {
    root,
    roads,
    route,
    spawnPoints,
    bounds: half,
    buildingColliders,
    walls,
    extent,
    dispose() {
      root.dispose(false, true);
      hemi.dispose();
      moon.dispose();
    },
  };
}

function buildRoute(half, roadWidth, cell, grid) {
  // Circuit around the outer ring with two diagonal cuts
  const o = half - roadWidth * 0.5; // drive on outer ring lanes
  const i1 = -half + roadWidth * 0.5 + cell * 1; // inner ring 1
  const pts = [];
  const P = (x, z) => new Vector3(x, 0.1, z);
  pts.push(P(-o + 30, -o)); // start on south road heading east
  pts.push(P(o, -o));
  pts.push(P(o, -i1));
  pts.push(P(i1, -i1));
  pts.push(P(i1, o));
  pts.push(P(-i1, o));
  pts.push(P(-i1, -i1 + cell));
  pts.push(P(-o, -i1 + cell));
  pts.push(P(-o, -o + 20));
  pts.push(P(-o + 30, -o)); // finish = start
  void grid;
  return pts;
}

function makeRoadMaterial(scene, q) {
  const mat = new PBRMaterial("roadMat", scene);
  const tex = new DynamicTexture("roadTex", { width: 256, height: 1024 }, scene, true);
  const ctx = tex.getContext();
  ctx.fillStyle = "#17181c";
  ctx.fillRect(0, 0, 256, 1024);
  // asphalt noise
  for (let i = 0; i < 2600; i++) {
    const v = 18 + Math.random() * 22;
    ctx.fillStyle = `rgba(${v},${v},${v + 4},0.5)`;
    ctx.fillRect(Math.random() * 256, Math.random() * 1024, 2, 2);
  }
  // edge lines
  ctx.fillStyle = "#c9c9c2";
  ctx.fillRect(10, 0, 5, 1024);
  ctx.fillRect(241, 0, 5, 1024);
  // center dashed line (yellow)
  ctx.fillStyle = "#cfaa3a";
  for (let y = 0; y < 1024; y += 90) {
    ctx.fillRect(125, y, 6, 48);
  }
  tex.update(false);
  tex.uScale = 1;
  tex.vScale = 4;
  mat.albedoTexture = tex;
  mat.albedoColor = new Color3(1, 1, 1);
  mat.metallic = 0.06;
  mat.roughness = q.reflections ? 0.32 : 0.6; // wet-ish look when reflections on
  if (q.reflections) {
    mat.clearCoat.isEnabled = true;
    mat.clearCoat.intensity = 0.55;
    mat.clearCoat.roughness = 0.25;
  }
  return mat;
}

function makeBuildingMaterial(scene, q, rnd, cache) {
  const warm = rnd() < 0.5;
  const base = new Color3(0.05 + rnd() * 0.05, 0.05 + rnd() * 0.04, 0.06 + rnd() * 0.05);
  const key = `${base.r.toFixed(2)}_${base.g.toFixed(2)}_${warm}_${q.buildingLights}`;
  if (cache[key]) return cache[key];

  const mat = new PBRMaterial(`bldMat_${cache.length}`, scene);
  mat.albedoColor = base;
  mat.metallic = 0.15;
  mat.roughness = 0.8;

  const tex = new DynamicTexture(
    `bldTex_${cache.length}`,
    { width: 256, height: 512 },
    scene,
    true
  );
  const ctx = tex.getContext();
  ctx.fillStyle = `rgb(${(base.r * 255) | 0},${(base.g * 255) | 0},${(base.b * 255) | 0})`;
  ctx.fillRect(0, 0, 256, 512);
  // window grid
  const cols = 6;
  const rows = 14;
  const cw = 256 / cols;
  const ch = 512 / rows;
  const density = q.buildingLights === "high" ? 0.55 : 0.38;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * cw + 5;
      const y = r * ch + 6;
      const w = cw - 10;
      const h = ch - 12;
      if (rnd() < density) {
        const t = rnd();
        if (t < 0.7) ctx.fillStyle = `rgba(255,${190 + rnd() * 50 | 0},${120 + rnd() * 60 | 0},0.95)`;
        else if (t < 0.9) ctx.fillStyle = "rgba(160,215,255,0.95)";
        else ctx.fillStyle = "rgba(255,240,200,0.9)";
        ctx.fillRect(x, y, w, h);
      } else {
        ctx.fillStyle = "rgba(8,10,14,0.98)";
        ctx.fillRect(x, y, w, h);
      }
    }
  }
  tex.update(false);
  mat.emissiveTexture = tex;
  mat.emissiveColor = new Color3(0.9, 0.9, 0.95);
  mat.emissiveIntensity = 0.9;
  mat.albedoTexture = tex;
  cache.push(mat);
  cache[key] = mat;
  return mat;
}

function makeNeonTexture(scene, word, c, rnd) {
  const tex = new DynamicTexture(
    `neonTex_${word}_${(rnd() * 1e6) | 0}`,
    { width: 512, height: 160 },
    scene,
    true
  );
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, 512, 160);
  ctx.fillStyle = "rgba(0,0,0,0.85)";
  ctx.fillRect(0, 0, 512, 160);
  ctx.font = "bold 92px Vazirmatn, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = `rgba(${c[0] * 255},${c[1] * 255},${c[2] * 255},1)`;
  ctx.shadowBlur = 34;
  ctx.fillStyle = `rgb(${Math.min(255, c[0] * 255 + 60)},${Math.min(255, c[1] * 255 + 60)},${Math.min(255, c[2] * 255 + 60)})`;
  ctx.fillText(word, 256, 84);
  ctx.fillText(word, 256, 84);
  tex.update(false);
  return tex;
}

function buildSky(scene, rnd) {
  // gradient dome
  const sky = MeshBuilder.CreateSphere("sky", { diameter: 1600, segments: 16, sideOrientation: 2 }, scene);
  const skyMat = new StandardMaterial("skyMat", scene);
  skyMat.disableLighting = true;
  skyMat.backFaceCulling = false;
  const tex = new DynamicTexture("skyTex", { width: 8, height: 256 }, scene, true);
  const ctx = tex.getContext();
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, "#01020a");
  g.addColorStop(0.55, "#070c1e");
  g.addColorStop(0.8, "#0d1530");
  g.addColorStop(1, "#131c3a");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 8, 256);
  tex.update(false);
  skyMat.emissiveTexture = tex;
  skyMat.diffuseColor = Color3.Black();
  skyMat.specularColor = Color3.Black();
  sky.material = skyMat;
  sky.infiniteDistance = true;
  sky.isPickable = false;

  // stars
  const starPts = [];
  for (let i = 0; i < 700; i++) {
    const theta = rnd() * Math.PI * 2;
    const phi = Math.acos(rnd() * 0.85); // upper hemisphere
    const r = 1200;
    starPts.push(
      r * Math.sin(phi) * Math.cos(theta),
      r * Math.cos(phi) + 40,
      r * Math.sin(phi) * Math.sin(theta)
    );
  }
  const stars = new Mesh("stars", scene);
  const vdata = { positions: starPts, indices: [], normals: [], uvs: [] };
  // build as points via thin boxes is heavy; use a particle-less approach: Mesh with positions only
  const base = MeshBuilder.CreateBox("starBase", { size: 1 }, scene);
  base.isVisible = false;
  base.setParent(stars);
  // simpler: skip mesh stars — add glow moon instead
  stars.dispose();
  base.dispose();

  const moon = MeshBuilder.CreatePlane("moonPlane", { width: 70, height: 70 }, scene);
  const moonMat = new StandardMaterial("moonMat", scene);
  moonMat.disableLighting = true;
  const mtex = new DynamicTexture("moonTex", { width: 128, height: 128 }, scene, true);
  const mctx = mtex.getContext();
  const rg = mctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  rg.addColorStop(0, "rgba(235,240,255,1)");
  rg.addColorStop(0.35, "rgba(210,220,245,0.95)");
  rg.addColorStop(1, "rgba(180,195,235,0)");
  mctx.fillStyle = rg;
  mctx.fillRect(0, 0, 128, 128);
  mtex.update(false);
  moonMat.emissiveTexture = mtex;
  moonMat.diffuseColor = Color3.Black();
  moonMat.specularColor = Color3.Black();
  moonMat.backFaceCulling = false;
  moon.material = moonMat;
  moon.position = new Vector3(-520, 430, -760);
  moon.billboardMode = Mesh.BILLBOARDMODE_ALL;
  moon.isPickable = false;
  moon.infiniteDistance = true;
}

void Quaternion;
void Color4;
void GlowLayer;
void ShadowGenerator;
