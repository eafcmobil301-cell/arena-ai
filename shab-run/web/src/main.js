// SHAB-RUN — main bootstrap, game states, loop
import * as THREE from 'three';
import { CARS, PAINTS, AI_COLORS, TRACK, RACE, KEYS, fmtTime } from './config.js';
import { createTextures } from './textures.js';
import { buildTrack } from './track.js';
import { buildCar } from './car.js';
import { Vehicle, stepWorld, AIController } from './physics.js';
import { FX } from './fx.js';
import { GameAudio } from './audio.js';
import { UI } from './ui.js';

const STEP = 1 / 120;
const $ = id => document.getElementById(id);

// ---------- persistent settings ----------
function loadJSON(key, def) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch (e) { return def; }
}
function saveJSON(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }

let settings = loadJSON('shab_run_set', { quality: 'high', sound: true, rain: true });
let sel = loadJSON('shab_run_car', { idx: 0, paint: 0 });
sel.idx = Math.min(sel.idx, CARS.length - 1);
sel.paint = Math.min(sel.paint, PAINTS.length - 1);

// ---------- three.js bootstrap ----------
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setClearColor(0x05070e, 1);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x0a1024, 0.0030);
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 1200);

// lights
scene.add(new THREE.HemisphereLight(0x8fa8ff, 0x1a1408, 0.55));
const moon = new THREE.DirectionalLight(0xbfd0ff, 0.9);
moon.position.set(70, 130, -50);
scene.add(moon);
const warm = new THREE.DirectionalLight(0xffca7a, 0.32);
warm.position.set(-60, 40, 70);
scene.add(warm);

// textures + environment
const T = createTextures();
T.logo = new THREE.TextureLoader().load('assets/logo.png', t => { t.colorSpace = THREE.SRGBColorSpace; });
T.logo.colorSpace = THREE.SRGBColorSpace;
const pmrem = new THREE.PMREMGenerator(renderer);
const envRT = pmrem.fromEquirectangular(T.env());
scene.environment = envRT.texture;
if ('environmentIntensity' in scene) scene.environmentIntensity = 0.75;
pmrem.dispose();

// sky dome
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(800, 32, 16),
  new THREE.MeshBasicMaterial({ map: T.sky(), side: THREE.BackSide, fog: false, depthWrite: false })
);
scene.add(sky);

// track
const track = buildTrack(T);
scene.add(track.group);

// fx + audio + ui
const glowTex = T.glowRGBA(255, 255, 255);
const fx = new FX(renderer, scene, camera, glowTex);
const audio = new GameAudio();

const input = { throttle: 0, brake: 0, steer: 0, hand: false, _t: { gas: 0, brake: 0, left: 0, right: 0, hand: 0 } };
const keys = new Set();

const handlers = {
  ui: () => audio.init(),
  race: mode => startRace(mode),
  time: () => startRace('time'),
  garage: () => enterGarage(),
  quality: q => { settings.quality = q; saveJSON('shab_run_set', settings); applyQuality(); },
  sound: on => { settings.sound = on; saveJSON('shab_run_set', settings); audio.setMuted(!on); if (on) maybeMusic(); else audio.stopMusic(); },
  weather: on => { settings.rain = on; saveJSON('shab_run_set', settings); fx.setRain(on); },
  gPrev: () => cycleCar(-1),
  gNext: () => cycleCar(1),
  gSelect: () => startRace('race'),
  gBack: () => setState('menu'),
  paint: i => { sel.paint = i; saveJSON('shab_run_car', sel); rebuildPreview(); ui.fillGarage(CARS[sel.idx], sel.paint, PAINTS); },
  resume: () => resumeRace(),
  restart: () => startRace(lastMode),
  toMenu: () => toMenu(),
  again: () => startRace(lastMode),
  pauseToggle: () => pauseToggle(),
  cam: () => { camMode = (camMode + 1) % 3; ui.toast(['دوربین: تعقیبی', 'دوربین: کاپوت', 'دوربین: دور'][camMode], 900); },
  mute: () => { settings.sound = !settings.sound; saveJSON('shab_run_set', settings); audio.setMuted(!settings.sound); $('b-mute').textContent = settings.sound ? '🔊' : '🔇'; if (settings.sound) maybeMusic(); else audio.stopMusic(); }
};
const ui = new UI(handlers, input);

// ---------- state ----------
let state = 'loading';       // loading|menu|garage|countdown|race|finished|paused|results
let prevState = 'race';
let lastMode = 'race';
let mode = 'race';
let time = 0;
let raceTime = 0;
let countdownT = 0;
let lastCountShown = null;
let finishT = 0;
let fixedAcc = 0;
let orbitA = 0;
let garageA = 0;
let camMode = 0;
let shakeT = 0;
let shakePow = 0;
let smokeAcc = 0;
let driftScore = 0;
let driftIdle = 0;
let playerBestLap = null;
let raceBest = null;
let menuCar = null;

const vehicles = [];
const ais = [];
const carMeshes = [];

// ---------- car management ----------
function disposeObj(root) {
  root.traverse(o => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      ms.forEach(m => { if (m.map && m.map.dispose && m.isCanvasTexture) m.map.dispose(); m.dispose(); });
    }
  });
}
function clearCars() {
  for (const m of carMeshes) { scene.remove(m); disposeObj(m); }
  carMeshes.length = 0;
  vehicles.length = 0;
  ais.length = 0;
}

function makeCarMesh(cfg, color) {
  const mesh = buildCar(cfg, color);
  scene.add(mesh);
  carMeshes.push(mesh);
  return mesh;
}

function rebuildPreview() {
  clearCars();
  const cfg = CARS[sel.idx];
  const mesh = makeCarMesh(cfg, PAINTS[sel.paint].c);
  const v = new Vehicle(cfg, track);
  v.isPlayer = true;
  v.placeAtStart(14, 0);
  vehicles.push(v);
  menuCar = { mesh, v };
  syncMeshes();
}

// ---------- states ----------
function setState(s) {
  state = s;
  ui.show(s === 'countdown' || s === 'race' || s === 'finished' ? 'race' : s);
  maybeMusic();
  if (s === 'menu' || s === 'garage') ui.invalidateMinimap();
}

function maybeMusic() {
  if (!settings.sound) return;
  if (state === 'menu' || state === 'garage') audio.startMusic();
  else audio.stopMusic();
}

function enterGarage() {
  if (!menuCar || vehicles[0]?.cfg !== CARS[sel.idx]) rebuildPreview();
  ui.fillGarage(CARS[sel.idx], sel.paint, PAINTS);
  setState('garage');
}

function cycleCar(d) {
  sel.idx = (sel.idx + d + CARS.length) % CARS.length;
  saveJSON('shab_run_car', sel);
  rebuildPreview();
  ui.fillGarage(CARS[sel.idx], sel.paint, PAINTS);
}

function startRace(m) {
  audio.init();
  mode = lastMode = m;
  clearCars();
  menuCar = null;

  const playerCfg = CARS[sel.idx];
  const playerColor = PAINTS[sel.paint].c;
  const pv = new Vehicle(playerCfg, track);
  pv.isPlayer = true;
  vehicles.push(pv);
  makeCarMesh(playerCfg, playerColor);

  if (m === 'race') {
    const others = CARS.map((c, i) => i).filter(i => i !== sel.idx);
    for (let i = 0; i < RACE.aiCount; i++) {
      const ci = others[(i * 2 + Math.floor(Math.random() * others.length)) % others.length];
      const cfg = CARS[ci];
      const v = new Vehicle(cfg, track);
      vehicles.push(v);
      makeCarMesh(cfg, AI_COLORS[i]);
      ais.push(new AIController(v, track, { skill: 0.88 + i * 0.06, lane: (i % 2 ? 1 : -1) * 2.1 }));
    }
  }

  // grid: rows behind start line
  const slots = [[6, -2.1], [6, 2.1], [11, -2.1], [11, 2.1]];
  vehicles.forEach((v, i) => v.placeAtStart(slots[i][0], slots[i][1]));

  raceTime = 0;
  fixedAcc = 0;
  countdownT = RACE.countdown;
  lastCountShown = null;
  finishT = 0;
  driftScore = 0;
  playerBestLap = loadJSON('shab_run_bestlap', null);
  raceBest = null;
  pv.lastLapT = 0;
  camMode = 0;
  shakeT = 0;
  ui.invalidateMinimap();
  setState('countdown');
  ui.toast(m === 'time' ? 'زمان‌سنج — ۳ دور' : 'مسابقه ۳ دوره‌ای', 1400);
}

function toMenu() {
  clearCars();
  menuCar = null;
  rebuildPreview();
  setState('menu');
}

function pauseToggle() {
  if (state === 'race' || state === 'countdown') {
    prevState = state;
    state = 'paused';
    ui.show('pause');
    audio.stopMusic();
  } else if (state === 'paused') resumeRace();
}
function resumeRace() {
  state = prevState === 'countdown' ? 'countdown' : 'race';
  ui.show('race');
}
function restartSame() { startRace(lastMode); }

// window-level pause hook for Android back button
window.__shabPause = () => {
  if (state === 'race' || state === 'countdown') pauseToggle();
  else if (state === 'garage') setState('menu');
  else if (state === 'results') toMenu();
  else if (state === 'paused') resumeRace();
};

// ---------- input ----------
window.addEventListener('keydown', e => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.code === 'KeyC' && (state === 'race')) handlers.cam();
  if ((e.code === 'Escape' || e.code === 'KeyP')) { if (['race', 'countdown', 'paused'].includes(state)) pauseToggle(); }
  if (e.code === 'KeyR' && state === 'race') {
    const v = vehicles[0];
    const idx = track.nearestIndex(v.pos, v.hint);
    const s = track.samples[idx];
    v.pos.set(s.pos.x, 0, s.pos.z);
    v.heading = s.heading;
    v.vel.set(0, 0, 0);
    v.hint = idx;
  }
  if (e.code === 'Enter' && state === 'menu') startRace('race');
});
window.addEventListener('keyup', e => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

function readPlayerInput() {
  const down = code => keys.has(code);
  const any = arr => arr.some(down);
  const t = input._t;
  input.throttle = (any(KEYS.gas) || t.gas) ? 1 : 0;
  input.brake = (any(KEYS.brake) || t.brake) ? 1 : 0;
  const steerK = (any(KEYS.right) ? 1 : 0) - (any(KEYS.left) ? 1 : 0);
  const steerT = (t.right ? 1 : 0) - (t.left ? 1 : 0);
  input.steer = Math.max(-1, Math.min(1, steerK + steerT));
  input.hand = any(KEYS.hand) || !!t.hand;
}

// ---------- events ----------
function drainEvents() {
  const player = vehicles[0];
  for (const v of vehicles) {
    for (const e of v.events) {
      if ((e.type === 'wall' || e.type === 'crash')) {
        if (v.isPlayer) audio.hit(e.power);
        if (v.isPlayer) {
          shakeT = Math.max(shakeT, 0.25 + e.power * 0.45);
          shakePow = 0.25 + e.power * 0.75;
          for (let i = 0; i < 3; i++) fx.spawn('spark', e.x ?? v.pos.x, 0.5, e.z ?? v.pos.z, -Math.sin(v.heading), -Math.cos(v.heading));
        }
      } else if (e.type === 'lap' && v.isPlayer) {
        const lapNo = e.lap;
        if (lapNo > TRACK.laps) { onPlayerFinish(); }
        else {
          const lapT = raceTime - v.lastLapT;
          v.lastLapT = raceTime;
          if (raceBest == null || lapT < raceBest) raceBest = lapT;
          let msg = `دور ${lapNo} از ${TRACK.laps} — ${fmtTime(lapT)}`;
          if (playerBestLap == null || lapT < playerBestLap) {
            playerBestLap = lapT;
            saveJSON('shab_run_bestlap', playerBestLap);
            msg = '🔥 رکورد جدید دور! ' + fmtTime(lapT);
            audio.bestLap();
          } else audio.lap();
          ui.toast(msg, 2000);
        }
      } else if (e.type === 'respawn' && v.isPlayer) {
        ui.toast('بازگشت به پیست', 1000);
      }
    }
  }
}

function onPlayerFinish() {
  if (state === 'finished') return;
  state = 'finished';
  finishT = 1.4;
  audio.finish();
  vehicles[0].finished = true;
  vehicles[0].finishedAt = raceTime;
}

function showResults() {
  const player = vehicles[0];
  const ranked = rankVehicles();
  const pos = ranked.indexOf(player) + 1;
  const isTime = mode === 'time';
  const recKey = isTime ? 'shab_run_rec_time' : 'shab_run_rec_race';
  const prevRec = loadJSON(recKey, null);
  const isRecord = prevRec == null || raceTime < prevRec;
  if (isRecord) saveJSON(recKey, raceTime);
  const titles = ['قهرمان شب‌ران! 🏆', 'آفرین! نفر دوم', 'خوب بود! نفر سوم', 'تمام شد'];
  ui.results({
    title: isTime ? 'پایان زمان‌سنج' : titles[pos - 1] || 'پایان مسابقه',
    posText: isTime ? fmtTime(raceTime) : ['نفر اول', 'نفر دوم', 'نفر سوم', 'نفر چهارم'][pos - 1],
    time: fmtTime(raceTime),
    best: fmtTime(raceBest),
    record: isRecord ? 'رکورد جدید! ✨' : fmtTime(prevRec),
    isRecord
  });
  setState('results');
}

function rankVehicles() {
  return [...vehicles].sort((a, b) => {
    if (a.finished && b.finished) return a.finishedAt - b.finishedAt;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
}

// ---------- camera ----------
const camLook = new THREE.Vector3(0, 1, 0);
function updateCamera(dt) {
  if (state === 'menu' || state === 'garage') {
    const v = vehicles[0];
    if (!v) return;
    const r = state === 'garage' ? 6.4 : 7.4;
    const h = state === 'garage' ? 2.3 : 3.3;
    orbitA += dt * (state === 'garage' ? 0.5 : 0.22);
    const cx = v.pos.x + Math.sin(orbitA) * r;
    const cz = v.pos.z + Math.cos(orbitA) * r;
    camera.position.set(cx, h, cz);
    camera.lookAt(v.pos.x, state === 'garage' ? 1.0 : 1.3, v.pos.z);
    camera.fov += (58 - camera.fov) * Math.min(1, dt * 4);
    camera.updateProjectionMatrix();
    return;
  }
  const v = vehicles[0];
  if (!v) return;
  const fxw = Math.sin(v.heading), fzw = Math.cos(v.heading);
  const spd = v.speedKmh;
  let tx, ty, tz, lx, ly, lz, fovT;
  if (camMode === 1) { // hood
    tx = v.pos.x + fxw * 0.4; ty = 1.15; tz = v.pos.z + fzw * 0.4;
    lx = v.pos.x + fxw * 30; ly = 1.0; lz = v.pos.z + fzw * 30;
    fovT = 66 + Math.min(18, spd * 0.06);
  } else if (camMode === 2) { // far chase
    tx = v.pos.x - fxw * 11.5; ty = 4.6; tz = v.pos.z - fzw * 11.5;
    lx = v.pos.x + fxw * 7; ly = 1.4; lz = v.pos.z + fzw * 7;
    fovT = 60 + Math.min(14, spd * 0.05);
  } else { // chase
    tx = v.pos.x - fxw * 7.4; ty = 2.9; tz = v.pos.z - fzw * 7.4;
    lx = v.pos.x + fxw * 6.5; ly = 1.35; lz = v.pos.z + fzw * 6.5;
    fovT = 62 + Math.min(20, Math.max(0, spd - 70) * 0.075);
  }
  const k = camMode === 1 ? 1 - Math.exp(-dt * 16) : 1 - Math.exp(-dt * 5.5);
  camera.position.x += (tx - camera.position.x) * k;
  camera.position.y += (ty - camera.position.y) * k;
  camera.position.z += (tz - camera.position.z) * k;
  camLook.x += (lx - camLook.x) * (1 - Math.exp(-dt * 8));
  camLook.y += (ly - camLook.y) * (1 - Math.exp(-dt * 8));
  camLook.z += (lz - camLook.z) * (1 - Math.exp(-dt * 8));
  if (shakeT > 0) {
    shakeT -= dt;
    const a = shakePow * Math.min(1, shakeT * 3);
    camera.position.x += (Math.random() - 0.5) * a;
    camera.position.y += (Math.random() - 0.5) * a * 0.7;
  }
  camera.lookAt(camLook);
  camera.fov += (fovT - camera.fov) * Math.min(1, dt * 5);
  camera.updateProjectionMatrix();
}

// ---------- visuals ----------
function syncMeshes() {
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i], mesh = carMeshes[i];
    if (!mesh) continue;
    mesh.position.set(v.pos.x, 0, v.pos.z);
    mesh.rotation.y = v.heading;
    const ud = mesh.userData;
    ud.chassis.rotation.z = v.visRoll;
    ud.chassis.rotation.x = v.visPitch;
    for (const w of ud.wheels) {
      if (w.front) w.steerG.rotation.y = v.steerVis;
      w.spinG.rotation.x = v.wheelSpin;
    }
    const braking = v.input.brake > 0.1;
    ud.tailMat.color.setHex(braking ? 0xff2b38 : 0x7a1218);
  }
}

function spawnRaceFx(dt) {
  smokeAcc += dt;
  const rate = 0.045;
  if (smokeAcc < rate) return;
  smokeAcc = 0;
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    const spd = v.speedKmh;
    const sliding = Math.abs(v.drift) > 0.30 && spd > 45;
    const dusty = v.offroad && spd > 35;
    if (!sliding && !dusty) continue;
    const fxw = Math.sin(v.heading), fzw = Math.cos(v.heading);
    const rx = Math.cos(v.heading), rz = -Math.sin(v.heading);
    const back = -v.cfg.model.L * 0.30;
    const trX = v.cfg.model.W / 2 - 0.1;
    for (const sx of [-1, 1]) {
      const px = v.pos.x + fxw * back + rx * trX * sx;
      const pz = v.pos.z + fzw * back + rz * trX * sx;
      if (i === 0 || Math.random() < 0.5) fx.spawn(sliding ? 'smoke' : 'dust', px, 0.25, pz, -fxw * 0.5, -fzw * 0.5);
    }
  }
}

function updateHUD() {
  const player = vehicles[0];
  if (!player) return;
  const ranked = rankVehicles();
  const pos = ranked.indexOf(player) + 1;
  const lapShown = Math.min(player.lap, TRACK.laps);
  ui.setHUD({
    lap: `${lapShown}/${TRACK.laps}`,
    pos: `${pos}/${vehicles.length}`,
    time: fmtTime(raceTime),
    best: fmtTime(playerBestLap),
    speed: Math.round(player.speedKmh),
    gear: player.speedKmh < 3 ? 'N' : String(Math.min(6, 1 + Math.floor((player.speedKmh / CARS[sel.idx].top) * 6))),
    drift: driftScore
  });
}

// ---------- resize ----------
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  const pr = settings.quality === 'high' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  fx.resize(w, h, pr);
}
function applyQuality() {
  fx.setQuality(settings.quality);
  resize();
}
window.addEventListener('resize', resize);
document.addEventListener('visibilitychange', () => {
  if (document.hidden && (state === 'race' || state === 'countdown')) pauseToggle();
});

// ---------- main loop ----------
const clock = new THREE.Clock();

function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(clock.getDelta(), 0.1);
  time += dt;
  track.update(dt, time);

  if (state === 'countdown' || state === 'race' || state === 'finished') {
    // countdown
    if (state === 'countdown') {
      countdownT -= dt;
      const n = Math.ceil(Math.max(0, countdownT - 0.4));
      const show = countdownT <= 0.4 ? 'GO!' : String(n);
      if (show !== lastCountShown) {
        lastCountShown = show;
        ui.countdown(show);
        audio.countdown(show === 'GO!');
      }
      if (countdownT <= -0.5) { ui.countdown(null); state = 'race'; }
    }

    // inputs
    const player = vehicles[0];
    if (state === 'race') {
      raceTime += dt;
      readPlayerInput();
      player.input.throttle = input.throttle;
      player.input.brake = input.brake;
      player.input.steer = input.steer;
      player.input.hand = input.hand;
      for (const ai of ais) ai.update(dt, vehicles);
    } else if (state === 'countdown') {
      readPlayerInput(); // allow revving sound
      player.input.throttle = 0; player.input.brake = 0;
      player.input.steer = 0; player.input.hand = false;
      for (const ai of ais) { ai.v.input.throttle = 0; ai.v.input.brake = 0; ai.v.input.steer = 0; ai.v.input.hand = false; }
    } else { // finished
      player.input.throttle = 0; player.input.brake = 0.55;
      player.input.steer = 0; player.input.hand = false;
      for (const ai of ais) ai.update(dt, vehicles);
    }

    // fixed-step physics
    fixedAcc += dt;
    let n = 0;
    while (fixedAcc >= STEP && n < 8) {
      stepWorld(STEP, vehicles);
      drainEvents();
      fixedAcc -= STEP; n++;
    }
    if (n === 8) fixedAcc = 0;

    // drift scoring
    if (state === 'race') {
      const d = Math.abs(player.drift);
      if (d > 0.32 && player.speedKmh > 45) {
        driftScore += d * player.speedKmh * dt * 0.35;
        driftIdle = 0;
      } else {
        driftIdle += dt;
        if (driftIdle > 1.1) driftScore = 0;
      }
    }

    if (state === 'finished') {
      finishT -= dt;
      if (finishT <= 0) showResults();
    }

    syncMeshes();
    spawnRaceFx(dt);
    updateHUD();
    ui.drawMinimap(track, vehicles, 0);

    const rpm = (() => {
      const top = CARS[sel.idx].top;
      const vf = Math.min(1, player.speedKmh / top);
      if (player.speedKmh < 2) return 0.12 + input.throttle * 0.35;
      return 0.2 + ((vf * 6) % 1) * 0.78;
    })();
    audio.update(dt, {
      speedKmh: player.speedKmh,
      throttle: state === 'race' ? input.throttle : 0.4,
      rpm,
      screech: Math.abs(player.drift) > 0.33 && player.speedKmh > 42 && state === 'race',
      rain: settings.rain
    });
    fx.drawSpeedLines(player.speedKmh);
  } else if (state === 'paused') {
    audio.update(dt, { speedKmh: 0, throttle: 0, rpm: 0, screech: false, rain: settings.rain });
    fx.drawSpeedLines(0);
  } else {
    // menu / garage / results / loading
    if (state === 'garage') { garageA += dt; if (carMeshes[0]) carMeshes[0].rotation.y += dt * 0.55; }
    audio.update(dt, { speedKmh: 0, throttle: 0, rpm: 0.1, screech: false, rain: false });
    fx.drawSpeedLines(0);
  }

  fx.update(dt, time);
  updateCamera(dt);
  fx.render(dt);
}

// ---------- boot ----------
function boot() {
  $('load-fill').style.width = '60%';
  applyQuality();
  fx.setRain(settings.rain);
  audio.setMuted(!settings.sound);
  ui.applySettings(settings);
  $('b-mute').textContent = settings.sound ? '🔊' : '🔇';
  rebuildPreview();
  ui.fillGarage(CARS[sel.idx], sel.paint, PAINTS);
  resize();
  $('load-fill').style.width = '100%';
  setTimeout(() => { setState('menu'); }, 450);
  loop();
}

try {
  boot();
} catch (err) {
  console.error(err);
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;inset:0;z-index:99;background:#05070e;color:#eae3d2;display:flex;align-items:center;justify-content:center;text-align:center;padding:30px;font-family:Tahoma;font-size:16px;line-height:2';
  el.innerHTML = 'خطا در رندر گرافیک — دستگاه شما ممکن است از WebGL2 پشتیبانی نکند.<br>' + (err && err.message ? err.message : '');
  document.body.appendChild(el);
}
