// VANGAR — Babylon.js 9 + Havok physics connection demo
// All assets procedural (no external downloads): gradient sky, grid ground, wood/metal/gold PBR.

import {
  ArcRotateCamera,
  Color3,
  Color4,
  DefaultRenderingPipeline,
  DirectionalLight,
  DynamicTexture,
  Engine,
  GlowLayer,
  HemisphericLight,
  ImageProcessingConfiguration,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  PhysicsAggregate,
  PhysicsShapeType,
  PointerEventTypes,
  Scene,
  ShaderMaterial,
  ShadowGenerator,
  Texture,
  Vector3,
} from "@babylonjs/core";
import HavokPhysics from "@babylonjs/havok";

const canvas = document.getElementById("renderCanvas");
const loadingEl = document.getElementById("loading");
const fpsEl = document.getElementById("fps");
const bodiesEl = document.getElementById("bodies");
const meshesEl = document.getElementById("meshes");

const engine = new Engine(canvas, true, {
  stencil: true,
  adaptToDeviceRatio: true,
  powerPreference: "high-performance",
});

async function main() {
  const scn = new Scene(engine);
  scn.clearColor = new Color4(0.02, 0.03, 0.05, 1);
  scn.fogMode = Scene.FOGMODE_EXP2;
  scn.fogDensity = 0.0075;
  scn.fogColor = new Color3(0.16, 0.14, 0.13);

  // ---------- Procedural equirect environment (for PBR reflections) ----------
  const envTex = new DynamicTexture(
    "envEquirect",
    { width: 512, height: 256 },
    scn,
    false
  );
  {
    const ctx = envTex.getContext();
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0.0, "#0b1830"); // zenith deep blue
    g.addColorStop(0.45, "#3a4a66");
    g.addColorStop(0.55, "#b98a4e"); // warm horizon
    g.addColorStop(0.62, "#5a4632");
    g.addColorStop(1.0, "#14110d"); // ground
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 256);
    // sun blob
    const sun = ctx.createRadialGradient(128, 96, 4, 128, 96, 70);
    sun.addColorStop(0, "rgba(255,240,200,1)");
    sun.addColorStop(0.25, "rgba(255,210,140,0.75)");
    sun.addColorStop(1, "rgba(255,190,120,0)");
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, 512, 256);
    // subtle cool bounce from opposite side
    const bounce = ctx.createRadialGradient(384, 120, 8, 384, 120, 110);
    bounce.addColorStop(0, "rgba(120,160,220,0.35)");
    bounce.addColorStop(1, "rgba(120,160,220,0)");
    ctx.fillStyle = bounce;
    ctx.fillRect(0, 0, 512, 256);
  }
  envTex.update(false);
  envTex.wrapS = envTex.wrapT = Texture.CLAMP_ADDRESSMODE;
  scn.environmentTexture = envTex;

  // ---------- Sky dome (gradient shader) ----------
  const sky = MeshBuilder.CreateSphere("sky", { diameter: 480, segments: 16, sideOrientation: Mesh.BACKSIDE }, scn);
  const skyMat = new ShaderMaterial("skyMat", scn, {
    vertex: `
      precision highp float;
      attribute vec3 position;
      uniform mat4 worldViewProjection;
      varying vec3 vPos;
      void main() {
        vPos = position;
        gl_Position = worldViewProjection * vec4(position, 1.0);
      }`,
    fragment: `
      precision highp float;
      varying vec3 vPos;
      void main() {
        float h = normalize(vPos).y;
        vec3 zenith  = vec3(0.023, 0.043, 0.10);
        vec3 mid     = vec3(0.16, 0.20, 0.30);
        vec3 horizon = vec3(0.62, 0.45, 0.26);
        vec3 ground  = vec3(0.07, 0.06, 0.05);
        vec3 col;
        if (h >= 0.0) {
          col = mix(horizon, mix(mid, zenith, smoothstep(0.12, 0.85, h)), smoothstep(0.0, 0.22, h));
        } else {
          col = mix(horizon, ground, smoothstep(0.0, 0.35, -h));
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
  }, {
    attributes: ["position"],
    uniforms: ["worldViewProjection"],
  });
  skyMat.backFaceCulling = false;
  skyMat.fogEnabled = false;
  sky.material = skyMat;
  sky.infiniteDistance = true;
  sky.isPickable = false;

  // ---------- Lights & shadows ----------
  const sun = new DirectionalLight("sun", new Vector3(-0.55, -1, 0.35), scn);
  sun.position = new Vector3(30, 55, -22);
  sun.intensity = 3.1;
  sun.diffuse = new Color3(1.0, 0.92, 0.78);
  sun.specular = new Color3(1.0, 0.9, 0.75);

  const shadows = new ShadowGenerator(2048, sun);
  shadows.usePercentageCloserFiltering = true;
  shadows.filteringQuality = ShadowGenerator.QUALITY_HIGH;
  shadows.bias = 0.0008;
  shadows.normalBias = 0.012;

  const fill = new HemisphericLight("fill", new Vector3(0.1, 1, 0.05), scn);
  fill.intensity = 0.55;
  fill.diffuse = new Color3(0.55, 0.65, 0.85);
  fill.groundColor = new Color3(0.18, 0.13, 0.09);

  // ---------- Ground with procedural grid texture ----------
  const groundTex = new DynamicTexture("groundTex", { width: 1024, height: 1024 }, scn, true);
  {
    const ctx = groundTex.getContext();
    ctx.fillStyle = "#1b1e24";
    ctx.fillRect(0, 0, 1024, 1024);
    // speckle noise
    for (let i = 0; i < 5200; i++) {
      const v = 24 + Math.random() * 26;
      ctx.fillStyle = `rgba(${v + 6},${v + 8},${v + 12},0.55)`;
      ctx.fillRect(Math.random() * 1024, Math.random() * 1024, 2, 2);
    }
    // faint gold grid
    ctx.strokeStyle = "rgba(212,175,55,0.16)";
    ctx.lineWidth = 2;
    for (let i = 0; i <= 1024; i += 128) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 1024); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(1024, i); ctx.stroke();
    }
    ctx.strokeStyle = "rgba(212,175,55,0.30)";
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, 1020, 1020);
    groundTex.update(false);
    groundTex.wrapS = groundTex.wrapT = Texture.WRAP_ADDRESSMODE;
    groundTex.uScale = groundTex.vScale = 10;
  }
  const ground = MeshBuilder.CreateGround("ground", { width: 240, height: 240, subdivisions: 2 }, scn);
  const groundMat = new PBRMaterial("groundMat", scn);
  groundMat.albedoTexture = groundTex;
  groundMat.metallic = 0.05;
  groundMat.roughness = 0.92;
  ground.material = groundMat;
  ground.receiveShadows = true;
  ground.isPickable = true;

  // ---------- PBR materials ----------
  const goldMat = new PBRMaterial("goldMat", scn);
  goldMat.albedoColor = new Color3(0.95, 0.72, 0.28);
  goldMat.metallic = 0.95;
  goldMat.roughness = 0.28;
  goldMat.emissiveColor = new Color3(0.14, 0.09, 0.015);

  const steelMat = new PBRMaterial("steelMat", scn);
  steelMat.albedoColor = new Color3(0.62, 0.65, 0.7);
  steelMat.metallic = 0.9;
  steelMat.roughness = 0.35;

  const woodTex = new DynamicTexture("woodTex", { width: 256, height: 256 }, scn, true);
  {
    const ctx = woodTex.getContext();
    ctx.fillStyle = "#6b4a2c";
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 32) {
      ctx.fillStyle = "rgba(40,24,12,0.85)";
      ctx.fillRect(0, y, 256, 4);
      ctx.fillStyle = "rgba(255,220,170,0.10)";
      ctx.fillRect(0, y + 4, 256, 2);
    }
    for (let i = 0; i < 700; i++) {
      ctx.fillStyle = `rgba(50,30,16,${0.15 + Math.random() * 0.3})`;
      ctx.fillRect(Math.random() * 256, Math.random() * 256, 14 + Math.random() * 30, 1.5);
    }
    woodTex.update(false);
    woodTex.wrapS = woodTex.wrapT = Texture.WRAP_ADDRESSMODE;
  }
  const woodMat = new PBRMaterial("woodMat", scn);
  woodMat.albedoTexture = woodTex;
  woodMat.albedoColor = new Color3(1, 1, 1);
  woodMat.metallic = 0.0;
  woodMat.roughness = 0.78;

  const stoneMat = new PBRMaterial("stoneMat", scn);
  stoneMat.albedoColor = new Color3(0.42, 0.44, 0.48);
  stoneMat.metallic = 0.0;
  stoneMat.roughness = 0.85;

  // ---------- Hero: rotating gold torus knot ----------
  const hero = MeshBuilder.CreateTorusKnot("hero", { radius: 2.1, tube: 0.62, radialSegments: 140, tubularSegments: 40, p: 2, q: 3 }, scn);
  hero.position = new Vector3(0, 7.4, 0);
  hero.material = goldMat;
  hero.receiveShadows = true;
  shadows.addShadowCaster(hero);
  hero.isPickable = false;

  // pedestal
  const pedestal = MeshBuilder.CreateCylinder("pedestal", { diameter: 6.4, height: 1.1, tessellation: 48 }, scn);
  pedestal.position = new Vector3(0, 0.55, 0);
  pedestal.material = stoneMat;
  pedestal.receiveShadows = true;
  shadows.addShadowCaster(pedestal);

  // ---------- Havok physics ----------
  let physicsReady = false;
  let bodyCount = 0;
  const dynamicBodies = []; // {mesh, aggregate}
  const MAX_BODIES = 70;

  try {
    const havok = await HavokPhysics();
    const plugin = new HavokPlugin(undefined, havok);
    scn.enablePhysics(new Vector3(0, -9.81, 0), plugin);
    physicsReady = true;
  } catch (err) {
    console.error("Havok init failed:", err);
    document.querySelector("#hint").textContent = "فیزیک Havok بارگذاری نشد — صحنه در حالت گرافیکی ادامه دارد";
  }

  function trackBody(mesh, aggregate) {
    dynamicBodies.push({ mesh, aggregate });
    bodyCount = dynamicBodies.length;
    if (dynamicBodies.length > MAX_BODIES) {
      const old = dynamicBodies.shift();
      try { old.aggregate.dispose(); } catch (_) {}
      old.mesh.dispose();
      bodyCount = dynamicBodies.length;
    }
  }

  function spawnBox(position) {
    if (!physicsReady) return null;
    const size = 0.7 + Math.random() * 0.7;
    const box = MeshBuilder.CreateBox("crate", { size }, scn);
    box.position = position.clone();
    box.rotation = new Vector3(Math.random() * 0.6, Math.random() * Math.PI, Math.random() * 0.6);
    box.material = Math.random() < 0.3 ? goldMat : woodMat;
    box.receiveShadows = true;
    shadows.addShadowCaster(box);
    const agg = new PhysicsAggregate(box, PhysicsShapeType.BOX, { mass: 1.2, restitution: 0.2, friction: 0.65 }, scn);
    trackBody(box, agg);
    return box;
  }

  function spawnSphere(position) {
    if (!physicsReady) return null;
    const r = 0.4 + Math.random() * 0.5;
    const ball = MeshBuilder.CreateSphere("ball", { diameter: r * 2, segments: 20 }, scn);
    ball.position = position.clone();
    ball.material = Math.random() < 0.5 ? steelMat : goldMat;
    ball.receiveShadows = true;
    shadows.addShadowCaster(ball);
    const agg = new PhysicsAggregate(ball, PhysicsShapeType.SPHERE, { mass: 1.0, restitution: 0.55, friction: 0.4 }, scn);
    trackBody(ball, agg);
    return ball;
  }

  function spawnIngot(position) {
    if (!physicsReady) return null;
    const ingot = MeshBuilder.CreateBox("ingot", { width: 1.3, height: 0.45, depth: 0.7 }, scn);
    ingot.position = position.clone();
    ingot.rotation.y = Math.random() * Math.PI;
    ingot.material = goldMat;
    ingot.receiveShadows = true;
    shadows.addShadowCaster(ingot);
    const agg = new PhysicsAggregate(ingot, PhysicsShapeType.BOX, { mass: 0.9, restitution: 0.15, friction: 0.7 }, scn);
    trackBody(ingot, agg);
    return ingot;
  }

  if (physicsReady) {
    // static ground body
    new PhysicsAggregate(ground, PhysicsShapeType.BOX, { mass: 0, restitution: 0.1, friction: 0.8 }, scn);

    // initial pyramid of crates
    const baseY = 3.2;
    for (let layer = 0; layer < 5; layer++) {
      const n = 5 - layer;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          spawnBox(new Vector3(
            (i - (n - 1) / 2) * 1.15 + (Math.random() - 0.5) * 0.06,
            baseY + layer * 1.12,
            (j - (n - 1) / 2) * 1.15 + (Math.random() - 0.5) * 0.06
          ));
        }
      }
    }
    // scattered balls & ingots
    for (let k = 0; k < 6; k++) {
      spawnSphere(new Vector3(-7 + Math.random() * 14, 9 + Math.random() * 5, -7 + Math.random() * 14));
    }
    for (let k = 0; k < 5; k++) {
      spawnIngot(new Vector3(-5 + Math.random() * 10, 12 + Math.random() * 4, -5 + Math.random() * 10));
    }

    // gentle ambient rain keeps the scene alive
    setInterval(() => {
      const x = (Math.random() - 0.5) * 16;
      const z = (Math.random() - 0.5) * 16;
      const roll = Math.random();
      if (roll < 0.5) spawnBox(new Vector3(x, 16, z));
      else if (roll < 0.8) spawnSphere(new Vector3(x, 16, z));
      else spawnIngot(new Vector3(x, 16, z));
    }, 2800);
  }

  // ---------- Click / tap: spawn at pointer ----------
  scn.onPointerObservable.add((pointerInfo) => {
    if (pointerInfo.type !== PointerEventTypes.POINTERDOWN || !physicsReady) return;
    const pick = scn.pick(scn.pointerX, scn.pointerY, (m) => m === ground || m.name === "crate" || m.name === "ball" || m.name === "ingot" || m.name === "pedestal");
    const pt = pick?.hit ? pick.pickedPoint : new Vector3((Math.random() - 0.5) * 8, 12, (Math.random() - 0.5) * 8);
    const spawn = pt.clone();
    spawn.y = Math.max(spawn.y + 7, 9);
    const roll = Math.random();
    if (roll < 0.45) spawnBox(spawn);
    else if (roll < 0.75) spawnSphere(spawn);
    else spawnIngot(spawn);
  });

  // ---------- Camera ----------
  const camera = new ArcRotateCamera("cam", -Math.PI / 2.1, 1.12, 30, new Vector3(0, 4.2, 0), scn);
  camera.attachControl(canvas, true);
  camera.lowerRadiusLimit = 12;
  camera.upperRadiusLimit = 65;
  camera.lowerBetaLimit = 0.35;
  camera.upperBetaLimit = 1.45;
  camera.wheelDeltaPercentage = 0.012;
  camera.panningSensibility = 0;
  camera.minZ = 0.3;
  camera.useAutoRotationBehavior = true;
  camera.autoRotationBehavior.idleRotationSpeed = 0.14;
  camera.autoRotationBehavior.idleRotationWaitTime = 3500;
  camera.autoRotationBehavior.idleRotationSpinupTime = 2500;

  // ---------- Post-processing ----------
  const pipeline = new DefaultRenderingPipeline("cinema", true, scn, [camera]);
  pipeline.fxaaEnabled = true;
  pipeline.bloomEnabled = true;
  pipeline.bloomThreshold = 0.82;
  pipeline.bloomWeight = 0.5;
  pipeline.bloomScale = 0.55;
  pipeline.bloomKernel = 64;
  pipeline.grainEnabled = true;
  pipeline.grain.intensity = 6.5;
  pipeline.grain.animated = true;
  pipeline.vignetteEnabled = true;
  pipeline.vignetteWeight = 1.7;
  pipeline.vignetteStretch = 0.4;
  pipeline.toneMappingEnabled = true;
  pipeline.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  pipeline.imageProcessing.contrast = 1.22;
  pipeline.imageProcessing.exposure = 1.12;

  const glow = new GlowLayer("glow", scn);
  glow.intensity = 0.55;

  // ---------- Stats HUD ----------
  let statTimer = 0;
  scn.onBeforeRenderObservable.add(() => {
    statTimer++;
    if (statTimer % 30 === 0) {
      fpsEl.textContent = engine.getFps().toFixed(0);
      bodiesEl.textContent = String(bodyCount);
      meshesEl.textContent = String(scn.meshes.length);
    }
  });

  // ---------- Render loop ----------
  let firstFrame = true;
  engine.runRenderLoop(() => {
    scn.render();
    if (firstFrame) {
      firstFrame = false;
      setTimeout(() => loadingEl.classList.add("hide"), 350);
    }
  });

  window.addEventListener("resize", () => engine.resize());
}

main().catch((err) => {
  console.error(err);
  loadingEl.innerHTML = '<div style="color:#e8c65a">خطا در راه‌اندازی: ' + (err?.message || err) + "</div>";
});
