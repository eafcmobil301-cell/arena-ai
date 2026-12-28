import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/* ============================================================
   SKYY RIDER — Fighter jet riding simulator (horizontal)
   High-fidelity 3D side-scroller · desktop + mobile
   ============================================================ */

const CONFIG = {
  jet: {
    minAlt: 7, maxAlt: 46,
    gravity: 14, lift: 42,
    rollRate: 3.2, pitchLerp: 6,
    baseSpeed: 42, boostMul: 1.85,
    fireInterval: 0.28, missileSpeed: 120,
    startMissiles: 8,
  },
  world: {
    seaLevel: 0,
    skyRadius: 900,
    cloudYMin: 14, cloudYMax: 40,
    islandXGap: [150, 320],
    enemyX: 230,
    fogColor: 0x9fc4e8,
  },
};

/* ---------------- Quality presets (graph & normal modes) ---------------- */
const QUALITY = {
  ultra:   { dprMax: 2.0, clouds: 80,  particles: 900, waves: 5, shadow: true,  bloom: 0.85, aa: true,  waveScale: 1.0 },
  high:    { dprMax: 1.7, clouds: 52,  particles: 620, waves: 4, shadow: true,  bloom: 0.55, aa: true,  waveScale: 1.0 },
  normal:  { dprMax: 1.35, clouds: 30, particles: 340, waves: 3, shadow: false, bloom: 0.0,  aa: true,  waveScale: 1.0 },
  low:     { dprMax: 1.0, clouds: 14,  particles: 160, waves: 2, shadow: false, bloom: 0.0,  aa: false, waveScale: 0.7 },
};

const state = {
  quality: 'auto',
  autoQuality: true,
  qualityOrder: ['ultra', 'high', 'normal', 'low'],
  running: false,
  paused: false,
  time: 0,
  score: 0,
  health: 100,
  missiles: CONFIG.jet.startMissiles,
  boost: 100,
  boosting: false,
  lockedEnemy: null,
};

/* ---------------- DOM ---------------- */
const dom = {
  canvas: document.getElementById('scene'),
  hud: {
    speed: document.getElementById('hud-speed'),
    alt: document.getElementById('hud-alt'),
    missiles: document.getElementById('hud-missiles'),
    health: document.getElementById('health-fill'),
    score: document.getElementById('hud-score'),
    lock: document.getElementById('lock-warning'),
    boost: document.getElementById('boost-fill'),
    flash: document.getElementById('damage-flash'),
    toast: document.getElementById('toast'),
  },
  overlay: document.getElementById('overlay'),
  pauseScreen: document.getElementById('pause-screen'),
  btnStart: document.getElementById('btn-start'),
  btnResume: document.getElementById('btn-resume'),
  btnQuit: document.getElementById('btn-quit'),
  qualityRow: document.getElementById('quality-row'),
  ctrlHint: document.getElementById('ctrl-hint'),
  steerZone: document.getElementById('steer-zone'),
  btnFire: document.getElementById('btn-fire'),
  btnBoost: document.getElementById('btn-boost'),
  btnPause: document.getElementById('btn-pause'),
};

const isTouch = matchMedia('(hover: none)').matches || 'ontouchstart' in window;
dom.ctrlHint.textContent = isTouch
  ? 'رها کن روی صفحه برای هدایت / دکمه‌های شلیک و بوست'
  : 'دستورات: ← → لت/چرخش · ↑↓ بالا/پایین · Space = شلیک · شست = بوست';

/* ---------------- Renderer / Scene ---------------- */
let renderer, scene, camera, composer, bloomPass;
let currentQuality = null;

function applyQuality(key) {
  currentQuality = key;
  const preset = QUALITY[q];
  const dpr = Math.min(window.devicePixelRatio, preset.dprMax);
  renderer.setPixelRatio(dpr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = preset.shadow;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

  // post processing (bloom) only for high-end modes
  if (composer) { composer.dispose(); composer = null; }
  if (preset.bloom > 0) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      preset.bloom, 0.55, 0.15
    );
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
  }

  cloudSystem.setCount(preset.clouds);
  particleSystem.setCap(preset.particles);
  waterMaterial.uniforms.uWaveCount.value = preset.waves;
  waterMaterial.uniforms.uWaveScale.value = preset.waveScale;
  // shadow map toggling requires material recompile
  scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
  if (sunLight) {
    sunLight.castShadow = preset.shadow;
    if (preset.shadow) {
      sunLight.shadow.mapSize.set(q === 'ultra' ? 2048 : 1024, q === 'ultra' ? 2048 : 1024);
      sunLight.shadow.camera.left = -90; sunLight.shadow.camera.right = 90;
      sunLight.shadow.camera.top = 60; sunLight.shadow.camera.bottom = -60;
      sunLight.shadow.camera.near = 10; sunLight.shadow.camera.far = 400;
      sunLight.shadow.bias = -0.0004;
    }
  }
  toast(`کیفیت: ${q === 'ultra' ? 'خیلی بالا' : q === 'high' ? 'بالا' : q === 'normal' ? 'عادی' : q === 'low' ? 'پایین' : q}`);
}

/* ---------------- Procedural textures ---------------- */
function makeCloudTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  return t;
}
function makeGlowTexture(inner = 'rgba(255,255,255,1)', mid = 'rgba(120,200,255,0.55)') {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.35, mid);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
function makeExplosionTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255,255,220,1)');
  grad.addColorStop(0.25, 'rgba(255,190,60,0.9)');
  grad.addColorStop(0.55, 'rgba(255,90,30,0.5)');
  grad.addColorStop(1, 'rgba(120,20,10,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
function makeSmokeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 60);
  grad.addColorStop(0, 'rgba(60,60,66,0.85)');
  grad.addColorStop(1, 'rgba(40,40,46,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
const texCloud = makeCloudTexture();
const texGlow = makeGlowTexture();
const texEngine = makeGlowTexture('rgba(160,230,255,1)', 'rgba(60,140,255,0.5)');
const texExplosion = makeExplosionTexture();
const texSmoke = makeSmokeTexture();

/* ---------------- Sky ---------------- */
function buildSky() {
  const geo = new THREE.SphereGeometry(CONFIG.world.skyRadius, 48, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color(0x1d6ea8) },
        uMid: { value: new THREE.Color(0x7ec9ec) },
        uBottom: { value: new THREE.Color(0xe2f6fb) },
        uSunsetTop: { value: new THREE.Color(0x2e2350) },
        uSunsetMid: { value: new THREE.Color(0xf0894a) },
        uSunsetBottom: { value: new THREE.Color(0xf6c98f) },
        uSunDir: { value: new THREE.Vector3(0.55, 0.38, -0.75).normalize() },
        uSunColor: { value: new THREE.Color(0xfff2c4) },
        uSunsetSun: { value: new THREE.Color(0xff9a4d) },
        uDayMix: { value: 1.0 },
      },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec3 vDir;
      uniform vec3 uTop, uMid, uBottom, uSunDir, uSunColor, uSunsetTop, uSunsetMid, uSunsetBottom, uSunsetSun;
      uniform float uDayMix;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 top = mix(uSunsetTop, uTop, uDayMix);
        vec3 mid = mix(uSunsetMid, uMid, uDayMix);
        vec3 bot = mix(uSunsetBottom, uBottom, uDayMix);
        vec3 col = mix(bot, mid, smoothstep(0.25, 0.62, h));
        col = mix(col, top, smoothstep(0.55, 1.0, h));
        vec3 sunCol = mix(uSunsetSun, uSunColor, uDayMix);
        float sun = pow(max(dot(d, uSunDir), 0.0), 120.0);
        col += sunCol * sun * 2.2;
        float glow = pow(max(dot(d, uSunDir), 0.0), 6.0);
        col += sunCol * glow * 0.35;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.frustumCulled = false;
  scene.add(sky);
  return sky;
}

/* ---------------- Sun sprite ---------------- */
function buildSunSprite() {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeGlowTexture('rgba(255,248,210,1)', 'rgba(255,220,130,0.5)'),
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
  }));
  sprite.scale.set(260, 260, 1);
  scene.add(sprite);
  return sprite;
}

/* ---------------- Water ---------------- */
let waterMesh, waterMaterial;
function buildWater() {
  const geo = new THREE.PlaneGeometry(2400, 2200, 128, 128);
  geo.rotateX(-Math.PI / 2);
  waterMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uWaveCount: { value: 4 },
      uWaveScale: { value: 1.0 },
      uDeep: { value: new THREE.Color(0x0c6080) },
      uShallow: { value: new THREE.Color(0x4bc1df) },
      uSunsetDeep: { value: new THREE.Color(0x2a2438) },
      uSunsetShallow: { value: new THREE.Color(0x8a5a52) },
      uSky: { value: new THREE.Color(0xaee6f2) },
      uSunsetSky: { value: new THREE.Color(0xc98a6a) },
      uSunDir: { value: new THREE.Vector3(0.55, 0.38, -0.75).normalize() },
      uSunColor: { value: new THREE.Color(0xfff2c4) },
      uSunsetSun: { value: new THREE.Color(0xff9a4d) },
      uFogColor: { value: new THREE.Color(CONFIG.world.fogColor) },
      uDayMix: { value: 1.0 },
      uFogNear: { value: 260.0 },
      uFogFar: { value: 1500.0 },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uWaveCount;
      uniform float uWaveScale;
      varying vec3 vWorldPos;
      varying vec3 vNormal;
      float wave(vec2 p, float t, float s, vec2 dir, float amp, float freq) {
        return sin(dot(p, dir) * freq + t * s) * amp;
      }
      void main() {
        vec3 pos = position;
        float t = uTime * uWaveScale;
        float h = 0.0;
        vec3 n = vec3(0.0, 1.0, 0.0);
        float eps = 1.6;
        for (float i = 0.0; i < 5.0; i += 1.0) {
          if (i >= uWaveCount) break;
          vec2 dir1 = normalize(vec2(sin(i*1.7), cos(i*2.3)) + 0.0001);
          vec2 dir2 = normalize(vec2(cos(i*2.9), sin(i*1.1)) + 0.0001);
          float f1 = 0.09 * (1.0 + i * 0.35);
          float f2 = 0.14 * (1.0 + i * 0.42);
          float a1 = 1.2 / (1.0 + i * 0.8);
          float a2 = 0.7 / (1.0 + i * 0.9);
          float w1 = wave(pos.xz, t, 0.9 + i * 0.15, dir1, a1, f1);
          float w2 = wave(pos.xz, t, 1.3 + i * 0.22, dir2, a2, f2);
          h += w1 + w2;
          vec2 d1 = dir1 * cos(dot(pos.xz, dir1) * f1 + t * (0.9 + i*0.15)) * a1 * f1;
          vec2 d2 = dir2 * cos(dot(pos.xz, dir2) * f2 + t * (1.3 + i*0.22)) * a2 * f2;
          n = normalize(n + vec3(-(d1.x + d2.x), 0.0, -(d1.y + d2.y)) * 2.0);
        }
        pos.y += h;
        vWorldPos = (modelMatrix * vec4(pos, 1.0)).xyz;
        vNormal = normalize(normalMatrix * n);
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorldPos, 1.0);
      }`,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uDeep, uShallow, uSky, uSunDir, uSunColor, uFogColor;
      uniform vec3 uSunsetDeep, uSunsetShallow, uSunsetSky, uSunsetSun;
      uniform float uFogNear, uFogFar;
      uniform float uDayMix;
      varying vec3 vWorldPos;
      varying vec3 vNormal;
      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
        vec3 deep = mix(uSunsetDeep, uDeep, uDayMix);
        vec3 shallow = mix(uSunsetShallow, uShallow, uDayMix);
        vec3 skyc = mix(uSunsetSky, uSky, uDayMix);
        vec3 sunc = mix(uSunsetSun, uSunColor, uDayMix);
        vec3 col = mix(deep, shallow, clamp(N.y * 0.6 + 0.4, 0.0, 1.0));
        col = mix(col, skyc, fres * 0.85);
        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(dot(N, H), 0.0), 120.0);
        col += sunc * spec * 2.6;
        // warm sun-glint band on sunset water
        float glint = smoothstep(0.85, 1.0, N.y) * (1.0 - uDayMix);
        col += sunc * glint * 0.25;
        // foam on wave crests
        float foam = smoothstep(0.55, 0.9, N.y);
        col = mix(col, vec3(0.95, 0.98, 1.0), foam * 0.4);
        float d = length(vWorldPos.xz - cameraPosition.xz);
        col = mix(col, uFogColor, smoothstep(uFogNear, uFogFar, d));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  waterMesh = new THREE.Mesh(geo, waterMaterial);
  scene.add(waterMesh);
}

/* ---------------- Cloud system ---------------- */
const cloudSystem = {
  group: new THREE.Group(),
  puffs: [],
  count: 0,
  setCount(n) {
    this.count = n;
    while (this.puffs.length < n) {
      const puff = this.makePuff();
      this.puffs.push(puff);
      this.group.add(puff.mesh);
    }
    for (let i = 0; i < this.puffs.length; i++) {
      const p = this.puffs[i];
      if (i < n) { p.mesh.visible = true; }
      else { p.mesh.visible = false; }
    }
  },
  makePuff() {
    const mesh = new THREE.Sprite(new THREE.SpriteMaterial({
      map: texCloud, transparent: true, depthWrite: false, opacity: 0.85,
    }));
    const s = 26 + Math.random() * 34;
    mesh.scale.set(s, s * (0.45 + Math.random() * 0.3), 1);
    return {
      mesh,
      speed: 0.4 + Math.random() * 0.5,
      x: 40 + Math.random() * 420,
      reset() {
        this.x = 380 + Math.random() * 360;
        this.mesh.position.set(
          this.x,
          CONFIG.world.cloudYMin + Math.random() * (CONFIG.world.cloudYMax - CONFIG.world.cloudYMin),
          -120 - Math.random() * 480
        );
      },
    };
  },
  update(dt, jetX, scrollSpeed) {
    for (const p of this.puffs) {
      if (!p.mesh.visible) continue;
      p.x -= (scrollSpeed + p.speed) * dt;
      p.mesh.position.x = p.x - jetX;
      if (p.mesh.position.x < -520) p.reset();
    }
  },
};

/* ---------------- Islands ---------------- */
function makeIsland() {
  const g = new THREE.Group();
  const rockH = 10 + Math.random() * 8, rockR = 20 + Math.random() * 16;
  const rock = new THREE.Mesh(
    new THREE.ConeGeometry(rockR, rockH, 7, 1),
    new THREE.MeshStandardMaterial({ color: 0x8a7a5f, roughness: 1.0, flatShading: true })
  );
  rock.position.y = rockH / 2 - 2;
  rock.castShadow = true; rock.receiveShadow = true;
  g.add(rock);

  const top = new THREE.Mesh(
    new THREE.CylinderGeometry(rockR * 0.75, rockR * 0.9, 2.5, 7),
    new THREE.MeshStandardMaterial({ color: 0x4e9e4a, roughness: 0.9 })
  );
  top.position.y = rockH - 1;
  top.castShadow = true;
  g.add(top);

  // palms
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7d5c33, roughness: 1 });
  const leafMat = new THREE.MeshStandardMaterial({
    color: 0x3f8f3a, roughness: 0.85, side: THREE.DoubleSide,
  });
  const palmCount = 3 + Math.floor(Math.random() * 4);
  for (let i = 0; i < palmCount; i++) {
    const angle = Math.random() * Math.PI * 2;
    const r = rockR * 0.45 * Math.random();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 4.5, 5), trunkMat);
    trunk.position.set(Math.cos(angle) * r, rockH + 2.2, Math.sin(angle) * r);
    trunk.rotation.z = (Math.random() - 0.5) * 0.4;
    trunk.castShadow = true;
    g.add(trunk);
    const crown = new THREE.Mesh(new THREE.ConeGeometry(2.6, 1.6, 7, 1, true), leafMat);
    crown.position.set(trunk.position.x + trunk.rotation.z * 1.5, rockH + 4.8, trunk.position.z);
    g.add(crown);
  }
  g.userData.radius = rockR;
  return g;
}

const islandSystem = {
  items: [],
  spawn() {
    const g = makeIsland();
    g.position.set(420 + Math.random() * 120, 0, -320 - Math.random() * 420);
    g.scale.setScalar(0.7 + Math.random() * 0.7);
    this.items.push(g);
    scene.add(g);
  },
  update(dt, jetX, scrollSpeed) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const g = this.items[i];
      g.position.x -= scrollSpeed * dt;
      if (g.position.x < -360) {
        scene.remove(g);
        this.items.splice(i, 1);
      }
    }
  },
};

/* ---------------- Fighter jet model ---------------- */
function buildJetMesh(palette) {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: palette.body, metalness: 0.75, roughness: 0.28,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: palette.dark, metalness: 0.7, roughness: 0.35,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a1830, metalness: 0.1, roughness: 0.05,
    transmission: 0.85, transparent: true, opacity: 0.75, ior: 1.5,
  });

  // fuselage: tapered body
  const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.3, 12, 16), bodyMat);
  fuse.rotation.z = Math.PI / 2;
  fuse.position.x = -1.2;
  fuse.castShadow = true;
  g.add(fuse);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.4, 16), bodyMat);
  nose.rotation.z = -Math.PI / 2;
  nose.position.x = 4.8;
  nose.castShadow = true;
  g.add(nose);

  // canopy
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.62, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), glassMat);
  canopy.rotation.z = -Math.PI / 2;
  canopy.position.set(1.6, 0.45, 0);
  canopy.scale.set(2.1, 1, 1);
  g.add(canopy);

  // wings (swept)
  const wingGeo = new THREE.BoxGeometry(3.4, 0.14, 4.6);
  const wing = new THREE.Mesh(wingGeo, bodyMat);
  wing.position.set(-1.0, -0.12, 0);
  wing.rotation.x = 0.12;
  wing.castShadow = true;
  g.add(wing);

  // wing tips
  for (const s of [-1, 1]) {
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.5, 0.9), darkMat);
    tip.position.set(-0.4, -0.2, s * 2.45);
    g.add(tip);
  }

  // horizontal stabilizers
  for (const s of [-1, 1]) {
    const stab = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.1, 1.9), darkMat);
    stab.position.set(-4.6, 0.1, s * 1.3);
    stab.rotation.x = 0.18;
    g.add(stab);
  }

  // vertical tail
  const tail = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.9, 0.12), bodyMat);
  tail.position.set(-5.4, 0.85, 0);
  tail.rotation.x = -0.28;
  tail.castShadow = true;
  g.add(tail);

  // engines
  const engineGlows = [];
  for (const s of [-1, 1]) {
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 3, 12), darkMat);
    pod.rotation.z = Math.PI / 2;
    pod.position.set(-2.4, -0.3, s * 1.25);
    g.add(pod);

    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: texEngine, color: palette.glow, blending: THREE.AdditiveBlending,
      transparent: true, depthWrite: false,
    }));
    glow.scale.set(2.6, 2.6, 1);
    glow.position.set(-4.0, -0.3, s * 1.25);
    g.add(glow);
    engineGlows.push(glow);
  }

  // under-wing missiles
  for (const s of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 2.6, 8), darkMat);
    m.rotation.z = Math.PI / 2;
    m.position.set(-1.2, -0.45, s * 1.35);
    g.add(m);
    const tipM = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.5, 8), new THREE.MeshStandardMaterial({ color: 0xffdd44, emissive: 0x553300 }));
    tipM.rotation.z = -Math.PI / 2;
    tipM.position.set(0.15, -0.45, s * 1.35);
    g.add(tipM);
  }

  g.userData.engineGlows = engineGlows;
  return g;
}

/* ---------------- Jet (player) ---------------- */
const jet = {
  mesh: null,
  velY: 0,
  pitch: 0,
  roll: 0,
  bank: 0,
  fireTimer: 0,
  init() {
    this.mesh = buildJetMesh({ body: 0xc9d6e2, dark: 0x5a6472, glow: 0x66ccff });
    this.mesh.scale.setScalar(0.82);
    this.mesh.position.set(0, 22, 0);
    scene.add(this.mesh);
    // shadow blob under jet (cheap, always visible)
    const blob = new THREE.Mesh(
      new THREE.CircleGeometry(6, 24),
      new THREE.MeshBasicMaterial({ color: 0x001018, transparent: true, opacity: 0.28, depthWrite: false })
    );
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.15;
    this.mesh.add(blob);
    this.blob = blob;
  },
  update(dt, input, scrollSpeed) {
    // vertical control
    const targetLift = (input.up ? 1 : 0) - (input.down ? 1 : 0);
    this.velY += (targetLift * CONFIG.jet.lift - this.velY * 5 - CONFIG.jet.gravity * 0.25) * dt;
    this.velY = Math.max(-26, Math.min(26, this.velY));
    let y = this.mesh.position.y + this.velY * dt;
    if (y < CONFIG.jet.minAlt) { y = CONFIG.jet.minAlt; this.velY = Math.max(0, this.velY); }
    if (y > CONFIG.jet.maxAlt) { y = CONFIG.jet.maxAlt; this.velY = Math.min(0, this.velY); }
    this.mesh.position.y = y;

    // banking / roll
    const targetBank = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    this.bank += (targetBank * CONFIG.jet.rollRate - this.bank * 5) * dt;
    this.roll += (this.bank - this.roll) * Math.min(1, dt * 8);
    this.mesh.rotation.z = -this.roll * 0.5;
    // pitch with climb
    const targetPitch = this.velY * 0.03;
    this.pitch += (targetPitch - this.pitch) * Math.min(1, dt * CONFIG.jet.pitchLerp);
    this.mesh.rotation.x = this.pitch;

    // engine glow pulsing (faster when boosting)
    const pulse = 1 + Math.sin(state.time * 30) * 0.18 + (state.boosting ? 0.9 : 0);
    for (const gl of this.mesh.userData.engineGlows) {
      gl.scale.set(2.4 * pulse, 2.4 * pulse, 1);
    }

    // shadow blob on water
    this.blob.position.set(0, 0.15, 0);
    const blobScale = 0.85 + (this.mesh.position.y - 10) * 0.012;
    this.blob.scale.setScalar(Math.max(0.4, blobScale));
    this.blob.material.opacity = Math.max(0.08, 0.3 - (this.mesh.position.y - 10) * 0.004);

    // contrail particles
    const speed = scrollSpeed;
    this.contrailAcc = (this.contrailAcc || 0) - dt;
    if (this.contrailAcc <= 0) {
      this.contrailAcc = 0.02;
      particleSystem.emitContrail(this.mesh.position, this.roll, speed);
    }

    // firing
    this.fireTimer -= dt;
    if (input.fire && this.fireTimer <= 0 && state.missiles > 0) {
      this.fireTimer = CONFIG.jet.fireInterval;
      fireMissile(this.mesh);
    }
  },
};

/* ---------------- Missiles ---------------- */
function makeMissileMesh(isEnemy) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.2, 2.4, 8),
    new THREE.MeshStandardMaterial({ color: isEnemy ? 0xcc3344 : 0xe8eef5, metalness: 0.8, roughness: 0.3 })
  );
  body.rotation.z = Math.PI / 2;
  g.add(body);
  const nose = new THREE.Mesh(
    new THREE.ConeGeometry(0.18, 0.7, 8),
    new THREE.MeshStandardMaterial({ color: 0xffdd55, emissive: 0x665500 })
  );
  nose.rotation.z = -Math.PI / 2;
  nose.position.x = 1.5;
  g.add(nose);
  const trail = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texSmoke, color: isEnemy ? 0xff5566 : 0x99aabb, transparent: true, depthWrite: false,
  }));
  trail.scale.set(3, 3, 1);
  trail.position.x = -1.8;
  g.add(trail);
  g.userData.trail = trail;
  return g;
}

const missileSystem = {
  items: [],
  fire(origin, dir, isEnemy, target) {
    const m = makeMissileMesh(isEnemy);
    const world = new THREE.Vector3();
    origin.getWorldPosition(world);
    m.position.copy(world);
    m.userData = { isEnemy, speed: CONFIG.jet.missileSpeed * (isEnemy ? 0.8 : 1), target, life: 9, trailT: 0 };
    m.userData.trail = m.userData.trail || m.children[2];
    scene.add(m);
    this.items.push(m);
  },
  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const m = this.items[i];
      const u = m.userData;
      u.life -= dt;
      const dir = new THREE.Vector3(1, 0, 0);
      if (u.target && u.target.alive) {
        // homing
        const toT = new THREE.Vector3().subVectors(u.target.mesh.position, m.position).normalize();
        dir.lerp(toT, Math.min(1, dt * 3.2));
      }
      m.position.addScaledVector(dir, u.speed * dt);
      m.lookAt(m.position.clone().add(dir));
      // trail
      u.trailT -= dt;
      if (u.trailT <= 0) {
        u.trailT = 0.03;
        particleSystem.emitTrail(m.position, u.isEnemy ? 0xff6677 : 0x99bbdd);
      }
      if (u.life <= 0 || m.position.x < -120 || m.position.x > 400) {
        removeMissile(i);
        continue;
      }
      // hit detection
      if (u.isEnemy) {
        if (distToJet(m.position) < 2.6) {
          damageJet(8);
          explode(m.position, 4, 0xff7755);
          removeMissile(i);
          continue;
        }
      } else {
        let hit = false;
        for (const e of enemySystem.items) {
          if (!e.alive) continue;
          if (m.position.distanceTo(e.mesh.position) < 2.6) {
            damageEnemy(e, 55);
            hit = true;
            break;
          }
        }
        if (hit) {
          explode(m.position, 5, 0xffcc66);
          removeMissile(i);
        }
      }
    }
  },
  clear() {
    for (let i = this.items.length - 1; i >= 0; i--) removeMissile(i);
  },
};
function removeMissile(i) {
  const m = missileSystem.items[i];
  scene.remove(m);
  missileSystem.items.splice(i, 1);
}
function fireMissile(mesh) {
  const origin = new THREE.Vector3();
  mesh.localToWorld(origin.set(5.5, -0.3, 0));
  missileSystem.fire(mesh, new THREE.Vector3(1, 0, 0), false, state.lockedEnemy && state.lockedEnemy.alive ? state.lockedEnemy : null);
  state.missiles = Math.max(0, state.missiles - 1);
  dom.hud.missiles.textContent = state.missiles;
  if (state.missiles === 0) {
    showToast('موشکی باقی نمانده!');
    state.missiles = CONFIG.jet.startMissiles;
    dom.hud.missiles.textContent = state.missiles;
  }
}
function distToJet(p) {
  return p.distanceTo(jet.mesh.position);
}

/* ---------------- Enemies ---------------- */
function makeEnemy() {
  const mesh = buildJetMesh({ body: 0x8f2b2b, dark: 0x4a1c1c, glow: 0xff5544 });
  mesh.scale.setScalar(0.72);
  mesh.rotation.y = Math.PI;
  scene.add(mesh);
  return {
    mesh,
    alive: true,
    hp: 100,
    fireTimer: 1.2 + Math.random() * 2.5,
    vy: 0,
    yPhase: Math.random() * Math.PI * 2,
    targetY: 14 + Math.random() * 20,
  };
}

const enemySystem = {
  items: [],
  spawn() {
    const e = makeEnemy();
    e.mesh.position.set(CONFIG.world.enemyX + Math.random() * 40, 12 + Math.random() * 26, -10 - Math.random() * 30);
    this.items.push(e);
  },
  update(dt, scrollSpeed) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const e = this.items[i];
      if (!e.alive) continue;
      // approach
      const dx = jet.mesh.position.x - e.mesh.position.x;
      const speed = scrollSpeed * 0.72;
      e.mesh.position.x -= speed * dt;
      // weave vertically
      e.yPhase += dt * 0.8;
      e.targetY += Math.sin(e.yPhase) * 6 * dt;
      e.targetY = Math.max(9, Math.min(38, e.targetY));
      e.mesh.position.y += (e.targetY - e.mesh.position.y) * Math.min(1, dt * 1.5);
      // face the player (mirrored)
      e.mesh.rotation.z = Math.sin(e.yPhase) * 0.35;

      // engine glow pulse
      const pulse = 1 + Math.sin(state.time * 28 + i) * 0.2;
      for (const gl of e.mesh.userData.engineGlows) gl.scale.set(2.2 * pulse, 2.2 * pulse, 1);

      // firing
      e.fireTimer -= dt;
      if (e.fireTimer <= 0 && e.mesh.position.x < 150 && Math.abs(e.mesh.position.y - jet.mesh.position.y) < 18) {
        e.fireTimer = 2.0 + Math.random() * 2.5;
        missileSystem.fire(e.mesh, new THREE.Vector3(-1, 0, 0), true, null);
      }

      // off-screen removal
      if (e.mesh.position.x < -140) {
        removeEnemy(i);
        continue;
      }
      if (e.mesh.position.x < jet.mesh.position.x - 6 && Math.random() < dt * 0.5) {
        // passed by: small ramming risk
        if (Math.abs(e.mesh.position.y - jet.mesh.position.y) < 2.5) damageJet(6);
      }
    }
  },
  clear() {
    for (let i = this.items.length - 1; i >= 0; i--) removeEnemy(i);
  },
};
function removeEnemy(i) {
  const e = enemySystem.items[i];
  scene.remove(e.mesh);
  e.alive = false;
  enemySystem.items.splice(i, 1);
}
function damageEnemy(e, dmg) {
  e.hp -= dmg;
  if (e.hp <= 0) {
    explode(e.mesh.position, 9, 0xff8844);
    state.score += 120;
    removeEnemy(enemySystem.items.indexOf(e));
    dom.hud.score.textContent = state.score;
  }
}

/* ---------------- Explosions & particles ---------------- */
const particleSystem = {
  pool: [],
  cap: 900,
  setCap(n) {
    this.cap = n;
    for (const p of this.pool) if (p.mesh) p.mesh.visible = true;
  },
  emit(pos, opts = {}) {
    const {
      count = 8, size = 3, color = 0xffcc66, speed = 8, life = 0.8,
      map = texExplosion, grow = 0, additive = true,
    } = opts;
    for (let i = 0; i < count; i++) {
      if (this.activeCount() >= this.cap) break;
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map, color, transparent: true, depthWrite: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      }));
      const a = Math.random() * Math.PI * 2;
      const b = (Math.random() - 0.2) * Math.PI;
      const v = speed * (0.4 + Math.random() * 0.8);
      sprite.scale.set(size, size, 1);
      sprite.position.copy(pos);
      scene.add(sprite);
      this.pool.push({
        mesh: sprite,
        vx: Math.cos(a) * Math.cos(b) * v,
        vy: Math.sin(b) * v + 2,
        vz: Math.sin(a) * Math.cos(b) * v,
        life, maxLife: life, grow,
      });
    }
  },
  activeCount() {
    let n = 0;
    for (const p of this.pool) if (p.mesh.visible) n++;
    return n;
  },
  emitTrail(pos, color) {
    this.emit(pos, { count: 2, size: 3.4, color, speed: 1.5, life: 0.6, map: texSmoke, additive: false, grow: 6 });
  },
  emitContrail(pos, roll, speed) {
    const spread = 0.35;
    for (const s of [-1, 1]) {
      const p = pos.clone().add(new THREE.Vector3(-5.2, -0.3, s * 1.25));
      this.emit(p, { count: 2, size: 2.6, color: 0xffffff, speed: 1.0, life: 0.7, map: texSmoke, additive: false, grow: 5 });
    }
  },
  update(dt) {
    for (let i = this.pool.length - 1; i >= 0; i--) {
      const p = this.pool[i];
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        scene.remove(p.mesh);
        this.pool.splice(i, 1);
        continue;
      }
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.vy -= 6 * dt;
      const k = p.life / p.maxLife;
      p.mesh.scale.setScalar(Math.max(0.3, p.mesh.scale.x + p.grow * dt));
      p.mesh.material.opacity = k * (p.mesh.material.map === texSmoke ? 0.6 : 1);
    }
  },
};

function explode(pos, power, color) {
  particleSystem.emit(pos, { count: Math.round(14 + power * 3), size: 4 + power, color, speed: 10 + power * 2, life: 0.9 });
  particleSystem.emit(pos, { count: Math.round(6 + power * 2), size: 6 + power * 1.2, color: 0x555555, speed: 4, life: 1.4, map: texSmoke, additive: false, grow: 10 });
  // flash light
  const light = new THREE.PointLight(color, 30 * power / 6, 60);
  light.position.copy(pos);
  scene.add(light);
  flashLights.push({ light, life: 0.12 });
}
const flashLights = [];
function updateFlashLights(dt) {
  for (let i = flashLights.length - 1; i >= 0; i--) {
    const f = flashLights[i];
    f.life -= dt;
    f.light.intensity = Math.max(0, 30 * (f.life / 0.12));
    if (f.life <= 0) {
      scene.remove(f.light);
      flashLights.splice(i, 1);
    }
  }
}

function damageJet(amount) {
  state.health -= amount;
  dom.hud.flash.style.opacity = '1';
  setTimeout(() => { dom.hud.flash.style.opacity = '0'; }, 120);
  if (state.health <= 0) {
    state.health = 0;
    explode(jet.mesh.position.clone().add(new THREE.Vector3(0, 0, 0)), 12, 0xff6644);
    gameOver();
  }
  dom.hud.health.style.width = state.health + '%';
  dom.hud.health.style.background = state.health < 35
    ? 'linear-gradient(90deg,#ff3b3b,#ff8a3b)' : 'linear-gradient(90deg,#2bff88,#36e0ff)';
}

/* ---------------- Camera ---------------- */
const cam = {
  target: new THREE.Vector3(),
  tmp: new THREE.Vector3(),
  update(dt) {
    const jx = jet.mesh.position.x;
    const jy = jet.mesh.position.y;
    const desired = new THREE.Vector3(jx - 17, jy + 5.2, 8.5);
    const lookAt = new THREE.Vector3(jx + 12, jy + 1.6, -3);
    const k = Math.min(1, dt * 5);
    this.target.lerp(desired, k);
    camera.position.lerp(this.target, k);
    this.tmp.lerp(lookAt, k);
    camera.lookAt(this.tmp);
  },
};

/* ---------------- Day / golden-hour cycle (matches the reel's look) ---------------- */
const DAY = {
  sunDir: new THREE.Vector3(0.55, 0.42, -0.72).normalize(),
  sunColor: new THREE.Color(0xfff2c4),
  fog: new THREE.Color(0x9fc4e8),
  lightColor: new THREE.Color(0xfff0d8),
  lightIntensity: 2.2,
};
const SUNSET = {
  sunDir: new THREE.Vector3(0.85, 0.12, -0.52).normalize(),
  sunColor: new THREE.Color(0xff8a45),
  fog: new THREE.Color(0xd9a084),
  lightColor: new THREE.Color(0xffa060),
  lightIntensity: 1.7,
};
function updateDayCycle(time, jx) {
  // 75-second cycle: day (1) <-> golden hour (0)
  const mix = 0.5 + 0.5 * Math.sin((time * Math.PI * 2) / 75);
  const dayMix = Math.max(0, Math.min(1, mix));

  const skyU = skyMesh.material.uniforms;
  skyU.uDayMix.value = dayMix;
  skyU.uSunDir.value.copy(DAY.sunDir).lerp(SUNSET.sunDir, 1 - dayMix).normalize();

  const waterU = waterMaterial.uniforms;
  waterU.uDayMix.value = dayMix;
  waterU.uSunDir.value.copy(skyU.uSunDir.value);

  const sunCol = DAY.sunColor.clone().lerp(SUNSET.sunColor, 1 - dayMix);
  sunSprite.material.color.copy(sunCol);
  const sunY = 120 + (1 - dayMix) * -65;
  sunSprite.position.set(jx + 240, sunY, -520);
  sunSprite.scale.setScalar(240 + (1 - dayMix) * 60);

  scene.fog.color.copy(DAY.fog.clone().lerp(SUNSET.fog, 1 - dayMix));

  if (sunLight) {
    sunLight.color.copy(DAY.lightColor.clone().lerp(SUNSET.lightColor, 1 - dayMix));
    sunLight.intensity = DAY.lightIntensity + (SUNSET.lightIntensity - DAY.lightIntensity) * (1 - dayMix);
    const ld = DAY.sunDir.clone().lerp(SUNSET.sunDir, 1 - dayMix).normalize();
    sunLight.position.set(jx + 180 + ld.x * 200, 40 + ld.y * 260, -420 + ld.z * 300);
    sunLight.target.position.set(jx, 20, 0);
  }
}

/* ---------------- Input ---------------- */
const input = { up: false, down: false, left: false, right: false, fire: false };
const keyMap = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  Space: 'fire',
};
addEventListener('keydown', (e) => {
  if (keyMap[e.code]) { input[keyMap[e.code]] = true; e.preventDefault(); }
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') tryBoost(true);
});
addEventListener('keyup', (e) => {
  if (keyMap[e.code]) { input[keyMap[e.code]] = false; e.preventDefault(); }
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') tryBoost(false);
});

// touch steering: drag anywhere on the play area
let steerTouch = null;
dom.steerZone.addEventListener('touchstart', (e) => {
  if (state.running && !state.paused) steerTouch = { id: e.changedTouches[0].identifier, y0: e.changedTouches[0].clientY, x0: e.changedTouches[0].clientX };
}, { passive: true });
dom.steerZone.addEventListener('touchmove', (e) => {
  if (!steerTouch) return;
  for (const t of e.changedTouches) {
    if (t.identifier !== steerTouch.id) continue;
    const dy = (t.clientY - steerTouch.y0) / 120;
    const dx = (t.clientX - steerTouch.x0) / 120;
    input.up = dy < -0.25; input.down = dy > 0.25;
    input.left = dx > 0.25; input.right = dx < -0.25;
    if (Math.abs(dy) < 0.25) { input.up = false; input.down = false; }
    if (Math.abs(dx) < 0.25) { input.left = false; input.right = false; }
  }
}, { passive: true });
dom.steerZone.addEventListener('touchend', () => { steerTouch = null; input.up = input.down = input.left = input.right = false; }, { passive: true });

dom.btnFire.addEventListener('touchstart', (e) => { e.preventDefault(); input.fire = true; }, { passive: false });
dom.btnFire.addEventListener('touchend', (e) => { e.preventDefault(); input.fire = false; }, { passive: false });
dom.btnFire.addEventListener('touchcancel', () => { input.fire = false; });
dom.btnBoost.addEventListener('touchstart', (e) => { e.preventDefault(); tryBoost(true); }, { passive: false });
dom.btnBoost.addEventListener('touchend', (e) => { e.preventDefault(); tryBoost(false); }, { passive: false });
dom.btnPause.addEventListener('click', togglePause);

/* ---------------- Boost ---------------- */
function tryBoost(on) {
  if (!state.running || state.paused) return;
  state.boosting = on;
}
function updateBoost(dt) {
  if (state.boosting && state.boost > 1) {
    state.boost = Math.max(0, state.boost - dt * 34);
  } else {
    state.boosting = false;
    state.boost = Math.min(100, state.boost + dt * 9);
  }
  dom.hud.boost.style.width = state.boost + '%';
}

/* ---------------- HUD ---------------- */
let toastTimer = null;
function toast(msg) {
  dom.hud.toast.textContent = msg;
  dom.hud.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => dom.hud.toast.classList.remove('show'), 1400);
}
function updateHUD() {
  const speed = CONFIG.jet.baseSpeed * (state.boosting && state.boost > 1 ? CONFIG.jet.boostMul : 1);
  dom.hud.speed.textContent = Math.round(speed);
  dom.hud.alt.textContent = Math.round(jet.mesh.position.y * 30);
  // lock warning
  let nearest = null, nearestD = 999;
  for (const e of enemySystem.items) {
    if (!e.alive) continue;
    const d = Math.hypot(e.mesh.position.x - jet.mesh.position.x, (e.mesh.position.y - jet.mesh.position.y) * 2);
    if (d < nearestD && e.mesh.position.x > jet.mesh.position.x) { nearestD = d; nearest = e; }
  }
  state.lockedEnemy = nearest;
  dom.hud.lock.style.opacity = nearestD < 40 ? '1' : '0';
  if (nearest) dom.hud.lock.textContent = `هدف: ${Math.round(nearestD)} م`;
}

/* ---------------- Spawners ---------------- */
let islandTimer = 30;
let enemyTimer = 4;
function updateSpawners(dt, scrollSpeed) {
  islandTimer -= dt;
  if (islandTimer <= 0) {
    islandTimer = CONFIG.world.islandXGap[0] / scrollSpeed + Math.random() * (CONFIG.world.islandXGap[1] - CONFIG.world.islandXGap[0]) / scrollSpeed;
    islandSystem.spawn();
  }
  enemyTimer -= dt;
  if (enemyTimer <= 0) {
    enemyTimer = 3.2 + Math.random() * 3.2;
    if (enemySystem.items.length < 5) enemySystem.spawn();
  }
}

/* ---------------- Main loop ---------------- */
let lastTime = 0;
let fpsSamples = [];
let fpsCheckTimer = 0;
function animate(t) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (t - lastTime) / 1000 || 0.016);
  lastTime = t;

  if (state.running && !state.paused) {
    state.time += dt;
    const boostActive = state.boosting && state.boost > 1;
    const scrollSpeed = CONFIG.jet.baseSpeed * (boostActive ? CONFIG.jet.boostMul : 1);

    jet.update(dt, input, scrollSpeed);
    missileSystem.update(dt);
    enemySystem.update(dt, scrollSpeed);
    updateSpawners(dt, scrollSpeed);
    cloudSystem.update(dt, jet.mesh.position.x, scrollSpeed);
    islandSystem.update(dt, jet.mesh.position.x, scrollSpeed);
    particleSystem.update(dt);
    updateFlashLights(dt);
    updateBoost(dt);
    updateHUD();

    // world follow
    const jx = jet.mesh.position.x;
    waterMesh.position.x = jx - 100;
    waterMesh.position.z = -200;
    waterMaterial.uniforms.uTime.value = state.time;
    skyMesh.position.x = jx;
    updateDayCycle(state.time, jx);
    cam.update(dt);

    // adaptive quality (check every ~2.5s of gameplay)
    if (state.autoQuality) {
      fpsCheckTimer -= dt;
      if (fpsCheckTimer <= 0) {
        fpsCheckTimer = 2.5;
        fpsSamples = [];
      }
      fpsSamples.push(1 / dt);
      if (fpsSamples.length >= 120) {
        const avg = fpsSamples.reduce((a, b) => a + b, 0) / fpsSamples.length;
        fpsSamples = [];
        if (avg < 45 && currentQuality !== 'low') {
          const idx = state.qualityOrder.indexOf(currentQuality);
          applyQuality(state.qualityOrder[Math.min(3, idx + 1)]);
        } else if (avg > 58) {
          const idx = state.qualityOrder.indexOf(currentQuality);
          if (idx > 0) applyQuality(state.qualityOrder[idx - 1]);
        }
      }
    }
  }

  if (composer) composer.render();
  else renderer.render(scene, camera);
}

/* ---------------- Lifecycle ---------------- */
function startGame() {
  state.running = true;
  state.paused = false;
  state.time = 0;
  state.score = 0;
  state.health = 100;
  state.missiles = CONFIG.jet.startMissiles;
  state.boost = 100;
  state.lockedEnemy = null;
  jet.mesh.position.set(0, 22, 0);
  jet.velY = 0; jet.roll = 0; jet.bank = 0; jet.pitch = 0;
  enemySystem.clear();
  missileSystem.clear();
  islandSystem.items.forEach((g) => scene.remove(g));
  islandSystem.items.length = 0;
  dom.hud.score.textContent = '0';
  dom.hud.health.style.width = '100%';
  dom.hud.health.style.background = 'linear-gradient(90deg,#2bff88,#36e0ff)';
  dom.overlay.classList.remove('visible');
  dom.overlay.classList.add('hidden');
  dom.pauseScreen.classList.add('hidden');
  toast('بازی شروع شد!');
}
function togglePause() {
  if (!state.running) return;
  state.paused = !state.paused;
  dom.pauseScreen.classList.toggle('hidden', !state.paused);
}
function gameOver() {
  state.running = false;
  dom.hud.flash.style.opacity = '1';
  showGameOver();
}
function showGameOver() {
  dom.overlay.querySelector('.overlay-card').innerHTML =
    `<h1>SKYY RIDER</h1>
     <p class="subtitle">بازی تمام شد · امتیاز: ${state.score}</p>
     <div class="mode-row">
       <button id="btn-start">شروع دوباره</button>
     </div>
     <div class="quality-row" id="quality-row">
       <span class="q-label">کیفیت گرافیکی:</span>
       <button data-q="ultra">خیلی بالا</button>
       <button data-q="high">بالا</button>
       <button data-q="normal">عادی</button>
       <button data-q="low">پایین</button>
       <button data-q="auto" class="active">خودکار</button>
     </div>`;
  dom.overlay.classList.remove('hidden');
  document.getElementById('btn-start').addEventListener('click', restartFromOverlay);
  wireQualityButtons();
}
function restartFromOverlay() {
  // restore original overlay markup
  dom.overlay.querySelector('.overlay-card').innerHTML =
    `<h1>SKYY RIDER</h1>
     <p class="subtitle">جنگنده سواری افقی · گرافیک فوق‌العاده</p>
     <div class="mode-row">
       <button id="btn-start">شروع بازی</button>
     </div>
     <div class="quality-row" id="quality-row">
       <span class="q-label">کیفیت گرافیکی:</span>
       <button data-q="ultra">خیلی بالا</button>
       <button data-q="high">بالا</button>
       <button data-q="normal">عادی</button>
       <button data-q="low">پایین</button>
       <button data-q="auto" class="active">خودکار</button>
     </div>
     <p class="hint" id="ctrl-hint"></p>`;
  document.getElementById('btn-start').addEventListener('click', startGame);
  document.getElementById('ctrl-hint').textContent = isTouch
    ? 'رها کن روی صفحه برای هدایت / دکمه‌های شلیک و بوست'
    : 'دستورات: ← → لت/چرخش · ↑↓ بالا/پایین · Space = شلیک · شست = بوست';
  wireQualityButtons();
  startGame();
}

/* ---------------- Quality UI ---------------- */
function wireQualityButtons() {
  const row = document.getElementById('quality-row');
  if (!row) return;
  row.querySelectorAll('button').forEach((b) => {
    b.onclick = () => {
      state.quality = b.dataset.q;
      state.autoQuality = b.dataset.q === 'auto';
      row.querySelectorAll('button').forEach((x) => x.classList.remove('active'));
      b.classList.add('active');
      applyQuality(b.dataset.q === 'auto' ? 'ultra' : b.dataset.q);
    };
  });
}

/* ---------------- Init ---------------- */
let skyMesh, sunSprite, sunLight;
function init() {
  renderer = new THREE.WebGLRenderer({ canvas: dom.canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  scene = new THREE.Scene();
  scene.fog = new THREE.Fog(CONFIG.world.fogColor, 400, 1600);

  camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.5, 3000);
  camera.position.set(-17, 27, 8.5);

  skyMesh = buildSky();
  sunSprite = buildSunSprite();
  buildWater();

  // lights
  sunLight = new THREE.DirectionalLight(0xfff0d8, 2.2);
  sunLight.position.set(180, 160, -420);
  scene.add(sunLight);
  scene.add(sunLight.target);
  const hemi = new THREE.HemisphereLight(0xa8c8ec, 0x20304a, 0.9);
  scene.add(hemi);

  // systems
  cloudSystem.group.position.set(0, 0, -160);
  scene.add(cloudSystem.group);
  cloudSystem.setCount(QUALITY.ultra.clouds);
  for (const p of cloudSystem.puffs) p.reset();

  jet.init();
  cam.update(1);

  // initial quality
  applyQuality('ultra');

  // UI
  document.getElementById('btn-start').addEventListener('click', startGame);
  dom.btnResume.addEventListener('click', togglePause);
  dom.btnQuit.addEventListener('click', () => {
    state.running = false;
    dom.pauseScreen.classList.add('hidden');
    dom.overlay.classList.remove('hidden');
    dom.overlay.querySelector('.overlay-card').innerHTML =
      `<h1>SKYY RIDER</h1>
       <p class="subtitle">جنگنده سواری افقی · گرافیک فوق‌العاده</p>
       <div class="mode-row">
         <button id="btn-start">شروع بازی</button>
       </div>
       <div class="quality-row" id="quality-row">
         <span class="q-label">کیفیت گرافیکی:</span>
         <button data-q="ultra">خیلی بالا</button>
         <button data-q="high">بالا</button>
         <button data-q="normal">عادی</button>
         <button data-q="low">پایین</button>
         <button data-q="auto" class="active">خودکار</button>
       </div>
       <p class="hint" id="ctrl-hint"></p>`;
    document.getElementById('btn-start').addEventListener('click', startGame);
    document.getElementById('ctrl-hint').textContent = dom.ctrlHint.textContent;
    wireQualityButtons();
  });
  wireQualityButtons();

  addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    if (composer) composer.setSize(window.innerWidth, window.innerHeight);
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  requestAnimationFrame(animate);
}

init();
