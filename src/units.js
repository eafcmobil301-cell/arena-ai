// یگان‌ها — پرتابگر‌های موشکی، پدافند (سام)، جنگنده‌ها با انیمیشن برخاستن از باند
import * as THREE from 'three';
import { FIGHTER } from './config.js';
import { heightAt, ISLANDS, islandAt } from './world.js';

const V = () => new THREE.Vector3();

// بافت فلزی مشترک برای تجهیزات نظامی
const _metalMats = [];
new THREE.TextureLoader().load('./textures/metal_plate.png', (tx) => {
  tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
  tx.repeat.set(2, 2);
  for (const m of _metalMats) { m.map = tx; m.color.multiplyScalar(1.25); m.needsUpdate = true; }
}, undefined, () => {});

function makeLauncherMesh(color = 0x4a5d4a) {
  const g = new THREE.Group();
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(70, 78, 10, 16),
    new THREE.MeshStandardMaterial({ color: 0x6a6f74, roughness: 0.9 }));
  pad.position.y = 5; g.add(pad);
  // سیلو (موشک آماده نمایان)
  const siloMat = new THREE.MeshStandardMaterial({ color: 0x39424c, roughness: 0.7, metalness: 0.4 });
  _metalMats.push(siloMat);
  const silo = new THREE.Mesh(new THREE.CylinderGeometry(26, 30, 46, 12), siloMat);
  silo.position.y = 30; g.add(silo);
  const missile = new THREE.Mesh(new THREE.ConeGeometry(16, 70, 10),
    new THREE.MeshStandardMaterial({ color: 0xd8dde2, roughness: 0.4, metalness: 0.5 }));
  missile.position.y = 86; missile.rotation.x = Math.PI; g.add(missile);
  g.userData.missile = missile;
  // کامیون TEL
  const tel = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.8 });
  _metalMats.push(bodyMat);
  const body = new THREE.Mesh(new THREE.BoxGeometry(30, 16, 90), bodyMat);
  body.position.y = 14; tel.add(body);
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 80, 8),
    new THREE.MeshStandardMaterial({ color: 0x556055, roughness: 0.6 }));
  tube.rotation.x = Math.PI / 2; tube.position.set(0, 30, 0); tel.add(tube);
  tel.position.set(85, 0, 0); tel.rotation.y = 0.4;
  g.add(tel);
  return g;
}

function makeSAMMesh() {
  const g = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x556055, roughness: 0.9 });
  _metalMats.push(baseMat);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(46, 54, 14, 14), baseMat);
  base.position.y = 7; g.add(base);
  const turret = new THREE.Group();
  const launcher = new THREE.Mesh(new THREE.BoxGeometry(56, 18, 74),
    new THREE.MeshStandardMaterial({ color: 0x3f4f3f, roughness: 0.75 }));
  launcher.position.y = 24; turret.add(launcher);
  // ۴ لوله موشک
  for (let i = 0; i < 4; i++) {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 62, 8),
      new THREE.MeshStandardMaterial({ color: 0x8a958a, roughness: 0.5 }));
    tube.rotation.x = Math.PI / 2 - 0.35;
    tube.position.set(-18 + (i % 2) * 36, 34, -6 + Math.floor(i / 2) * 26 - 10);
    turret.add(tube);
  }
  // رادار
  const dish = new THREE.Mesh(new THREE.SphereGeometry(20, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xc8ccd2, roughness: 0.4, metalness: 0.5, side: THREE.DoubleSide }));
  dish.position.y = 62; turret.add(dish);
  g.add(turret);
  g.userData.turret = turret; g.userData.dish = dish;
  return g;
}

function makeFighterMesh(color = 0x8fa3b8) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.55 });
  _metalMats.push(mat);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(7, 11, 86, 10), mat);
  body.rotation.x = Math.PI / 2; g.add(body);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(7, 30, 10), mat);
  nose.rotation.x = Math.PI / 2; nose.position.z = 56; g.add(nose);
  const wing = new THREE.Mesh(new THREE.BoxGeometry(104, 3, 30), mat);
  wing.position.z = 4; g.add(wing);
  const wing2 = new THREE.Mesh(new THREE.BoxGeometry(52, 3, 16), mat);
  wing2.position.z = -34; g.add(wing2);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(3, 26, 20), mat);
  fin.position.set(0, 14, -36); g.add(fin);
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(9, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0x183048, roughness: 0.1, metalness: 0.8 }));
  canopy.scale.set(1, 0.7, 1.9); canopy.position.set(0, 8, 26); g.add(canopy);
  const glow = new THREE.Mesh(new THREE.CircleGeometry(7, 12),
    new THREE.MeshBasicMaterial({ color: 0xffa040 }));
  glow.position.z = -45; glow.rotation.y = Math.PI; g.add(glow);
  g.userData.glow = glow;
  return g;
}

/* وضعیت جنگنده: roll(باند) → climb → cruise → (bomb) → exit */
class Fighter {
  constructor(scene, side, runway, target, onEvent) {
    this.scene = scene; this.side = side; this.onEvent = onEvent;
    this.mesh = makeFighterMesh(side === 'player' ? 0x9db4c8 : 0xb85c5c);
    this.state = 'roll';
    this.t = 0;
    this.hp = FIGHTER.hp;
    this.target = target;              // {x,z} نقطه حمله
    this.bombsLeft = FIGHTER.bombCount;
    this.bombTimer = 0;
    // موقعیت اولیه: ابتدای باند
    this.pos = new THREE.Vector3(runway.x, runway.y, runway.z);
    this.dir = runway.dir.clone();     // جهت باند
    this.speed = 40;
    this.mesh.position.copy(this.pos);
    this.mesh.rotation.y = Math.atan2(this.dir.x, this.dir.z);
    scene.add(this.mesh);
    // دود باند
    this.smoke = [];
    this.trail = null;
  }
  update(dt, world) {
    this.t += dt;
    const m = this.mesh;
    if (this.state === 'roll') {
      const k = Math.min(1, this.t / FIGHTER.takeoffRoll);
      this.speed = 40 + k * k * 330;
      this.pos.addScaledVector(this.dir, this.speed * dt);
      m.position.copy(this.pos);
      if (k >= 1) { this.state = 'climb'; this.t = 0; if (this.onEvent) this.onEvent('liftoff', this); }
      // دود لاستیک
      if (Math.random() < dt * 22) this.puff(this.pos.clone().add(new THREE.Vector3(0, -6, 0)), 0.8);
    } else if (this.state === 'climb') {
      const k = Math.min(1, this.t / 3.2);
      this.speed = 370 + k * 200;
      this.pos.addScaledVector(this.dir, this.speed * dt);
      this.pos.y += (FIGHTER.climbSpeed + k * 60) * dt * (1 - k * 0.4);
      m.position.copy(this.pos);
      m.rotation.x = -0.42 * (1 - k * 0.75);
      // چرخش به سمت هدف
      if (k > 0.35) this.steer(dt, 0.9);
      if (k >= 1) { this.state = 'cruise'; this.t = 0; this.steer(dt, 2); }
      if (Math.random() < dt * 30) this.puff(this.pos.clone(), 0.5);
    } else if (this.state === 'cruise') {
      this.speed = FIGHTER.cruiseSpeed;
      this.steer(dt, 1.4);
      const step = this.dir.clone().multiplyScalar(this.speed * dt);
      this.pos.add(step);
      // حفظ ارتفاع کروز
      const ground = world.heightAt(this.pos.x, this.pos.z);
      const wantY = Math.max(ground + 450, 700);
      this.pos.y += (wantY - this.pos.y) * Math.min(1, dt * 0.8);
      m.position.copy(this.pos);
      const look = this.pos.clone().add(this.dir.clone().multiplyScalar(100));
      m.lookAt(look);
      m.rotateZ(Math.sin(this.t * 0.8) * 0.06);
      // فاصله تا هدف
      const d = Math.hypot(this.pos.x - this.target.x, this.pos.z - this.target.z);
      if (d < 900 && this.bombsLeft > 0) { this.state = 'bomb'; this.t = 0; this.bombTimer = 0; }
      if (d > 6000 && this.t > 14) this.state = 'exit';
      this.trailPuff();
    } else if (this.state === 'bomb') {
      this.bombTimer -= dt;
      if (this.bombTimer <= 0 && this.bombsLeft > 0) {
        this.bombsLeft--;
        this.bombTimer = FIGHTER.bombInterval;
        if (this.onEvent) this.onEvent('bomb', this, this.dropPoint());
      }
      // کمی اوج می‌گیرد بعد از بمب‌ها
      this.pos.addScaledVector(this.dir, this.speed * dt * 0.9);
      this.pos.y += 40 * dt;
      m.position.copy(this.pos);
      const look = this.pos.clone().add(this.dir.clone().multiplyScalar(100));
      m.lookAt(look);
      if (this.bombsLeft <= 0 && this.t > FIGHTER.bombCount * FIGHTER.bombInterval + 0.5) {
        this.state = 'exit'; this.t = 0;
        // دور می‌زند
        this.dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), 1.9);
      }
      this.trailPuff();
    } else { // exit
      this.speed = FIGHTER.cruiseSpeed * 1.1;
      this.pos.addScaledVector(this.dir, this.speed * dt);
      this.pos.y += 30 * dt;
      m.position.copy(this.pos);
      const look = this.pos.clone().add(this.dir.clone().multiplyScalar(100));
      m.lookAt(look);
      if (this.t > 9 || this.pos.y > 4000) return false; // حذف
    }
    // چراغ نازل
    m.userData.glow.material.color.setHex(this.state === 'roll' || this.state === 'climb' ? 0xffc070 : 0xff8030);
    // دودها
    for (let i = this.smoke.length - 1; i >= 0; i--) {
      const s = this.smoke[i];
      s.age += dt;
      s.sp.position.y += 14 * dt;
      const sc = s.sp.scale.x + 26 * dt;
      s.sp.scale.set(sc, sc, 1);
      s.sp.material.opacity = Math.max(0, 0.5 * (1 - s.age / s.life));
      if (s.age > s.life) { this.scene.remove(s.sp); this.smoke.splice(i, 1); }
    }
    return true;
  }
  steer(dt, rate) {
    const to = new THREE.Vector3(this.target.x - this.pos.x, 0, this.target.z - this.pos.z).normalize();
    this.dir.lerp(to, Math.min(1, dt * rate)).normalize();
  }
  dropPoint() {
    return { x: this.pos.x + this.dir.x * 350, z: this.pos.z + this.dir.z * 350 };
  }
  puff(p, s = 1) {
    const cv = Fighter.smokeCv || (Fighter.smokeCv = (() => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 64;
      const c = cv.getContext('2d');
      const g = c.createRadialGradient(32, 32, 4, 32, 32, 32);
      g.addColorStop(0, 'rgba(200,200,205,0.8)'); g.addColorStop(1, 'rgba(190,190,195,0)');
      c.fillStyle = g; c.fillRect(0, 0, 64, 64); return cv;
    })());
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false, opacity: 0.5,
    }));
    sp.position.copy(p);
    sp.scale.set(40 * s, 40 * s, 1);
    this.scene.add(sp);
    this.smoke.push({ sp, age: 0, life: 2.2 });
  }
  trailPuff() {
    if (Math.random() < 0.5) this.puff(this.pos.clone().addScaledVector(this.dir, -50), 0.65);
  }
  damage(d) {
    this.hp -= d;
    return this.hp <= 0;
  }
  dispose() {
    this.scene.remove(this.mesh);
    for (const s of this.smoke) this.scene.remove(s.sp);
  }
}

export function createUnits(scene, world, cities) {
  const state = {
    sites: [], sams: [], fighters: [],
    interceptors: [],       // موشک‌های رهگیر سام
    events: [],
  };
  const islH = ISLANDS.find(i => i.key === 'home');
  const islE = ISLANDS.find(i => i.key === 'enemy');

  // پرتابگرها — ۳ در جزیره شما، ۳ در جزیره دشمن
  const sitePosH = [
    { x: islH.cx - 1900, z: islH.cz - 1500 },
    { x: islH.cx + 1500, z: islH.cz - 1900 },
    { x: islH.cx - 600, z: islH.cz + 2100 },
  ];
  const sitePosE = [
    { x: islE.cx + 1800, z: islE.cz + 1400 },
    { x: islE.cx - 1600, z: islE.cz + 1700 },
    { x: islE.cx + 400, z: islE.cz - 2100 },
  ];
  for (const [side, list] of [['player', sitePosH], ['enemy', sitePosE]]) {
    for (const p of list) {
      const y = heightAt(p.x, p.z);
      const mesh = makeLauncherMesh(side === 'player' ? 0x4a5d4a : 0x5d4a4a);
      mesh.position.set(p.x, y, p.z);
      scene.add(mesh);
      state.sites.push({ x: p.x, z: p.z, y, mesh, side, alive: true, cool: 0, name: 'پرتابگر موشکی' });
    }
  }

  // پدافند سام — ۴ خودی، ۳ دشمن
  const samPosH = [
    { x: islH.cx + 700, z: islH.cz + 700 },
    { x: islH.cx - 1500, z: islH.cz + 400 },
    { x: islH.cx - 900, z: islH.cz + 1600 },
    { x: islH.cx + 200, z: islH.cz - 1300 },
  ];
  const samPosE = [
    { x: islE.cx - 500, z: islE.cz - 800 },
    { x: islE.cx + 1300, z: islE.cz - 300 },
    { x: islE.cx - 1200, z: islE.cz + 600 },
  ];
  for (const [side, list] of [['player', samPosH], ['enemy', samPosE]]) {
    for (const p of list) {
      const y = heightAt(p.x, p.z);
      const mesh = makeSAMMesh();
      mesh.position.set(p.x, y, p.z);
      mesh.scale.setScalar(1.5);
      scene.add(mesh);
      state.sams.push({
        x: p.x, z: p.z, y: y + 30, mesh, side, alive: true, cool: 0,
        range: 4200, name: 'سام', scan: Math.random() * 6.28,
      });
    }
  }

  // باند فرودگاه‌ها
  const rwHome = cities.home.runway || { x: islH.cx, z: islH.cz, y: heightAt(islH.cx, islH.cz) + 8, dir: new THREE.Vector3(1, 0, 0) };
  const rwEnemy = cities.enemy.runway || { x: islE.cx, z: islE.cz, y: heightAt(islE.cx, islE.cz) + 8, dir: new THREE.Vector3(-1, 0, 0) };

  function nearestSite(x, z, side = 'player') {
    let best = null, bd = 1e18;
    for (const s of state.sites) {
      if (!s.alive || s.side !== side || s.cool > 0) continue;
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  function launchFrom(site, onEvent) {
    site.cool = 4;
    // انیمیشن: موشک سیلو بالا می‌رود
    const mis = site.mesh.userData.missile;
    if (mis) {
      const from = { x: site.x, y: site.y + 86, z: site.z };
      if (onEvent) onEvent('launch', from, site);
    }
  }

  function spawnFriendlyFighter(target, onEvent) {
    const f = new Fighter(scene, 'player', rwHome, target, onEvent);
    state.fighters.push(f);
    return f;
  }
  function spawnEnemyFighter(target, onEvent) {
    const f = new Fighter(scene, 'enemy', rwEnemy, target, onEvent);
    state.fighters.push(f);
    return f;
  }

  /* موشک رهگیر سام */
  function fireInterceptor(sam, tx, ty, tz, targetObj) {
    const geo = new THREE.ConeGeometry(9, 46, 8);
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xd0d6dc, emissive: 0xff6030, emissiveIntensity: 0.7 }));
    mesh.position.set(sam.x, sam.y + 40, sam.z);
    scene.add(mesh);
    state.interceptors.push({
      mesh, x: sam.x, y: sam.y + 40, z: sam.z,
      tx, ty, tz, speed: 1500, life: 8, target: targetObj || null, side: sam.side,
    });
    sam.cool = 3.5;
    if (state.onEvent) state.onEvent('samFire', sam);
  }

  function update(dt, t) {
    // سایت‌ها
    for (const s of state.sites) if (s.cool > 0) s.cool -= dt;
    // سام‌ها: چرخش رادار + شلیک خودکار
    for (const sam of state.sams) {
      if (!sam.alive) continue;
      sam.scan += dt * 1.4;
      const tum = sam.mesh.userData.turret;
      if (tum) tum.rotation.y = sam.scan;
      if (sam.cool > 0) { sam.cool -= dt; continue; }
      // هدف: جنگنده یا موشک دشمن نزدیک
      let best = null, bd = sam.range;
      for (const f of state.fighters) {
        if (f.side === sam.side || f.state === 'exit') continue;
        const d = Math.hypot(f.pos.x - sam.x, f.pos.z - sam.z);
        if (d < bd) { bd = d; best = { kind: 'fighter', obj: f, p: f.pos }; }
      }
      for (const it of state.interceptors) {
        if (it.side === sam.side) continue;
        const d = Math.hypot(it.x - sam.x, it.z - sam.z);
        if (d < bd) { bd = d; best = { kind: 'int', obj: it, p: it }; }
      }
      if (best && state.onEnemyMissileNear) {
        const em = state.onEnemyMissileNear(sam);
        if (em) best = { kind: 'missile', obj: em, p: em };
      }
      if (best) {
        fireInterceptor(sam, best.p.x, best.p.y, best.p.z, best.obj);
      }
    }
    // رهگیرها
    for (let i = state.interceptors.length - 1; i >= 0; i--) {
      const it = state.interceptors[i];
      it.life -= dt;
      // دنبال هدف
      let tx = it.tx, ty = it.ty, tz = it.tz;
      if (it.target) {
        if (it.target.pos) { tx = it.target.pos.x; ty = it.target.pos.y; tz = it.target.pos.z; }
        else if (it.target.mesh) { tx = it.target.mesh.position.x; ty = it.target.mesh.position.y; tz = it.target.mesh.position.z; }
        else if (typeof it.target.x === 'number') { tx = it.target.x; ty = it.target.y ?? 100; tz = it.target.z; }
        it.tx = tx; it.ty = ty; it.tz = tz;
      }
      const dx = tx - it.x, dy = ty - it.y, dz = tz - it.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < 90 || it.life <= 0) {
        scene.remove(it.mesh);
        state.interceptors.splice(i, 1);
        if (state.onInterceptorHit) state.onInterceptorHit(it, d < 90);
        continue;
      }
      it.x += (dx / d) * it.speed * dt;
      it.y += (dy / d) * it.speed * dt;
      it.z += (dz / d) * it.speed * dt;
      it.mesh.position.set(it.x, it.y, it.z);
      it.mesh.lookAt(tx, ty, tz);
      it.mesh.rotateX(Math.PI / 2);
    }
    // جنگنده‌ها
    for (let i = state.fighters.length - 1; i >= 0; i--) {
      const f = state.fighters[i];
      const alive = f.update(dt, world);
      if (!alive || f.hp <= 0) {
        if (f.hp <= 0 && state.onFighterDown) state.onFighterDown(f);
        f.dispose();
        state.fighters.splice(i, 1);
      }
    }
  }

  Object.assign(state, {
    nearestSite, launchFrom, spawnFriendlyFighter, spawnEnemyFighter,
    fireInterceptor, update,
    get runwayHome() { return rwHome; },
    get runwayEnemy() { return rwEnemy; },
  });
  return state;
}
