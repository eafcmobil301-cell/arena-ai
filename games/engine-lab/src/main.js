/**
 * ENGINE LAB — scene 01: «دروازهٔ سیمرغ»
 * A real-time stress scene: PBR materials, soft shadows, environment reflections,
 * bloom, particles and orbit controls — all rendered on the visitor's GPU.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/* ------------------------------------------------------------------ inventory */
const ENGINES = [
  { name: 'three.js', version: '0.187.0', role: 'موتور اصلی', core: true },
  { name: 'babylon.js', version: '9.40.0', role: 'موتور جایگزین' },
  { name: 'playcanvas', version: '2.25.0', role: 'موتور جایگزین' },
  { name: 'phaser', version: '4.3.0', role: '۲بعدی' },
  { name: 'rapier3d', version: '0.21.0', role: 'فیزیک' },
  { name: 'cannon-es', version: '0.20.0', role: 'فیزیک' },
  { name: 'vite', version: '8.4.4', role: 'بیلد' },
];

const chips = document.getElementById('chips');
ENGINES.forEach((e) => {
  const el = document.createElement('span');
  el.className = 'chip' + (e.core ? ' core' : '');
  el.innerHTML = `${e.name} <i>v${e.version}</i> · ${e.role}`;
  chips.appendChild(el);
});
document.getElementById('lab-version').textContent = '0.1';

/* ------------------------------------------------------------------ renderer */
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

/* GPU read-out */
const gl = renderer.getContext();
const dbg = gl.getExtension('WEBGL_debug_renderer_info');
const gpuName = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'WebGL';
document.getElementById('gpu-name').textContent = String(gpuName)
  .replace(/ANGLE \(|\)$/g, '')
  .replace(/Direct3D.*/, '')
  .slice(0, 62);

/* ------------------------------------------------------------------ scene */
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05060a);
scene.fog = new THREE.FogExp2(0x05060a, 0.021);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.28;

const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 200);
camera.position.set(0, 4.2, 15.5);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 3.1, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.055;
controls.minDistance = 7;
controls.maxDistance = 34;
controls.maxPolarAngle = Math.PI * 0.495;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.32;

/* ------------------------------------------------------------------ lights */
const key = new THREE.DirectionalLight(0xffe6bd, 2.1);
key.position.set(7, 14, 6);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.near = 1;
key.shadow.camera.far = 45;
key.shadow.camera.left = -18;
key.shadow.camera.right = 18;
key.shadow.camera.top = 18;
key.shadow.camera.bottom = -18;
key.shadow.bias = -0.0009;
key.shadow.normalBias = 0.03;
key.shadow.radius = 3;
scene.add(key);

scene.add(new THREE.HemisphereLight(0x5b6ea8, 0x08080c, 0.55));

const rim = new THREE.PointLight(0xe8c37a, 90, 40, 2);
rim.position.set(-6, 6.5, -7);
scene.add(rim);

const fill = new THREE.PointLight(0x6f8dff, 55, 38, 2);
fill.position.set(8, 3.2, -9);
scene.add(fill);

/* ------------------------------------------------------------------ floor */
const floorGeo = new THREE.CircleGeometry(80, 96);
const floorMat = new THREE.MeshStandardMaterial({
  color: 0x070910,
  roughness: 0.24,
  metalness: 0.92,
});
const floor = new THREE.Mesh(floorGeo, floorMat);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

/* faint golden seal on the ground */
const sealGeo = new THREE.RingGeometry(5.4, 5.7, 128);
const sealMat = new THREE.MeshBasicMaterial({
  color: 0xe8c37a,
  transparent: true,
  opacity: 0.34,
  side: THREE.DoubleSide,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
});
const seal = new THREE.Mesh(sealGeo, sealMat);
seal.rotation.x = -Math.PI / 2;
seal.position.y = 0.012;
scene.add(seal);

const seal2 = seal.clone();
seal2.geometry = new THREE.RingGeometry(8.1, 8.22, 160);
seal2.material = sealMat.clone();
seal2.material.opacity = 0.16;
scene.add(seal2);

/* ------------------------------------------------------------------ monoliths */
const stoneMat = new THREE.MeshStandardMaterial({
  color: 0x14161f,
  roughness: 0.42,
  metalness: 0.55,
});
const edgeMat = new THREE.LineBasicMaterial({
  color: 0xe8c37a,
  transparent: true,
  opacity: 0.4,
});

const monoliths = [];
const COUNT = 9;
const RADIUS = 10.4;

for (let i = 0; i < COUNT; i++) {
  const a = (i / COUNT) * Math.PI * 2;
  const h = 2.6 + ((i * 37) % 11) * 0.42;
  const w = 0.92 + ((i * 53) % 7) * 0.09;

  const geo = new THREE.BoxGeometry(w, h, w);
  const mesh = new THREE.Mesh(geo, stoneMat);
  mesh.position.set(Math.cos(a) * RADIUS, h / 2, Math.sin(a) * RADIUS);
  mesh.rotation.y = -a + 0.4;
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat);
  mesh.add(edges);

  mesh.userData = { baseY: h / 2, phase: i * 0.7, h, a };
  scene.add(mesh);
  monoliths.push(mesh);
}

/* ------------------------------------------------------------------ core */
const coreGroup = new THREE.Group();
coreGroup.position.set(0, 4.05, 0);
scene.add(coreGroup);

const coreGeo = new THREE.IcosahedronGeometry(1.42, 1);
const coreMat = new THREE.MeshStandardMaterial({
  color: 0x11131b,
  roughness: 0.18,
  metalness: 1,
  emissive: 0xe8c37a,
  emissiveIntensity: 0.12,
  flatShading: true,
});
const core = new THREE.Mesh(coreGeo, coreMat);
core.castShadow = true;
coreGroup.add(core);

const cageGeo = new THREE.IcosahedronGeometry(1.92, 1);
const cage = new THREE.LineSegments(
  new THREE.WireframeGeometry(cageGeo),
  new THREE.LineBasicMaterial({ color: 0xe8c37a, transparent: true, opacity: 0.55 }),
);
coreGroup.add(cage);

const halo = new THREE.Mesh(
  new THREE.SphereGeometry(2.5, 32, 32),
  new THREE.MeshBasicMaterial({
    color: 0xe8c37a,
    transparent: true,
    opacity: 0.055,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }),
);
coreGroup.add(halo);

/* ------------------------------------------------------------------ particles */
const P = 2600;
const pos = new Float32Array(P * 3);
const seed = new Float32Array(P);
for (let i = 0; i < P; i++) {
  const r = 2 + Math.pow(Math.random(), 0.6) * 15;
  const a = Math.random() * Math.PI * 2;
  pos[i * 3] = Math.cos(a) * r;
  pos[i * 3 + 1] = Math.pow(Math.random(), 1.7) * 13;
  pos[i * 3 + 2] = Math.sin(a) * r;
  seed[i] = Math.random() * Math.PI * 2;
}
const pGeo = new THREE.BufferGeometry();
pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));

const sprite = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,240,210,1)');
  g.addColorStop(0.35, 'rgba(232,195,122,0.55)');
  g.addColorStop(1, 'rgba(232,195,122,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();

const dust = new THREE.Points(
  pGeo,
  new THREE.PointsMaterial({
    size: 0.13,
    map: sprite,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  }),
);
scene.add(dust);

/* ------------------------------------------------------------------ post */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));

const bloom = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.72,
  0.62,
  0.72,
);
composer.addPass(bloom);
composer.addPass(new OutputPass());

/* ------------------------------------------------------------------ HUD */
const fpsEl = document.getElementById('fps');
const msEl = document.getElementById('ms');
const callsEl = document.getElementById('calls');
const trisEl = document.getElementById('tris');

let frames = 0;
let acc = 0;
let last = performance.now();

function hud(now) {
  frames++;
  acc += now - last;
  last = now;
  if (acc >= 500) {
    const fps = (frames * 1000) / acc;
    fpsEl.textContent = Math.round(fps);
    msEl.textContent = (1000 / Math.max(fps, 1)).toFixed(1);
    callsEl.textContent = renderer.info.render.calls;
    trisEl.textContent = (renderer.info.render.triangles / 1000).toFixed(1) + 'k';
    frames = 0;
    acc = 0;
  }
}

/* ------------------------------------------------------------------ loop */
const clock = new THREE.Clock();

function tick() {
  const t = clock.getElapsedTime();

  core.rotation.y = t * 0.24;
  core.rotation.x = Math.sin(t * 0.22) * 0.28;
  cage.rotation.y = -t * 0.36;
  cage.rotation.z = t * 0.12;
  coreGroup.position.y = 4.05 + Math.sin(t * 0.85) * 0.22;

  seal.rotation.z = t * 0.06;
  seal2.rotation.z = -t * 0.045;

  for (const m of monoliths) {
    m.position.y = m.userData.baseY + Math.sin(t * 0.55 + m.userData.phase) * 0.13;
  }

  /* drift the dust upward, wrapping at the top */
  const arr = pGeo.attributes.position.array;
  for (let i = 0; i < P; i++) {
    arr[i * 3 + 1] += 0.0085;
    if (arr[i * 3 + 1] > 13.5) arr[i * 3 + 1] = 0;
    arr[i * 3] += Math.sin(t * 0.4 + seed[i]) * 0.0016;
    arr[i * 3 + 2] += Math.cos(t * 0.33 + seed[i]) * 0.0016;
  }
  pGeo.attributes.position.needsUpdate = true;

  controls.update();
  composer.render();
  hud(performance.now());
  requestAnimationFrame(tick);
}

/* ------------------------------------------------------------------ resize */
function onResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
  bloom.setSize(w, h);
}
window.addEventListener('resize', onResize);

/* lets us check from the outside that WebGL really came up */
window.__ENGINE_LAB__ = { ready: false, gpu: String(gpuName), engines: ENGINES };
requestAnimationFrame(() => {
  window.__ENGINE_LAB__.ready = true;
  tick();
});
