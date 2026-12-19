// زمین بازی — دو جزیره بسیار بزرگ با جزئیات ماهواره‌ای
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

export const WORLD = 60000;          // اندازه کل نقشه (بسیار بزرگ)
export const SEA_LEVEL = 0;

export const ISLANDS = [
  { key: 'home',   name: 'جزیره شما',     cx: -14000, cz: 3800,  r: 10800, h: 1500, side: 'player' },
  { key: 'enemy',  name: 'جزیره دشمن',    cx:  14800, cz: -5000, r: 11600, h: 1650, side: 'enemy'  },
];

// مراکز شهری (ناحیه‌های مسطح برای ساختمان‌سازی)
export const FLAT_ZONES = [
  // جزیره خودی
  { isl: 'home', x: -15100, z: 2000,  r: 2550 },   // 0 مرکز شهر
  { isl: 'home', x: -16770, z: 6430,  r: 2000 },   // 1 شهر بندری
  { isl: 'home', x: -17460, z: 7260,  r: 1730 },   // 2 شهرک صنعتی
  { isl: 'home', x: -12200, z: 1445,  r: 1590 },   // 3 فرودگاه
  // جزیره دشمن
  { isl: 'enemy', x: 16040, z: -6380, r: 2760 },   // 0 پایتخت دشمن
  { isl: 'enemy', x: 12450, z: -2650, r: 2000 },   // 1 شهر بندری دشمن
  { isl: 'enemy', x: 18670, z: -2100, r: 1730 },   // 2 پایگاه صنعتی-نظامی دشمن
  { isl: 'enemy', x: 14390, z: -9280, r: 1590 },   // 3 فرودگاه دشمن
  // پایگاه‌های نظامی (جدید)
  { isl: 'home', x: -11400, z: 7700,  r: 1650 },   // 4 پایگاه نظامی شما
  { isl: 'enemy', x: 11900, z: -8700, r: 1650 },   // 4 پایگاه نظامی دشمن
];

/* ---------------- نویز ---------------- */
function hash2(x, y) {
  let n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, oct = 5, lac = 2.02, gain = 0.5) {
  let amp = 0.5, f = 1, sum = 0, norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += amp * vnoise(x * f, y * f);
    norm += amp;
    amp *= gain; f *= lac;
  }
  return sum / norm;
}
function ridged(x, y, oct = 4) {
  let amp = 0.5, f = 1, sum = 0, norm = 0;
  for (let i = 0; i < oct; i++) {
    const n = 1 - Math.abs(2 * vnoise(x * f, y * f) - 1);
    sum += amp * n * n;
    norm += amp;
    amp *= 0.52; f *= 2.1;
  }
  return sum / norm;
}
const S = 0.00028;  // مقیاس نویز نقشه

function islandMask(x, z, isl) {
  const dx = x - isl.cx, dz = z - isl.cz;
  const d = Math.sqrt(dx * dx + dz * dz) / isl.r;
  // لبه نامنظم با نویز
  const edgeN = fbm(x * S * 3.1 + 7.3, z * S * 3.1 - 2.9, 3) - 0.5;
  const t = d + edgeN * 0.34;
  if (t >= 1.06) return 0;
  const fall = 1 - smooth(0.55, 1.04, t);
  return Math.max(0, fall);
}
function smooth(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// ارتفاع در هر نقطه (مشترک بین geometry و raycast)
export function heightAt(x, z) {
  let h = -140;  // کف دریا
  let bestMask = 0, bestIsl = null;
  for (const isl of ISLANDS) {
    const m = islandMask(x, z, isl);
    if (m <= 0) continue;
    // توده اصلی جزیره
    const inner = fbm(x * S + isl.cx * 0.00003, z * S - isl.cz * 0.00003, 5);
    let land = isl.h * Math.pow(m, 1.5) * (0.5 + inner * 1.05);
    // کوه‌ها (رشته‌کوه داخل جزیره)
    const mt = ridged(x * S * 1.7 + 13.7, z * S * 1.7 - 5.1, 4);
    const interior = smooth(0.35, 0.85, m);
    land += mt * mt * isl.h * 1.25 * interior * smooth(0.4, 0.75, fbm(x * S * 0.7, z * S * 0.7, 3));
    // جزئیات ریز
    land += (fbm(x * S * 6.5, z * S * 6.5, 4) - 0.5) * 130 * m;
    h = Math.max(h, land * Math.min(1, m * 2.2) - (1 - Math.min(1, m * 2.2)) * 140);
    if (m > bestMask) { bestMask = m; bestIsl = isl; }
  }
  // صاف‌سازی نواحی شهری
  if (bestMask > 0.05 && bestIsl) {
    for (const fz of FLAT_ZONES) {
      if (fz.isl !== bestIsl.key) continue;
      const dx = x - fz.x, dz = z - fz.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d < fz.r) {
        const blend = smooth(fz.r, fz.r * 0.35, d) * 0.92;
        // ارتفاع مرجع ناحیه (میانگین تقریبی)
        const ref = bestIsl.h * 0.52;
        h = h * (1 - blend) + ref * blend;
      }
    }
  }
  return h;
}

export function slopeAt(x, z) {
  const e = 30;
  const hL = heightAt(x - e, z), hR = heightAt(x + e, z);
  const hD = heightAt(x, z - e), hU = heightAt(x, z + e);
  return Math.sqrt((hR - hL) ** 2 + (hU - hD) ** 2) / (2 * e);
}

export function islandAt(x, z) {
  for (const isl of ISLANDS) {
    const m = islandMask(x, z, isl);
    if (m > 0.28) return isl;
  }
  return null;
}
export function onPlayerIsland(x, z) {
  const isl = islandAt(x, z);
  return !!isl && isl.side === 'player';
}
export function onEnemyIsland(x, z) {
  const isl = islandAt(x, z);
  return !!isl && isl.side === 'enemy';
}
export function onAnyIsland(x, z) { return !!islandAt(x, z); }

// نقطه تصادفی مناسب داخل جزیره
export function randomIslandPoint(isl, minR = 0.15, maxR = 0.8) {
  for (let i = 0; i < 60; i++) {
    const a = Math.random() * Math.PI * 2;
    const rr = isl.r * (minR + Math.random() * (maxR - minR));
    const x = isl.cx + Math.cos(a) * rr, z = isl.cz + Math.sin(a) * rr;
    if (islandAt(x, z) === isl && slopeAt(x, z) < 0.14) return { x, z };
  }
  return { x: isl.cx, z: isl.cz };
}

/* ---------------- رنگ ماهواره‌ای (vertex colors) ---------------- */
function terrainColor(h, slp, x, z, isl) {
  const c = new THREE.Color();
  const dry = fbm(x * S * 2.3 + 40, z * S * 2.3 - 17, 3);
  if (h < -20) c.setHex(0x1a3a52);                 // کف دریا
  else if (h < 26) c.setHex(dry > 0.55 ? 0xc7b586 : 0xd8c89a); // ساحل
  else if (slp > 0.55) c.setHex(0x8d8577);         // صخره‌های شیب‌دار
  else if (h > (isl ? isl.h * 1.35 : 900)) c.setHex(0xd8dee6); // قله برفی
  else if (h > (isl ? isl.h * 0.95 : 700)) c.setHex(0x9aa08f); // ارتفاعات
  else {
    const forest = fbm(x * S * 4.1 + 9, z * S * 4.1 + 3, 4);
    if (forest > 0.58) c.setHex(0x2f5d3a);         // جنگل
    else if (forest > 0.44) c.setHex(0x4f8a4b);    // چمنزار
    else c.setHex(dry > 0.5 ? 0x7fa055 : 0x8fae62);// علفهای خشک/تر
  }
  // لکه‌های سنگی
  const rock = fbm(x * S * 8.7, z * S * 8.7, 3);
  if (rock > 0.72 && h > 60) c.lerp(new THREE.Color(0x9c948a), 0.5);
  return c;
}

/* ---------------- نقشه ماهواره‌ای (تکسچر) ---------------- */
function proceduralSatelliteTexture(size = 2048) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const half = WORLD / 2;
  for (let py = 0; py < size; py++) {
    const z = (py / size) * WORLD - half;
    for (let px = 0; px < size; px++) {
      const x = (px / size) * WORLD - half;
      const h = heightAt(x, z);
      let r, g, b;
      if (h < -10) { const t = Math.min(1, -h / 400); r = 14 - t * 6; g = 44 - t * 18; b = 74 - t * 26; }
      else if (h < 30) { r = 214; g = 200; b = 156; }
      else {
        const isl = islandAt(x, z);
        const n = fbm(x * S * 3.7 + 5, z * S * 3.7 - 8, 4);
        const f = fbm(x * S * 7.9, z * S * 7.9, 3);
        if (h > (isl ? isl.h * 1.3 : 850)) { r = 225; g = 230; b = 235; }
        else if (h > (isl ? isl.h * 0.92 : 650)) { r = 140 + n * 30; g = 148 + n * 26; b = 132 + n * 24; }
        else if (f > 0.58) { r = 40 + n * 20; g = 86 + n * 26; b = 50 + n * 16; }
        else { r = 110 + n * 45; g = 148 + n * 42; b = 84 + n * 30; }
        // لکه‌های شهری
        const urb = fbm(x * S * 1.4 - 30, z * S * 1.4 + 22, 3);
        if (urb > 0.66 && slopeAt(x, z) < 0.3) { r = r * 0.55 + 110; g = g * 0.55 + 108; b = b * 0.55 + 104; }
      }
      const i = (py * size + px) * 4;
      d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  // جاده‌ها
  ctx.strokeStyle = 'rgba(52,54,58,0.95)';
  ctx.lineWidth = Math.max(2, size / 420);
  for (const isl of ISLANDS) {
    for (let k = 0; k < 4; k++) {
      ctx.beginPath();
      const a0 = (k / 4) * Math.PI * 2 + isl.cx;
      ctx.moveTo(isl.cx + Math.cos(a0) * isl.r * 0.15, isl.cz + Math.sin(a0) * isl.r * 0.15);
      ctx.lineTo(isl.cx + Math.cos(a0 + 0.7) * isl.r * 0.6, isl.cz + Math.sin(a0 + 0.7) * isl.r * 0.6);
      ctx.lineTo(isl.cx + Math.cos(a0 + 1.4) * isl.r * 0.88, isl.cz + Math.sin(a0 + 1.4) * isl.r * 0.88);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// تکسچر خنثی نرمال‌مپ (بی‌اثر تا لود واقعی)
function whiteTex() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 4;
  const c = cv.getContext('2d');
  c.fillStyle = '#8080ff'; c.fillRect(0, 0, 4, 4);   // نرمال خنثی
  return new THREE.CanvasTexture(cv);
}
// تکسچر خنثی شفاف (بی‌اثر)
function clearTex() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 4;
  const c = cv.getContext('2d');
  c.clearRect(0, 0, 4, 4);
  return new THREE.CanvasTexture(cv);
}

/* ---------------- جاده‌ها و ماشین‌ها ---------------- */
function buildRoads(scene) {
  const roadGroup = new THREE.Group();
  const paths = [];
  // مسیرها: حلقه + شعاعی برای هر جزیره
  for (const isl of ISLANDS) {
    const pts = [];
    const N = 26;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      const rr = isl.r * (0.42 + 0.16 * Math.sin(a * 3 + isl.cx));
      pts.push(new THREE.Vector3(isl.cx + Math.cos(a) * rr, 0, isl.cz + Math.sin(a) * rr));
    }
    paths.push(pts);
    // شاخه‌ها
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + 1.1;
      const branch = [];
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        const rr = isl.r * (0.12 + t * 0.78);
        const wob = Math.sin(t * 6 + k * 2) * 0.08;
        branch.push(new THREE.Vector3(isl.cx + Math.cos(a + wob) * rr, 0, isl.cz + Math.sin(a + wob) * rr));
      }
      paths.push(branch);
    }
  }
  const positions = [], uvs = [], indices = [];
  const W = 62; // عرض جاده
  let vi = 0;
  for (const path of paths) {
    for (let i = 0; i < path.length - 1; i++) {
      const p0 = path[i], p1 = path[i + 1];
      const dir = new THREE.Vector3().subVectors(p1, p0);
      const len = dir.length(); if (len < 1) continue;
      dir.normalize();
      const nrm = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(W / 2);
      const y0 = heightAt(p0.x, p0.z) + 3, y1 = heightAt(p1.x, p1.z) + 3;
      positions.push(p0.x + nrm.x, y0, p0.z + nrm.z, p0.x - nrm.x, y0, p0.z - nrm.z,
                     p1.x + nrm.x, y1, p1.z + nrm.z, p1.x - nrm.x, y1, p1.z - nrm.z);
      uvs.push(0, i, 1, i, 0, i + 1, 1, i + 1);
      indices.push(vi, vi + 1, vi + 2, vi + 1, vi + 3, vi + 2);
      vi += 4;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const roadMat = new THREE.MeshStandardMaterial({ color: 0x9a9a9e, roughness: 0.92, metalness: 0.02, polygonOffset: true, polygonOffsetFactor: -2 });
  new THREE.TextureLoader().load('./textures/road_asphalt.png', (tx) => {
    tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
    tx.repeat.set(1, 0.11);
    roadMat.map = tx; roadMat.color.setHex(0xffffff); roadMat.needsUpdate = true;
  }, undefined, () => {});
  const roadMesh = new THREE.Mesh(geo, roadMat);
  roadMesh.receiveShadow = false;
  roadGroup.add(roadMesh);
  scene.add(roadGroup);

  // ماشین‌ها روی جاده
  const carGeo = new THREE.BoxGeometry(16, 10, 30);
  const carMat = new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.5, emissive: 0x000000 });
  const cars = [];
  const carMesh = new THREE.InstancedMesh(carGeo, carMat, 96);
  carMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < 96; i++) {
    const path = paths[i % paths.length];
    cars.push({ path, t: Math.random(), speed: 0.014 + Math.random() * 0.02, dir: Math.random() > 0.5 ? 1 : -1 });
  }
  scene.add(carMesh);
  return { cars, carMesh, paths, roadMat };
}

/* ---------------- جنگل‌ها ---------------- */
function buildForests(scene) {
  const COUNT = 5000;
  const trunkGeo = new THREE.CylinderGeometry(6, 9, 46, 5);
  const leafGeo = new THREE.ConeGeometry(30, 78, 6);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5b4632, roughness: 1 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x2e6138, roughness: 0.95 });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, COUNT);
  const leaves = new THREE.InstancedMesh(leafGeo, leafMat, COUNT);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), scl = new THREE.Vector3();
  let n = 0;
  for (let i = 0; i < COUNT * 8 && n < COUNT; i++) {
    const isl = ISLANDS[i % ISLANDS.length];
    const p = randomIslandPoint(isl, 0.2, 0.92);
    const h = heightAt(p.x, p.z), slp = slopeAt(p.x, p.z);
    if (h < 60 || h > isl.h * 1.15 || slp > 0.42) continue;
    const dens = fbm(p.x * S * 5 + 3, p.z * S * 5 - 4, 3);
    if (dens < 0.5) continue;
    const s = 0.7 + Math.random() * 0.9;
    pos.set(p.x, h + 22 * s, p.z);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * Math.PI * 2);
    scl.set(s, s, s);
    m.compose(pos, q, scl);
    trunks.setMatrixAt(n, m);
    pos.y = h + (46 + 30) * s;
    m.compose(pos, q, scl);
    leaves.setMatrixAt(n, m);
    n++;
  }
  trunks.count = n; leaves.count = n;
  trunks.instanceMatrix.needsUpdate = true;
  leaves.instanceMatrix.needsUpdate = true;
  scene.add(trunks); scene.add(leaves);
}

/* ---------------- ساخت دنیا ---------------- */
export function createWorld(scene, opts = {}) {
  const state = {
    hour: opts.hour ?? 14,
    weather: opts.weather ?? 'clear',
    timeScale: opts.timeScale ?? 60,
    t: 0,
    fog: new THREE.Color(0xbfd4e8),
    lightning: 0,
    sunLight: null, moonLight: null, hemi: null,
    sky: null, skyUniforms: null,
    rain: null, rainVel: null,
    stormClouds: [],
    water: null, waterMat: null,
    updateFns: [],
    satelliteTex: null,
  };

  /* آسمان */
  const sky = new Sky();
  sky.scale.setScalar(WORLD * 4);
  scene.add(sky);
  const su = sky.material.uniforms;
  su.turbidity.value = 6; su.rayleigh.value = 1.8; su.mieCoefficient.value = 0.004; su.mieDirectionalG.value = 0.85;
  state.sky = sky; state.skyUniforms = su;
  const sunVec = new THREE.Vector3();

  /* نورها */
  const hemi = new THREE.HemisphereLight(0xbfd8ff, 0x3a4a35, 0.75);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2dd, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 100; sun.shadow.camera.far = 40000;
  const sc = 21000;
  sun.shadow.camera.left = -sc; sun.shadow.camera.right = sc;
  sun.shadow.camera.top = sc; sun.shadow.camera.bottom = -sc;
  sun.shadow.bias = -0.0004;
  scene.add(sun); scene.add(sun.target);
  const moon = new THREE.DirectionalLight(0x8899ff, 0.0);
  scene.add(moon);
  state.sunLight = sun; state.moonLight = moon; state.hemi = hemi;

  scene.fog = new THREE.FogExp2(0xbfd4e8, 0.000022);

  /* زمین */
  const SEG = 360;
  const geo = new THREE.PlaneGeometry(WORLD, WORLD, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const posAttr = geo.attributes.position;
  const islBuf = ISLANDS;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i), z = posAttr.getZ(i);
    posAttr.setY(i, heightAt(x, z));
  }
  geo.computeVertexNormals();
  // رنگ‌ها از نرمال (شیب) — بسیار سریع‌تر از slopeAt جداگانه
  const colors = new Float32Array(posAttr.count * 3);
  const nAttr = geo.attributes.normal;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i), z = posAttr.getZ(i), h = posAttr.getY(i);
    let isl = null;
    for (const islC of islBuf) {
      const dx = x - islC.cx, dz = z - islC.cz;
      if (dx * dx + dz * dz < islC.r * islC.r * 1.7) { isl = islC; break; }
    }
    const ny = Math.max(0.05, nAttr.getY(i));
    const slp = h > 10 && isl ? Math.sqrt(1 - ny * ny) / ny : 0;   // ≈ tan(شیب)
    const c = terrainColor(h, slp, x, z, isl);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const groundMat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.96, metalness: 0.0,
    // تکسچر ماهواره‌ای در صورت وجود (فایل بزرگ) — بعداً lود می‌شود
  });
  const ground = new THREE.Mesh(geo, groundMat);
  ground.receiveShadow = true;
  ground.name = 'ground';
  scene.add(ground);
  state.ground = ground; state.groundMat = groundMat;

  // تلاش برای لود تکسچر ماهواره‌ای بزرگ (fallback: پروسیجرال)
  const loader = new THREE.TextureLoader();
  loader.load('./textures/terrain_sat.png',
    (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.anisotropy = 8;
      groundMat.map = tex;
      groundMat.needsUpdate = true;
      state.satelliteTex = tex;
      if (opts.onAsset) opts.onAsset('terrain_sat', true);
    },
    undefined,
    () => { if (opts.onAsset) opts.onAsset('terrain_sat', false); });
  // تکسچرهای تکمیلی زمین (جزئیات بالا)
  loader.load('./textures/ground_rough.png', (tx) => {
    tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.repeat.set(24, 24);
    groundMat.roughnessMap = tx; groundMat.needsUpdate = true;
  }, undefined, () => {});
  loader.load('./textures/normal_detail.png', (tx) => {
    tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.repeat.set(30, 30);
    groundMat.normalMap = tx; groundMat.normalScale.set(0.9, 0.9);
    groundMat.needsUpdate = true;
  }, undefined, () => {});

  /* آب */
  const waterGeo = new THREE.PlaneGeometry(WORLD * 3, WORLD * 3, 96, 96);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      uTime: { value: 0 },
      uSun: { value: new THREE.Vector3(0.5, 0.8, 0.3) },
      uDeep: { value: new THREE.Color(0x07233d) },
      uShallow: { value: new THREE.Color(0x0e4f74) },
      uSky: { value: new THREE.Color(0x9ec8ef) },
      uFogColor: { value: new THREE.Color(0xbfd4e8) },
      uFogDensity: { value: 0.000022 },
      uNormalMap: { value: null },   // در ادامه مقداردهی می‌شود
      uFoam: { value: null },
    },
    vertexShader: `
      uniform float uTime;
      varying vec3 vPos; varying vec3 vNorm; varying float vFogDepth; varying float vCrest;
      void main(){
        vec3 p = position;
        float w = sin(p.x*0.004 + uTime*1.1)*14.0 + sin(p.z*0.0052 - uTime*0.9)*12.0
                + sin((p.x+p.z)*0.0018 + uTime*0.6)*18.0;
        p.y += w;
        vCrest = w;
        vec3 dx = vec3(1.0, cos(p.x*0.004 + uTime*1.1)*0.056, 0.0);
        vec3 dz = vec3(0.0, cos(p.z*0.0052 - uTime*0.9)*0.062, 1.0);
        vNorm = normalize(cross(dz, dx));
        vec4 mv = modelViewMatrix * vec4(p,1.0);
        vFogDepth = -mv.z;
        vPos = p;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uSun, uDeep, uShallow, uSky, uFogColor;
      uniform float uFogDensity, uTime;
      uniform sampler2D uNormalMap, uFoam;
      varying vec3 vPos; varying vec3 vNorm; varying float vFogDepth; varying float vCrest;
      void main(){
        vec3 N = normalize(vNorm);
        // نرمال‌مپ موج‌های ریز
        if (texture2D(uNormalMap, vec2(0.0)).r >= 0.0) {
          vec2 uv1 = vPos.xz * 0.0011 + vec2(uTime*0.014, uTime*0.009);
          vec2 uv2 = vPos.xz * 0.0023 - vec2(uTime*0.011, uTime*0.016);
          vec3 n1 = texture2D(uNormalMap, uv1).rgb * 2.0 - 1.0;
          vec3 n2 = texture2D(uNormalMap, uv2).rgb * 2.0 - 1.0;
          N = normalize(N + vec3(n1.x + n2.x, 0.0, n1.y + n2.y) * 0.55);
        }
        vec3 V = normalize(cameraPosition - vPos);
        float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
        float spec = pow(max(dot(reflect(-normalize(uSun), N), V), 0.0), 90.0);
        float shallowMask = smoothstep(-40.0, 40.0, vPos.y);
        vec3 col = mix(uDeep, uShallow, shallowMask * 0.5 + 0.2);
        col = mix(col, uSky, fres * 0.75);
        col += spec * 1.4;
        // کف امواج (سفیدی نوک موج)
        if (texture2D(uFoam, vec2(0.0)).a >= 0.0) {
          float f1 = texture2D(uFoam, vPos.xz * 0.0007 + vec2(uTime*0.02, -uTime*0.016)).a;
          float crest = smoothstep(26.0, 64.0, vCrest);
          col = mix(col, vec3(0.92, 0.96, 1.0), f1 * crest * 0.85);
        }
        float fogF = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));
        gl_FragColor = vec4(col, 0.94);
      }`,
  });
  waterMat.uniforms.uNormalMap.value = whiteTex();
  waterMat.uniforms.uFoam.value = clearTex();
  const texW = new THREE.TextureLoader();
  texW.load('./textures/water_normal.png', (tx) => {
    tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
    waterMat.uniforms.uNormalMap.value = tx;
  }, undefined, () => {});
  texW.load('./textures/water_foam.png', (tx) => {
    tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
    waterMat.uniforms.uFoam.value = tx;
  }, undefined, () => {});
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.position.y = SEA_LEVEL;
  water.name = 'water';
  scene.add(water);
  state.water = water; state.waterMat = waterMat;

  /* جاده‌ها و جنگل */
  state.roads = buildRoads(scene);
  buildForests(scene);

  /* باران */
  const rainCount = 4200;
  const rGeo = new THREE.BufferGeometry();
  const rPos = new Float32Array(rainCount * 3);
  const rVel = new Float32Array(rainCount);
  for (let i = 0; i < rainCount; i++) {
    rPos[i * 3] = (Math.random() - 0.5) * 22000;
    rPos[i * 3 + 1] = Math.random() * 6000;
    rPos[i * 3 + 2] = (Math.random() - 0.5) * 22000;
    rVel[i] = 2600 + Math.random() * 1600;
  }
  rGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
  const rMat = new THREE.PointsMaterial({ color: 0x9fc8ff, size: 9, transparent: true, opacity: 0.55, depthWrite: false });
  const rain = new THREE.Points(rGeo, rMat);
  rain.visible = false;
  scene.add(rain);
  state.rain = rain; state.rainVel = rVel;

  /* ابرهای طوفانی */
  const cloudTexCv = document.createElement('canvas');
  cloudTexCv.width = cloudTexCv.height = 256;
  const cctx = cloudTexCv.getContext('2d');
  const grd = cctx.createRadialGradient(128, 128, 10, 128, 128, 128);
  grd.addColorStop(0, 'rgba(60,64,72,0.95)');
  grd.addColorStop(0.55, 'rgba(80,84,94,0.6)');
  grd.addColorStop(1, 'rgba(90,94,104,0)');
  cctx.fillStyle = grd; cctx.fillRect(0, 0, 256, 256);
  const cloudTex = new THREE.CanvasTexture(cloudTexCv);
  const cloudSprites = [];
  new THREE.TextureLoader().load('./textures/cloud_sheet.png', (tx) => {
    for (const sp of cloudSprites) { sp.material.map = tx; sp.material.needsUpdate = true; }
  }, undefined, () => {});
  for (let i = 0; i < 10; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.85, depthWrite: false }));
    cloudSprites.push(sp);
    const s = 6500 + Math.random() * 8000;
    sp.scale.set(s, s * 0.5, 1);
    sp.position.set((Math.random() - 0.5) * WORLD * 0.9, 5200 + Math.random() * 1400, (Math.random() - 0.5) * WORLD * 0.9);
    sp.visible = false;
    scene.add(sp);
    state.stormClouds.push(sp);
  }

  /* ستاره‌ها */
  const starGeo = new THREE.BufferGeometry();
  const starPos = new Float32Array(1400 * 3);
  for (let i = 0; i < 1400; i++) {
    const a = Math.random() * Math.PI * 2, e = Math.random() * Math.PI * 0.48 + 0.04;
    const R = WORLD * 1.6;
    starPos[i * 3] = Math.cos(a) * Math.cos(e) * R;
    starPos[i * 3 + 1] = Math.sin(e) * R;
    starPos[i * 3 + 2] = Math.sin(a) * Math.cos(e) * R;
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xcfe0ff, size: 90, sizeAttenuation: true, transparent: true, opacity: 0, depthWrite: false }));
  scene.add(stars);
  state.stars = stars;

  /* وضعیت خورشید */
  function applyTime() {
    const ang = ((state.hour - 6) / 12) * Math.PI;   // 6 صبح = 0، 18 عصر = PI
    const elev = Math.sin(ang);
    const azim = ang * 0.7 + 0.6;
    sunVec.setFromSphericalCoords(1, Math.PI / 2 - Math.max(-0.2, elev) * 1.1, azim);
    su.sunPosition.value.copy(sunVec);
    const day = smooth(-0.06, 0.22, elev);
    state.dayFactor = day;
    sun.intensity = 2.9 * day * (state.weather === 'storm' ? 0.25 : state.weather === 'rain' ? 0.5 : 1);
    sun.color.setHSL(0.09, 0.55 - day * 0.3, 0.55 + day * 0.35);
    sun.position.copy(sunVec).multiplyScalar(26000);
    sun.target.position.set(0, 0, 0);
    moon.intensity = 0.35 * (1 - day);
    moon.position.copy(sunVec).multiplyScalar(-26000);
    hemi.intensity = 0.18 + 0.75 * day;
    stars.material.opacity = Math.pow(1 - day, 2) * 0.95;
    // آسمان روز/شب
    su.rayleigh.value = 1.2 + 2.2 * day;
    state.fog.setHSL(0.58, 0.35, 0.12 + 0.62 * day);
    if (state.weather === 'storm') state.fog.multiplyScalar(0.55);
    scene.fog.color.copy(state.fog);
    waterMat.uniforms.uFogColor.value.copy(state.fog);
    waterMat.uniforms.uSky.value.setHSL(0.58, 0.5, 0.25 + 0.5 * day);
    waterMat.uniforms.uSun.value.copy(sunVec);
  }

  function setWeather(w) {
    state.weather = w;
    rain.visible = (w === 'rain' || w === 'storm');
    for (const c of state.stormClouds) c.visible = (w === 'storm' || w === 'rain');
    su.turbidity.value = w === 'storm' ? 18 : w === 'rain' ? 12 : w === 'cloudy' ? 10 : 6;
    scene.fog.density = w === 'storm' ? 0.000075 : w === 'rain' ? 0.00005 : 0.000022;
    waterMat.uniforms.uFogDensity.value = scene.fog.density;
    applyTime();
  }
  function setHour(h) { state.hour = ((h % 24) + 24) % 24; applyTime(); }

  setWeather(state.weather);
  applyTime();

  /* آپدیت فریم */
  function update(dt) {
    state.t += dt;
    // ساعت بازی
    state.hour = (state.hour + (dt * state.timeScale) / 3600) % 24;
    applyTime();
    waterMat.uniforms.uTime.value = state.t;
    // باران نزدیک دوربین
    if (rain.visible) {
      const cam = opts.camera ? opts.camera.position : { x: 0, y: 0, z: 0 };
      const p = rain.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        let y = p.getY(i) - state.rainVel[i] * dt;
        let x = p.getX(i), z = p.getZ(i);
        if (y < -50) {
          y = 4500 + Math.random() * 800;
          x = cam.x + (Math.random() - 0.5) * 22000;
          z = cam.z + (Math.random() - 0.5) * 22000;
        }
        p.setXYZ(i, x, y, z);
      }
      p.needsUpdate = true;
      // رعد و برق
      if (state.weather === 'storm' && Math.random() < dt * 0.4) {
        state.lightning = 1;
        if (opts.onLightning) opts.onLightning();
      }
      if (state.lightning > 0) {
        state.lightning = Math.max(0, state.lightning - dt * 6);
        hemi.intensity += state.lightning * 3;
      }
    }
    // ماشین‌ها
    const rm = state.roads;
    if (rm) {
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), scl = new THREE.Vector3(1, 1, 1);
      const dirV = new THREE.Vector3();
      for (let i = 0; i < rm.cars.length; i++) {
        const c = rm.cars[i];
        c.t += c.speed * c.dir * dt;
        if (c.t > 1) c.t = 0; if (c.t < 0) c.t = 1;
        const path = c.path;
        const fi = Math.min(path.length - 2, Math.floor(c.t * (path.length - 1)));
        const frac = c.t * (path.length - 1) - fi;
        const p0 = path[fi], p1 = path[fi + 1];
        const x = p0.x + (p1.x - p0.x) * frac;
        const z = p0.z + (p1.z - p0.z) * frac;
        dirV.set(p1.x - p0.x, 0, p1.z - p0.z).normalize();
        // کمی انحراف به سمت راست جاده
        const off = 14;
        const px = x + dirV.z * off, pz = z - dirV.x * off;
        pos.set(px, heightAt(px, pz) + 9, pz);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(dirV.x, dirV.z) + (c.dir > 0 ? 0 : Math.PI));
        m.compose(pos, q, scl);
        rm.carMesh.setMatrixAt(i, m);
      }
      rm.carMesh.instanceMatrix.needsUpdate = true;
      // چراغ ماشین‌ها در شب
      const night = state.dayFactor < 0.35;
      rm.carMesh.material.emissive.setHex(night ? 0x908040 : 0x000000);
    }
    for (const fn of state.updateFns) fn(dt, state);
  }

  return {
    state, ISLANDS, FLAT_ZONES, WORLD,
    heightAt, slopeAt, islandAt, onPlayerIsland, onEnemyIsland, onAnyIsland,
    randomIslandPoint, update, setHour, setWeather,
    ground, water,
    get hour() { return state.hour; },
    get weather() { return state.weather; },
    onUpdate(fn) { state.updateFns.push(fn); },
    // برای مینی‌مپ
    drawIslandPath(ctx, isl, toX, toY, scale) {
      ctx.beginPath();
      const N = 56;
      for (let i = 0; i <= N; i++) {
        const a = (i / N) * Math.PI * 2;
        // لبه واقعی با نویز هم‌شکل heightAt
        let rr = isl.r;
        const steps = 14;
        for (let s = 1; s <= steps; s++) {
          const r2 = isl.r * (s / steps);
          const x = isl.cx + Math.cos(a) * r2, z = isl.cz + Math.sin(a) * r2;
          if (islandAt(x, z) !== isl) { rr = r2 * 0.98; break; }
          rr = r2;
        }
        const X = toX(isl.cx + Math.cos(a) * rr), Y = toY(isl.cz + Math.sin(a) * rr);
        if (i === 0) ctx.moveTo(X, Y); else ctx.lineTo(X, Y);
      }
      ctx.closePath();
    },
  };
}
