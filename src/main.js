// نقطه شروع — دوربین ماهواره‌ای، انتخاب هدف با لمس/کلیک، سیم‌کشی کل بازی
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { createWorld, heightAt, islandAt, onPlayerIsland, WORLD, ISLANDS } from './world.js';
import { createCities } from './city.js';
import { createUnits } from './units.js';
import { createCombat, updatePuffs } from './combat.js';
import { createAI } from './ai.js';
import { createUI } from './ui.js';
import { createAudio } from './audio.js';
import { makeConfig, WEAPON_MAP } from './config.js';

/* ---------- رندرر ---------- */
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.75;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 20, WORLD * 4);

/* ---------- دوربین مداری (ماهواره) ---------- */
const cam = {
  target: new THREE.Vector3(0, 0, 0),
  yaw: 0.15,
  pitch: 0.92,          // زاویه ارتفاع (رادیان از افق)
  dist: 15500,
  minDist: 850,
  maxDist: 17500,
  shake: 0,
  follow: false,
};
function applyCamera() {
  const horiz = Math.cos(cam.pitch) * cam.dist;
  const y = Math.sin(cam.pitch) * cam.dist;
  camera.position.set(
    cam.target.x + Math.sin(cam.yaw) * horiz,
    cam.target.y + y,
    cam.target.z + Math.cos(cam.yaw) * horiz,
  );
  if (cam.shake > 0.001) {
    camera.position.x += (Math.random() - 0.5) * cam.shake;
    camera.position.y += (Math.random() - 0.5) * cam.shake * 0.6;
    camera.position.z += (Math.random() - 0.5) * cam.shake;
    cam.shake *= 0.9;
  }
  camera.lookAt(cam.target);
}
function zoomBy(f) {
  cam.dist = Math.max(cam.minDist, Math.min(cam.maxDist, cam.dist * f));
}
function rotateBy(a) { cam.yaw += a; }
function panBy(dx, dy) {
  // جابجایی هدف روی صفحه زمین متناسب با چرخش دوربین
  const fwd = new THREE.Vector3(-Math.sin(cam.yaw), 0, -Math.cos(cam.yaw));
  const right = new THREE.Vector3(Math.cos(cam.yaw), 0, -Math.sin(cam.yaw));
  const k = cam.dist * 0.00135;
  cam.target.addScaledVector(right, -dx * k);
  cam.target.addScaledVector(fwd, dy * k);
  cam.target.x = Math.max(-WORLD * 0.55, Math.min(WORLD * 0.55, cam.target.x));
  cam.target.z = Math.max(-WORLD * 0.55, Math.min(WORLD * 0.55, cam.target.z));
}
function panTo(x, z) { cam.target.set(x, 0, z); }

/* ---------- ورودی لمسی/موس ---------- */
const pointers = new Map();
let lastPinchDist = 0, lastPinchAngle = 0;
let buildMode = null;

canvas.addEventListener('contextmenu', e => e.preventDefault());

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, {
    x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY,
    moved: false, button: e.button, t: performance.now(),
  });
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    lastPinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    lastPinchAngle = Math.atan2(b.y - a.y, b.x - a.x);
  }
});

canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 9) p.moved = true;

  if (pointers.size === 1) {
    if (p.button === 2) {
      cam.yaw -= dx * 0.006;
      cam.pitch = Math.max(0.32, Math.min(1.45, cam.pitch + dy * 0.005));
    } else if (p.moved) {
      panBy(dx, dy);
    }
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    if (lastPinchDist > 0) {
      const ratio = lastPinchDist / Math.max(1, d);
      if (Math.abs(ratio - 1) > 0.004) zoomBy(Math.pow(ratio, 0.85));
      cam.yaw -= (ang - lastPinchAngle) * 0.9;
      // جابجایی با مرکز دو انگشت
      panBy(dx * 0.5, dy * 0.5);
    }
    lastPinchDist = d; lastPinchAngle = ang;
    p.moved = true;
  }
});

function endPointer(e) {
  const p = pointers.get(e.pointerId);
  pointers.delete(e.pointerId);
  lastPinchDist = 0;
  if (!p) return;
  const dt = performance.now() - p.t;
  if (!p.moved && dt < 600 && pointers.size === 0) {
    handleTap(e.clientX, e.clientY);
  }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', (e) => pointers.delete(e.pointerId));

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  zoomBy(e.deltaY > 0 ? 1.09 : 0.92);
}, { passive: false });

/* ---------- انتخاب هدف (لمس/کلیک) ---------- */
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let targetMarker = null;

function makeTargetMarker() {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.95, depthTest: true });
  const ring = new THREE.Mesh(new THREE.RingGeometry(30, 38, 40), mat);
  ring.rotation.x = -Math.PI / 2;
  g.add(ring);
  const ring2 = new THREE.Mesh(new THREE.RingGeometry(58, 63, 40), mat.clone());
  ring2.material.opacity = 0.45;
  ring2.rotation.x = -Math.PI / 2;
  g.add(ring2);
  for (let i = 0; i < 4; i++) {
    const tick = new THREE.Mesh(new THREE.PlaneGeometry(7, 28), mat.clone());
    tick.rotation.x = -Math.PI / 2;
    const a = i * Math.PI / 2;
    tick.position.set(Math.cos(a) * 82, 0, Math.sin(a) * 82);
    tick.rotation.z = -a;
    g.add(tick);
  }
  // بدون پرتو عمودی — نشانگر فقط روی زمین و با عمق‌سنجی
  g.traverse(o => { if (o.material) { o.material.depthTest = true; o.material.depthWrite = false; } });
  return g;
}

function handleTap(cx, cy) {
  ndc.x = (cx / window.innerWidth) * 2 - 1;
  ndc.y = -(cy / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObject(world.ground, false);
  if (!hits.length) return;
  const pt = hits[0].point;

  // حالت ساختمان‌سازی
  if (buildMode) {
    const res = cities.home.build(buildMode, pt.x, pt.z);
    if (res.ok) {
      if (money < (res.b.cost || 0)) {
        res.b.alive = false; res.b.mesh.visible = false; // بازگشت
        ui.pushLog('⚠️ بودجه کافی نیست', 'hit');
        return;
      }
      addMoney(-(res.b.cost || 0));
      ui.pushLog(`🏗 ${res.b.name} ساخته شد`, 'good');
      ui.showCombo(`-${(res.b.cost || 0).toLocaleString('fa')} 💰`);
    } else {
      ui.pushLog('⚠️ ' + res.msg, 'hit');
    }
    return;
  }

  // انتخاب هدف
  const building = cities.home.buildingAt(pt.x, pt.z, 130) || cities.enemy.buildingAt(pt.x, pt.z, 130);
  const t = {
    x: pt.x, z: pt.z, y: pt.y,
    building: building && building.alive ? building : null,
  };
  if (t.building) { t.x = t.building.x; t.z = t.building.z; t.y = t.building.y; }
  ui.setTarget(t);
  // نشانگر
  if (!targetMarker) { targetMarker = makeTargetMarker(); scene.add(targetMarker); }
  targetMarker.visible = true;
  targetMarker.position.set(t.x, Math.max(t.y, heightAt(t.x, t.z)) + 6, t.z);
}

/* ---------- وضعیت بازی ---------- */
const audio = createAudio();
const config = makeConfig({ difficulty: 'normal' });
let score = 0, money = 6000, elapsed = 0, started = false;
function addScore(n) { score += n; }
function addMoney(n) { money = Math.max(0, money + n); }

const loadFill = document.getElementById('loadFill');
const loadTxt = document.getElementById('loadTxt');

const world = createWorld(scene, {
  hour: 14, weather: 'clear', camera,
  onAsset: (name, ok) => {
    if (name === 'terrain_sat') {
      loadFill.style.width = '100%';
      setTimeout(() => { loadTxt.classList.add('hidden'); document.getElementById('loadBar').style.display = 'none'; }, 600);
      if (ok) ui.pushLog('🛰 نقشه ماهواره‌ای با کیفیت بالا بارگذاری شد', 'good');
      else ui.pushLog('نقشه پایه آماده است');
    }
  },
  onLightning: () => { audio.explosion(0.25); },
});
loadFill.style.width = '55%';

const cities = createCities(scene, world);
const units = createUnits(scene, world, cities);
const combat = createCombat(scene, world, cities, units, audio);

/* ---------- ماژول UI ---------- */
const ui = createUI({
  camera, world, cities, units, combat, audio,
  get elapsed() { return elapsed; },
  getScore: () => score,
  getMoney: () => money,
  getZoomPct: () => Math.round(10 + (1 - (cam.dist - cam.minDist) / (cam.maxDist - cam.minDist)) * 90),
  fireAt: (t, weaponKey, tacticKey) => fireAt(t, weaponKey, tacticKey),
  comboAttack: (t) => comboAttack(t),
  launchFighter: (t) => launchFighter(t),
  launchDrone: (t) => launchDrone(t),
  setFollow: (on) => { cam.follow = on; if (on) ui.pushLog('📹 دوربین موشک را دنبال می‌کند'); },
  goHome: () => { const h = ISLANDS[0]; panTo(h.cx, h.cz); },
  zoom: (f) => zoomBy(f),
  rotate: (a) => rotateBy(a),
  panTo: (x, z) => panTo(x, z),
  setBuildMode: (k) => { buildMode = k; },
  setHour: (h) => world.setHour(h),
  setWeather: (w) => world.setWeather(w),
});

/* ---------- شلیک ---------- */
function fireAt(t, weaponKey, tacticKey, isCombo = false) {
  const pt = { x: t.x, z: t.z, y: heightAt(t.x, t.z) };
  const res = combat.fireStrike(pt, weaponKey, tacticKey, 'player', (r) => {
    if (r && r.ok === false) ui.pushLog('⚠️ ' + r.msg, 'hit');
  });
  if (res) {
    const w = WEAPON_MAP[weaponKey];
    ui.pushLog(`🚀 شلیک ${w.name}${t.building ? ` → ${t.building.name}` : ''}`, 'good');
    audio.resume();
    if (isCombo) ui.showCombo(`💥 ${w.name} × ${tacticKey}`);
    cam.shake = Math.max(cam.shake, 6);
  }
}
function comboAttack(t) {
  // سه‌گانه با فاصله کم
  fireAt(t, document.getElementById('weaponSel').value, document.getElementById('tacticSel').value, true);
  setTimeout(() => fireAt({ x: t.x + 160, z: t.z + 120, building: null }, 'grad', 'barrage'), 700);
  setTimeout(() => fireAt({ x: t.x - 150, z: t.z - 110, building: null }, 'smart155', 'barrage'), 1400);
  ui.showCombo('🔥 حمله ترکیبی سه‌مرحله‌ای!');
}
function launchFighter(t) {
  const tgt = t && t.building ? { x: t.building.x, z: t.building.z }
    : t ? { x: t.x, z: t.z }
      : (() => { const k = cities.enemy.buildings.find(b => b.alive && b.isKey); return k ? { x: k.x, z: k.z } : { x: ISLANDS[1].cx, z: ISLANDS[1].cz }; })();
  audio.resume();
  units.spawnFriendlyFighter(tgt, (ev, f, p) => {
    if (ev === 'liftoff') { ui.pushLog('🛫 جنگنده شما از باند بلند شد', 'good'); audio.missile(); }
    if (ev === 'bomb') {
      const wk = document.getElementById('weaponSel').value;
      const w = WEAPON_MAP[wk];
      combat.dropBomb(p.x, p.z, 'player', w && (w.kind === 'bomb' || w.kind === 'nuke') ? wk : 'smart155');
    }
  });
  ui.pushLog('🛫 جنگنده در حال تاکسی به باند…', 'good');
}

function launchDrone(t) {
  const tgt = t && t.building ? { x: t.building.x, z: t.building.z }
    : t ? { x: t.x, z: t.z }
      : (() => { const k = cities.enemy.buildings.find(b => b.alive && b.isKey); return k ? { x: k.x, z: k.z } : { x: ISLANDS[1].cx, z: ISLANDS[1].cz }; })();
  audio.resume();
  units.spawnDrone('player', tgt, (ev, d, p) => {
    if (ev === 'liftoff') { ui.pushLog('🛩️ پهپاد رزمی شما از باند بلند شد', 'good'); audio.missile(0.35); }
    if (ev === 'bomb') {
      const wk = document.getElementById('weaponSel').value;
      const w = WEAPON_MAP[wk];
      combat.dropBomb(p.x, p.z, 'player', w && (w.kind === 'bomb' || w.kind === 'nuke') ? wk : 'smart155');
    }
    if (ev === 'impact' && p) combat.explode({ x: p.x, y: p.y ?? 0, z: p.z }, 55, 1.5, 'player', 80, true);
  });
  ui.pushLog('🛩️ پهپاد رزمی در حال تاکسی به باند…', 'good');
}

/* ---------- هوک‌های یگان‌ها ---------- */
units.onEvent = (ev) => { if (ev === 'samFire') audio.missile(0.4); };
units.onEnemyMissileNear = (sam) => {
  // موشکِ طرف مقابلِ سام (دفاع از جزیره خودی یا رهگیری حمله دشمن)
  let best = null, bd = sam.range;
  for (const m of combat.missiles) {
    if (m.side === sam.side) continue;
    const d = Math.hypot(m.mesh.position.x - sam.x, m.mesh.position.z - sam.z);
    if (d < bd) { bd = d; best = m; }
  }
  return best;
};
units.onInterceptorHit = (it, hit) => {
  if (!hit) return;
  const tgt = it.target;
  if (tgt && typeof tgt.damage === 'function' && tgt.pos) {
    // جنگنده
    if (tgt.damage(75)) {
      combat.explosion(tgt.pos.x, tgt.pos.y, tgt.pos.z, { radius: 130, dmg: 0, side: tgt.side });
      ui.pushLog(tgt.side === 'enemy' ? '💥 جنگنده دشمن سرنگون شد' : '💔 جنگنده ما سرنگون شد', tgt.side === 'enemy' ? 'good' : 'enemy');
      if (tgt.side === 'enemy') addScore(150);
      else ui.damageFlash();
    } else if (tgt.side === 'player') ui.damageFlash();
  } else if (tgt && tgt.mesh && tgt.weapon) {
    // موشک (proxy از onEnemyMissileNear)
    const idx = combat.missiles.indexOf(tgt);
    if (idx >= 0) {
      const mSide = tgt.side;
      combat.explosion(tgt.mesh.position.x, tgt.mesh.position.y, tgt.mesh.position.z, { radius: 110, dmg: 0, side: mSide });
      combat.missiles.splice(idx, 1);
      scene.remove(tgt.mesh);
      if (mSide === 'enemy') {
        ui.pushLog('🛡 موشک دشمن رهگیری شد!', 'good');
        addScore(120);
      } else {
        ui.pushLog('💔 موشک ما رهگیری شد!', 'enemy');
        ui.damageFlash();
      }
    }
  }
};
units.onFighterDown = (f) => {
  combat.explosion(f.pos.x, f.pos.y, f.pos.z, { radius: 150, dmg: 30, side: f.side });
  if (f.side === 'enemy') { addScore(150); ui.pushLog('💥 جنگنده دشمن منهدم شد', 'good'); }
  else { ui.pushLog('💔 جنگنده ما منهدم شد', 'enemy'); ui.damageFlash(); }
};

/* ---------- انفجارها ---------- */
combat.onExplosion = (x, z, R, side, destroyed) => {
  const dCam = Math.hypot(x - camera.position.x, z - camera.position.z);
  if (dCam < R * 9) cam.shake = Math.max(cam.shake, Math.min(40, R * 0.16 * (1 - dCam / (R * 9) + 0.3)));
  if (destroyed && destroyed.length) {
    addScore(destroyed.length * 40);
    addMoney(destroyed.length * 60);
    ui.showCombo(`+${destroyed.length * 40} 🏅 ${destroyed.map(b => b.name).slice(0, 2).join('، ')}`);
    for (const b of destroyed.slice(0, 3)) ui.pushLog(`🔥 تخریب: ${b.name}`, side === 'player' ? 'good' : 'hit');
  }
  if (side === 'enemy' && destroyed && destroyed.length) ui.damageFlash();
};
combat.onStrikeImpact = (m, destroyed) => {
  if (m.side === 'player') addScore(30 + (destroyed ? destroyed.length * 10 : 0));
};

/* ---------- AI ---------- */
const ai = createAI({
  world, cities, units, combat, audio,
  difficulty: 'normal',
  log: (msg, cls) => ui.pushLog(msg, cls),
  endGame: (win) => {
    started = false;
    audio.explosion(1);
    ui.endGame(win, {
      score, shots: combat.stats.shots, hits: combat.stats.hits,
      kills: combat.stats.kills + (win ? 1 : 0),
      enemyLeft: cities.enemy.aliveKeyCount, homeLeft: cities.home.aliveKeyCount,
    });
  },
});

/* ---------- پس‌پردازش ---------- */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.32, 0.7, 0.86);
composer.addPass(bloom);
composer.addPass(new OutputPass());

/* ---------- حلقه بازی ---------- */
const clock = new THREE.Clock();
function loop() {
  requestAnimationFrame(loop);
  let dt = Math.min(0.05, clock.getDelta());
  const t = clock.elapsedTime;

  world.update(dt);
  units.update(dt, t);
  combat.update(dt, t);
  updatePuffs(dt);
  cities.update(dt, t, world.state.dayFactor ?? 1);

  if (started) {
    elapsed += dt;
    ai.update(dt);
    addMoney(dt * 12);   // درآمد جاری
  }

  // دنبال‌کردن موشک
  if (cam.follow) {
    let m = null;
    for (const mm of combat.missiles) if (mm.side === 'player') m = mm;
    if (m) {
      const p = m.mesh.position;
      cam.target.x += (p.x - cam.target.x) * Math.min(1, dt * 3.2);
      cam.target.z += (p.z - cam.target.z) * Math.min(1, dt * 3.2);
      cam.dist += (3200 - cam.dist) * Math.min(1, dt * 1.6);
      cam.pitch += (0.75 - cam.pitch) * Math.min(1, dt * 1.6);
    }
  }
  // پالس نشانگر هدف
  if (targetMarker && targetMarker.visible) {
    const s = 1 + Math.sin(t * 5) * 0.08;
    targetMarker.scale.set(s, s, s);
    targetMarker.rotation.y = t * 0.7;
  }
  applyCamera();
  ui.update(dt);
  composer.render();
}
loop();

/* ---------- شروع ---------- */
document.getElementById('startBtn').addEventListener('click', () => {
  document.getElementById('startOverlay').classList.add('hidden');
  audio.resume();
  started = true;
  // جلوگیری از خاموش شدن صفحه در طول بازی
  try { if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {}); } catch { /* پشتیبانی نشده */ }
  ui.pushLog('🛰 ماهواره‌ها آنلاین — جزیره‌ها در دید شماست', 'good');
  ui.pushLog('روی نقشه بزنید تا هدف مشخص شود', '');
  // نمایش اولیه: جزیره خودی
  const h = ISLANDS[0];
  panTo(h.cx + 500, h.cz);
  cam.dist = 9000;
});
document.getElementById('restartBtn').addEventListener('click', () => location.reload());

/* ---------- ریسایز ---------- */
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
});

// جلوگیری از اسکرول/زوم مرورگر
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('dblclick', e => e.preventDefault());

// اتصال کیبورد (پیش‌فرض)
window.addEventListener('keydown', (e) => {
  if (e.key === 'f' || e.key === 'F') { const t = ui.target; if (t) fireAt(t, document.getElementById('weaponSel').value, document.getElementById('tacticSel').value); }
  if (e.key === 'ArrowLeft') rotateBy(0.1);
  if (e.key === 'ArrowRight') rotateBy(-0.1);
  if (e.key === '+' || e.key === '=') zoomBy(0.88);
  if (e.key === '-') zoomBy(1.14);
});
