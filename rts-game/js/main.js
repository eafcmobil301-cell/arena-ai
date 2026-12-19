// ===== Main: boot, input, camera, game loop =====
import * as THREE from 'three';
import { MAP, NATIONS, BUILDINGS, UNITS, BALANCE, HOTKEYS } from './config.js';
import { G, resetState } from './state.js';
import { World } from './world.js';
import { Nation, EntityManager, NeutralCity } from './entities.js';
import { Combat } from './combat.js';
import { AIManager } from './ai.js';
import { UI } from './ui.js';
import { GameAudio } from './audio.js';

const container = document.getElementById('game-container');
let raycaster, terrainMesh, selBox, fogTimer = 0, ecoTimer = 0, checkTimer = 0;

function initThree() {
  G.renderer = new THREE.WebGLRenderer({ antialias: true });
  G.renderer.setSize(innerWidth, innerHeight);
  G.renderer.setPixelRatio(Math.min(devicePixelRatio, matchMedia("(pointer: coarse)").matches ? 1 : 2));
  G.renderer.shadowMap.enabled = true;
  G.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(G.renderer.domElement);

  G.scene = new THREE.Scene();
  G.scene.background = new THREE.Color(0x87b5d6);
  G.scene.fog = new THREE.Fog(0x87b5d6, 700, 1600);

  G.camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.5, 3000);
  G.camTarget = new THREE.Vector3(0, 0, 0);
  G.camHeight = 200;
  G.mouse.x = innerWidth / 2; G.mouse.y = innerHeight / 2;

  const hemi = new THREE.HemisphereLight(0xcfe8ff, 0x4a5d3a, 0.9);
  G.scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2d8, 2.2);
  sun.position.set(400, 600, 250);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -500; sun.shadow.camera.right = 500;
  sun.shadow.camera.top = 500; sun.shadow.camera.bottom = -500;
  sun.shadow.camera.far = 2000;
  sun.shadow.bias = -0.0005;
  G.scene.add(sun);
  G.sun = sun;

  G.clock = new THREE.Clock();
  raycaster = new THREE.Raycaster();
  selBox = document.createElement('div');
  selBox.id = 'sel-box';
  selBox.classList.add('hidden');
  document.body.appendChild(selBox);

  addEventListener('resize', () => {
    G.camera.aspect = innerWidth / innerHeight;
    G.camera.updateProjectionMatrix();
    G.renderer.setSize(innerWidth, innerHeight);
  });
}

function setupGame(playerId) {
  resetState();
  G.playerId = playerId;
  G.world = new World(G.scene);
  terrainMesh = G.scene.getObjectByName('terrain');
  G.entities = new EntityManager(G.scene);
  G.combat = new Combat(G.scene);
  G.ai = new AIManager();

  // nations
  G.nations = NATIONS.map((def, i) => new Nation(def, i));
  G.player = G.nations[playerId];

  // spawn bases
  for (const n of G.nations) {
    const s = G.world.nationStart(n.id);
    const hq = G.entities.spawnBuilding(n.id, 'hq', s.x, s.z);
    hq.constructing = false; hq.buildProgress = 1; hq.mesh.scale.setScalar(1);
    n.hq = hq;
    const b1 = G.entities.spawnBuilding(n.id, 'barracks', s.x + 16, s.z + 6);
    const b2 = G.entities.spawnBuilding(n.id, 'factory', s.x - 16, s.z + 8);
    b1.constructing = b2.constructing = false;
    b1.buildProgress = b2.buildProgress = 1;
    b1.mesh.scale.setScalar(1); b2.mesh.scale.setScalar(1);
    for (let i = 0; i < 5; i++) {
      const u = G.entities.spawnUnit(n.id, 'soldier', s.x + (Math.random() - 0.5) * 24, s.z + 14 + (Math.random() - 0.5) * 10);
      u.giveOrder('idle');
    }
    for (let i = 0; i < 2; i++) {
      const u = G.entities.spawnUnit(n.id, 'tank', s.x + (Math.random() - 0.5) * 20, s.z + 20 + (Math.random() - 0.5) * 8);
      u.giveOrder('idle');
    }
    n.recalcPower();
  }
  // neutral cities
  for (const c of G.world.neutralCities()) {
    G.entities.add(new NeutralCity(c.x, c.z, c.name));
  }
  G.ai.init();
  G.ui.prerenderMinimap();
  // camera to player base
  const s = G.world.nationStart(playerId);
  G.camTarget.set(s.x, 0, s.z);
  G.started = true;
  G.ui.log(`🎖️ شما ${G.player.nameFa} هستید. ۱۱ کشور رقیب با هوش مصنوعی فعال شدند!`);
  G.ui.log('💡 راهنما: دکمه «؟» در بالا');
  G.ui.alert('به دنیای جنگ خوش آمدید، فرمانده!');
}

G.startGame = (playerId) => {
  setupGame(playerId);
  bindInput();
};

// ---------- input ----------
function groundPoint(cx, cy) {
  const ndc = new THREE.Vector2((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, G.camera);
  const hits = raycaster.intersectObject(terrainMesh);
  return hits.length ? hits[0].point : null;
}

function pickEntity(cx, cy) {
  const ndc = new THREE.Vector2((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, G.camera);
  const meshes = [];
  for (const e of G.entities.all) if (!e.dead && e.mesh) meshes.push(e.mesh);
  const hits = raycaster.intersectObjects(meshes, true);
  if (!hits.length) return null;
  let obj = hits[0].object;
  while (obj && !obj.userData.entityId) obj = obj.parent;
  if (!obj) return null;
  return G.entities.all.find(e => e.id === obj.userData.entityId) || null;
}

function bindInput() {
  const el = G.renderer.domElement;
  bindTouch(el);
  el.addEventListener('contextmenu', e => e.preventDefault());
  el.addEventListener('mousedown', e => {
    G.audio?.init();
    G.mouse.x = e.clientX; G.mouse.y = e.clientY;
    if (e.button === 0) {
      if (G.buildMode) { tryPlaceBuilding(e.clientX, e.clientY); return; }
      if (G.missileMode) { tryMissile(e.clientX, e.clientY); return; }
      G.mouse.down = true; G.mouse.sx = e.clientX; G.mouse.sy = e.clientY;
    } else if (e.button === 2) {
      G.mouse.rdown = true;
      if (G.buildMode) { G.buildMode = null; G.ui.refreshBuildBar(); return; }
      if (G.missileMode) { G.missileMode = false; return; }
      issueContextCommand(e.clientX, e.clientY);
    }
  });
  el.addEventListener('mousemove', e => {
    G.mouse.x = e.clientX; G.mouse.y = e.clientY;
    if (G.mouse.down && !G.buildMode && !G.missileMode) {
      const dx = e.clientX - G.mouse.sx, dy = e.clientY - G.mouse.sy;
      if (Math.abs(dx) + Math.abs(dy) > 6) {
        selBox.classList.remove('hidden');
        selBox.style.left = Math.min(e.clientX, G.mouse.sx) + 'px';
        selBox.style.top = Math.min(e.clientY, G.mouse.sy) + 'px';
        selBox.style.width = Math.abs(dx) + 'px';
        selBox.style.height = Math.abs(dy) + 'px';
      }
    }
  });
  el.addEventListener('mouseup', e => {
    if (e.button === 0) {
      if (G.mouse.down && !G.buildMode && !G.missileMode) {
        const dx = Math.abs(e.clientX - G.mouse.sx), dy = Math.abs(e.clientY - G.mouse.sy);
        if (dx + dy > 6) boxSelect(G.mouse.sx, G.mouse.sy, e.clientX, e.clientY);
        else clickSelect(e.clientX, e.clientY);
      }
      G.mouse.down = false;
      selBox.classList.add('hidden');
    }
    if (e.button === 2) G.mouse.rdown = false;
  });
  el.addEventListener('dblclick', e => {
    const ent = pickEntity(e.clientX, e.clientY);
    if (ent && ent.team === G.playerId && ent.kind !== 'building') {
      const rect = el.getBoundingClientRect();
      G.selected = G.entities.units.filter(u => u.team === G.playerId && u.type === ent.type && !u.dead && onScreen(u));
      syncSelection();
    }
  });
  el.addEventListener('wheel', e => {
    e.preventDefault();
    G.camHeight = THREE.MathUtils.clamp(G.camHeight + e.deltaY * 0.25, 55, 380);
  }, { passive: false });

  addEventListener('keydown', e => {
    G.keys[e.key.toLowerCase()] = true;
    if (!G.started) return;
    const k = e.key.toLowerCase();
    if (e.ctrlKey && k >= '1' && k <= '9') {
      const i = +k - 1;
      G.controlGroups[i] = G.selected.slice();
      G.ui.log(`گروه کنترل ${k} ذخیره شد`);
      e.preventDefault();
      return;
    }
    if (k >= '1' && k <= '9' && !e.ctrlKey) {
      const grp = G.controlGroups[+k - 1];
      if (grp) { G.selected = grp.filter(x => !x.dead); syncSelection(); }
      return;
    }
    if (k === ' ') { G.paused = !G.paused; e.preventDefault(); }
    if (k === 'escape') { G.buildMode = null; G.missileMode = false; G.selected = []; syncSelection(); }
    if (k === 'x' && G.selected.length) { for (const u of G.selected) if (u.giveOrder) u.giveOrder('idle'); }
    if (k === 'f' && G.selected.length) {
      const p = groundPoint(G.mouse.x, G.mouse.y);
      if (p) issueMove(p.x, p.z, 'attackmove');
    }
    if (k === 'p' && G.selected.length) {
      const p = groundPoint(G.mouse.x, G.mouse.y);
      if (p) issueMove(p.x, p.z, 'patrol');
    }
    if (k === 'h' && G.selected.length) {
      const hq = G.player.hq;
      if (hq) issueMove(hq.pos.x + 10, hq.pos.z + 10, 'move');
    }
  });
  addEventListener('keyup', e => { G.keys[e.key.toLowerCase()] = false; });
}

// Touch: tap to select/place, drag to pan, pinch to zoom; command buttons set next tap action.
function bindTouch(el) {
  const buttons = document.getElementById('touch-controls');
  if (!matchMedia('(pointer: coarse)').matches) return;
  let mode = 'select', start = null, moved = false, lastDistance = 0, hadMulti = false;
  const modeSet = m => {
    mode = m;
    for (const id of ['select', 'move', 'attack']) document.getElementById('touch-' + id).classList.toggle('active', m === id);
  };
  modeSet('select');
  document.getElementById('touch-select').onclick = () => modeSet('select');
  document.getElementById('touch-move').onclick = () => modeSet('move');
  document.getElementById('touch-attack').onclick = () => modeSet('attack');
  document.getElementById('touch-all').onclick = () => {
    G.selected = G.entities.units.filter(u => u.team === G.playerId && !u.dead && onScreen(u)); syncSelection();
  };
  document.getElementById('touch-cancel').onclick = () => {
    G.buildMode = null; G.missileMode = false; G.ui.refreshBuildBar(); modeSet('select');
  };
  el.addEventListener('touchstart', e => {
    e.preventDefault(); G.audio?.init();
    if (e.touches.length === 1) { const t = e.touches[0]; start = {x: t.clientX, y: t.clientY, px: t.clientX, py: t.clientY}; moved = false; hadMulti = false; }
    else if (e.touches.length === 2) { hadMulti = true; lastDistance = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); }
  }, {passive: false});
  el.addEventListener('touchmove', e => {
    e.preventDefault();
    if (e.touches.length >= 2) {
      hadMulti = true;
      const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      if (lastDistance) G.camHeight = THREE.MathUtils.clamp(G.camHeight * lastDistance / Math.max(d, 1), 55, 380);
      lastDistance = d;
    } else if (e.touches.length === 1 && start && !hadMulti) {
      const t = e.touches[0], dx = t.clientX - start.px, dy = t.clientY - start.py;
      if (Math.hypot(t.clientX - start.x, t.clientY - start.y) > 8) moved = true;
      if (moved) { const scale = G.camHeight / innerHeight; G.camTarget.x -= dx * scale; G.camTarget.z -= dy * scale * 1.5; }
      start.px = t.clientX; start.py = t.clientY;
    }
  }, {passive: false});
  el.addEventListener('touchend', e => {
    e.preventDefault();
    if (e.touches.length) return;
    if (start && !moved && !hadMulti) {
      const x = start.x, y = start.y;
      if (G.buildMode) tryPlaceBuilding(x, y);
      else if (G.missileMode) tryMissile(x, y);
      else if (mode === 'move') { issueContextCommand(x, y); modeSet('select'); }
      else if (mode === 'attack') { const p = groundPoint(x, y); if (p) issueMove(p.x, p.z, 'attackmove'); modeSet('select'); }
      else clickSelect(x, y);
    }
    start = null; lastDistance = 0;
  }, {passive: false});
}

function onScreen(e) {
  _pv.copy(e.pos).project(G.camera);
  return _pv.z < 1 && Math.abs(_pv.x) < 1 && Math.abs(_pv.y) < 1;
}
const _pv = new THREE.Vector3();

function syncSelection() {
  for (const e of G.entities.all) e.selected = false;
  for (const e of G.selected) if (!e.dead) e.selected = true;
  G.audio?.click();
}

function clickSelect(cx, cy) {
  const ent = pickEntity(cx, cy);
  if (ent && ent.team === G.playerId) {
    G.selected = [ent];
  } else {
    G.selected = [];
  }
  syncSelection();
}

function boxSelect(x1, y1, x2, y2) {
  const minX = Math.min(x1, x2), maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2), maxY = Math.max(y1, y2);
  G.selected = G.entities.units.filter(u => {
    if (u.team !== G.playerId || u.dead) return false;
    _pv.copy(u.pos).project(G.camera);
    const sx = (_pv.x + 1) / 2 * innerWidth, sy = (1 - _pv.y) / 2 * innerHeight;
    return sx >= minX && sx <= maxX && sy >= minY && sy <= maxY;
  });
  syncSelection();
}

function issueContextCommand(cx, cy) {
  const sel = G.selected.filter(e => !e.dead);
  if (sel.length === 0) return;
  const p = groundPoint(cx, cy);
  if (!p) return;
  // rally point for production buildings
  const prod = sel.find(e => e.def?.trains && e.team === G.playerId);
  if (prod && sel.length === 1) {
    prod.rally = { x: p.x, z: p.z };
    G.ui.log('🚩 نقطه تجمع تنظیم شد');
    return;
  }
  const units = sel.filter(e => e.kind !== 'building');
  if (units.length === 0) return;
  // attack if enemy near point
  let enemyNear = false;
  for (const e of G.entities.all) {
    if (e.dead || e.team === G.playerId) continue;
    if (Math.hypot(e.pos.x - p.x, e.pos.z - p.z) < 18) { enemyNear = true; break; }
  }
  issueMove(p.x, p.z, enemyNear ? 'attackmove' : 'move');
}

function issueMove(x, z, order) {
  const units = G.selected.filter(e => e.kind !== 'building' && !e.dead);
  if (units.length === 0) return;
  // formation offsets
  const cols = Math.ceil(Math.sqrt(units.length));
  units.forEach((u, i) => {
    const col = i % cols, row = Math.floor(i / cols);
    const ox = (col - cols / 2) * 4 + (Math.random() - 0.5) * 2;
    const oz = (row - cols / 2) * 4 + (Math.random() - 0.5) * 2;
    u.giveOrder(order, x + ox, z + oz);
  });
  G.audio?.click();
}

function tryPlaceBuilding(cx, cy) {
  const type = G.buildMode;
  const def = BUILDINGS[type];
  const p = groundPoint(cx, cy);
  if (!p) return;
  if (G.player.treasury < def.cost) { G.ui.log('💰 خزانه کافی نیست!'); return; }
  if (!G.world.areaFree(p.x, p.z, def.size)) { G.ui.log('❌ اینجا نمی‌شود ساختمان ساخت'); return; }
  G.player.treasury -= def.cost;
  G.entities.spawnBuilding(G.playerId, type, p.x, p.z);
  G.stats.built++;
  G.audio?.click();
  if (!G.keys['shift']) { G.buildMode = null; G.ui.refreshBuildBar(); }
}

function tryMissile(cx, cy) {
  const p = groundPoint(cx, cy);
  if (!p) return;
  const silo = G.selected.find(e => e.isSilo && e.team === G.playerId && !e.dead);
  if (!silo) { G.missileMode = false; return; }
  if (!silo.canWork()) { G.ui.log('⚠️ سیلو آماده نیست (برق/ساخت)'); return; }
  if (G.player.missileCd > 0) { G.ui.log(`⏳ موشک در حال آماده‌سازی (${Math.ceil(G.player.missileCd)} ثانیه)`); return; }
  if (G.player.treasury < BALANCE.missileCost) { G.ui.log('💰 خزانه کافی نیست!'); return; }
  G.player.treasury -= BALANCE.missileCost;
  G.player.missileCd = BALANCE.missileCooldown;
  G.combat.launchMissile(silo, p);
  G.audio?.launch();
  G.missileMode = false;
}

// ---------- camera ----------
function updateCamera(dt) {
  const speed = G.camHeight * 0.9 * dt;
  const k = G.keys;
  if (k['w'] || k['arrowup']) G.camTarget.z -= speed;
  if (k['s'] || k['arrowdown']) G.camTarget.z += speed;
  if (k['a'] || k['arrowleft']) G.camTarget.x -= speed;
  if (k['d'] || k['arrowright']) G.camTarget.x += speed;
  // edge pan
  const m = 14;
  if (!matchMedia('(pointer: coarse)').matches && G.mouse.x < m) G.camTarget.x -= speed;
  if (!matchMedia('(pointer: coarse)').matches && G.mouse.x > innerWidth - m) G.camTarget.x += speed;
  if (!matchMedia('(pointer: coarse)').matches && G.mouse.y < m) G.camTarget.z -= speed;
  if (!matchMedia('(pointer: coarse)').matches && G.mouse.y > innerHeight - m) G.camTarget.z += speed;
  const lim = MAP.size / 2 - 40;
  G.camTarget.x = THREE.MathUtils.clamp(G.camTarget.x, -lim, lim);
  G.camTarget.z = THREE.MathUtils.clamp(G.camTarget.z, -lim, lim);
  G.camera.position.set(G.camTarget.x, G.camHeight, G.camTarget.z + G.camHeight * 0.72);
  G.camera.lookAt(G.camTarget.x, 0, G.camTarget.z);
  // sun follows camera for shadows
  G.sun.position.set(G.camTarget.x + 400, 600, G.camTarget.z + 250);
  G.sun.target.position.set(G.camTarget.x, 0, G.camTarget.z);
  G.sun.target.updateMatrixWorld();
}

// ---------- economy ----------
function economyTick(dt) {
  ecoTimer -= dt;
  if (ecoTimer > 0) return;
  ecoTimer = 1;
  for (const n of G.nations) {
    if (!n.alive) continue;
    n.population = Math.min(n.popCap, n.population + BALANCE.popGrowth);
    n.missileCd = Math.max(0, n.missileCd - 1);
    if (n.id === G.playerId) {
      n.treasury += G.ui.income();
    }
  }
}

// ---------- visibility ----------
function updateVisibility() {
  const radars = G.entities.buildings.filter(b => b.team === G.playerId && !b.dead && b.def.airDetect);
  for (const e of G.entities.all) {
    if (e.dead) continue;
    if (e.team === G.playerId) { e.mesh.visible = true; continue; }
    let vis = G.world.isVisible(e.pos.x, e.pos.z);
    if (!vis && e.kind === 'air') {
      for (const r of radars) {
        if (Math.hypot(r.pos.x - e.pos.x, r.pos.z - e.pos.z) < r.def.airDetect) { vis = true; break; }
      }
    }
    e.mesh.visible = vis;
    if (e.barBg) { e.barBg.visible = false; e.barFg.visible = false; }
  }
}

// ---------- main loop ----------
function loop() {
  requestAnimationFrame(loop);
  const rawDt = Math.min(0.05, G.clock.getDelta());
  const dt = G.started && !G.paused && !G.gameOver ? rawDt * G.speed : 0;
  if (G.started) {
    G.time += dt;
    updateCamera(rawDt);
    if (dt > 0) {
      G.entities.update(dt);
      G.combat.update(dt);
      G.ai.update(dt);
      economyTick(dt);
      G.world.update(dt, G.time);
      fogTimer -= dt;
      if (fogTimer <= 0) {
        fogTimer = BALANCE.fogUpdate;
        const mine = G.entities.all.filter(e => e.team === G.playerId && !e.dead);
        G.world.updateFog(mine);
      }
      checkTimer -= dt;
      if (checkTimer <= 0) { checkTimer = 2; G.ui.checkVictory(); }
      updateVisibility();
    }
    G.ui.update(rawDt);
    // camera shake
    if (G.combat.shake > 0) {
      G.camera.position.x += (Math.random() - 0.5) * G.combat.shake * 2;
      G.camera.position.y += (Math.random() - 0.5) * G.combat.shake * 2;
    }
  }
  G.renderer.render(G.scene, G.camera);
}

// ---------- boot ----------
initThree();
G.ui = new UI();
G.ui.init();
G.audio = new GameAudio();
loop();
