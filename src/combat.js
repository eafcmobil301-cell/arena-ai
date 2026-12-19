// رزم — انیمیشن کامل شلیک: پرتاب از سیلو، پرواز کمانی، اصابت + انفجار، آوار، لکه سوختگی
import * as THREE from 'three';
import { WEAPON_MAP } from './config.js';
import { heightAt, onPlayerIsland, onEnemyIsland } from './world.js';

const UP = new THREE.Vector3(0, 1, 0);

// تکسچرهای رزم (با فال‌بک canvas)
let FIRE_TEX = null, SMOKE_TEX = null, DEBRIS_TEX = null;
{
  const L = new THREE.TextureLoader();
  L.load('./textures/fireball.png', (t) => { FIRE_TEX = t; }, undefined, () => {});
  L.load('./textures/smoke_puff.png', (t) => { SMOKE_TEX = t; }, undefined, () => {});
  L.load('./textures/debris_atlas.png', (t) => {
    DEBRIS_TEX = t;
    if (DEBRIS_MAT) { DEBRIS_MAT.map = t; DEBRIS_MAT.color.setHex(0xffffff); DEBRIS_MAT.needsUpdate = true; }
  }, undefined, () => {});
}
let DEBRIS_MAT = new THREE.MeshStandardMaterial({ color: 0x6b6157, roughness: 1 });

export function createCombat(scene, world, cities, units, audio) {
  const missiles = [];     // موشک‌های در پرواز (خودی + دشمن + رهگیر)
  const bombs = [];
  const tracers = [];
  const flashes = [];
  const debris = [];
  const scorchMarks = [];
  const smokeCols = [];
  const stats = { shots: 0, hits: 0, kills: 0 };

  /* ---------- اجزای بصری ---------- */
  function makeMissileMesh(w, side) {
    const g = new THREE.Group();
    const bodyLen = 60 + (w.size || 2) * 22;
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(6 + w.size * 1.6, 7 + w.size * 1.8, bodyLen, 10),
      new THREE.MeshStandardMaterial({ color: side === 'player' ? 0xdfe4ea : 0xd8cfc4, roughness: 0.4, metalness: 0.55 })
    );
    body.rotation.x = Math.PI / 2;
    g.add(body);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(6 + w.size * 1.6, 34, 10),
      new THREE.MeshStandardMaterial({ color: 0xc23b22, roughness: 0.5 }));
    nose.rotation.x = Math.PI / 2;
    nose.position.z = bodyLen / 2 + 16;
    g.add(nose);
    // باله‌ها
    for (let i = 0; i < 4; i++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(3, 26, 16),
        new THREE.MeshStandardMaterial({ color: 0x9aa2ab, roughness: 0.6 }));
      fin.position.z = -bodyLen / 2 + 8;
      fin.position.x = Math.cos(i * Math.PI / 2) * 12;
      fin.position.y = Math.sin(i * Math.PI / 2) * 12;
      g.add(fin);
    }
    const flame = new THREE.Mesh(new THREE.ConeGeometry(9 + w.size, 70, 8, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffa640, transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
    flame.rotation.x = -Math.PI / 2;
    flame.position.z = -bodyLen / 2 - 34;
    g.add(flame);
    g.userData.flame = flame;
    return g;
  }

  /* ---------- انفجار ---------- */
  function explosion(x, y, z, opts = {}) {
    const R = opts.radius || 160;
    const dmg = opts.dmg || 60;
    const side = opts.side || 'player';
    // فلش نورانی
    const light = new THREE.PointLight(0xffb060, 40, R * 8);
    light.position.set(x, y + R * 0.4, z);
    scene.add(light);
    flashes.push({ light, age: 0, life: 0.5 });
    // گلوله آتش
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const c = cv.getContext('2d');
    const g1 = c.createRadialGradient(64, 64, 4, 64, 64, 64);
    g1.addColorStop(0, 'rgba(255,250,220,1)');
    g1.addColorStop(0.35, 'rgba(255,180,60,0.95)');
    g1.addColorStop(0.7, 'rgba(220,70,20,0.55)');
    g1.addColorStop(1, 'rgba(60,30,20,0)');
    c.fillStyle = g1; c.fillRect(0, 0, 128, 128);
    const tex = FIRE_TEX || new THREE.CanvasTexture(cv);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    sp.position.set(x, y + R * 0.3, z);
    sp.scale.set(R * 0.6, R * 0.6, 1);
    scene.add(sp);
    flashes.push({ sprite: sp, age: 0, life: 1.1, grow: R * 3.4 });
    // موج ضربه
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(R * 0.3, R * 0.42, 40),
      new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, Math.max(y, heightAt(x, z)) + 6, z);
    scene.add(ring);
    flashes.push({ ring, age: 0, life: 0.9, grow: R * 4.2 });
    // ستون دود
    const scv = document.createElement('canvas');
    scv.width = scv.height = 64;
    const sc = scv.getContext('2d');
    const sg = sc.createRadialGradient(32, 32, 4, 32, 32, 32);
    sg.addColorStop(0, 'rgba(70,66,62,0.9)');
    sg.addColorStop(1, 'rgba(90,88,84,0)');
    sc.fillStyle = sg; sc.fillRect(0, 0, 64, 64);
    const stex = SMOKE_TEX || new THREE.CanvasTexture(scv);
    const col = [];
    const nCols = Math.min(9, 3 + Math.round(R / 60));
    for (let i = 0; i < nCols; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: stex, transparent: true, depthWrite: false, opacity: 0.75 }));
      const ox = (Math.random() - 0.5) * R * 0.6, oz = (Math.random() - 0.5) * R * 0.6;
      s.position.set(x + ox, y + 20, z + oz);
      s.scale.set(R * 0.5, R * 0.5, 1);
      scene.add(s);
      col.push({ sp: s, vy: 60 + Math.random() * 90, ox, oz });
    }
    smokeCols.push({ cols: col, age: 0, life: 7, y0: y });
    // آوار
    const nDeb = Math.min(22, 8 + Math.round(R / 22));
    const dGeo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < nDeb; i++) {
      const m = new THREE.Mesh(dGeo, DEBRIS_MAT);
      const s = 8 + Math.random() * (R * 0.16);
      m.scale.set(s, s * 0.7, s * 1.2);
      m.position.set(x + (Math.random() - 0.5) * R * 0.5, y + 20, z + (Math.random() - 0.5) * R * 0.5);
      scene.add(m);
      debris.push({
        mesh: m,
        vx: (Math.random() - 0.5) * R * 3.4,
        vy: 160 + Math.random() * R * 2.6,
        vz: (Math.random() - 0.5) * R * 3.4,
        rx: (Math.random() - 0.5) * 6, rz: (Math.random() - 0.5) * 6,
        life: 3.5 + Math.random() * 2.5,
      });
    }
    // لکه سوختگی
    const scv2 = document.createElement('canvas');
    scv2.width = scv2.height = 128;
    const s2 = scv2.getContext('2d');
    const g2 = s2.createRadialGradient(64, 64, 6, 64, 64, 64);
    g2.addColorStop(0, 'rgba(15,12,10,0.95)');
    g2.addColorStop(0.7, 'rgba(30,24,20,0.75)');
    g2.addColorStop(1, 'rgba(40,34,28,0)');
    s2.fillStyle = g2; s2.fillRect(0, 0, 128, 128);
    const st2 = new THREE.CanvasTexture(scv2);
    const dec = new THREE.Mesh(new THREE.CircleGeometry(R * 1.15, 26),
      new THREE.MeshBasicMaterial({ map: st2, transparent: true, depthWrite: false, opacity: 0.9 }));
    dec.rotation.x = -Math.PI / 2;
    const gy = heightAt(x, z);
    dec.position.set(x, gy + 3.5, z);
    scene.add(dec);
    scorchMarks.push({ mesh: dec, age: 0 });
    if (scorchMarks.length > 40) { const old = scorchMarks.shift(); scene.remove(old.mesh); }

    // خسارت به شهرها
    let destroyed = [];
    if (opts.dmg !== false) {
      for (const city of cities.all) {
        destroyed = destroyed.concat(city.damage(x, z, R, dmg, side));
      }
    }
    if (audio) audio.explosion();
    if (state.onExplosion) state.onExplosion(x, z, R, side, destroyed);
    return destroyed;
  }

  /* ---------- شلیک عملیاتی ---------- */
  function fireStrike(point, weaponKey, tacticKey, side = 'player', cb = null) {
    const w = WEAPON_MAP[weaponKey] || WEAPONS_FALLBACK;
    const site = units.nearestSite(point.x, point.z, side);
    if (!site) { if (cb) cb({ ok: false, msg: 'پرتابگری آماده نیست' }); return null; }
    stats.shots++;
    units.launchFrom(site, null);
    const from = { x: site.x, y: site.y + 172, z: site.z };
    const dist = Math.hypot(point.x - from.x, point.z - from.z);
    const dur = Math.max(3.2, Math.min(12, 2.6 + dist / 1500)) * (w.kind === 'shell' ? 0.55 : 1);
    // نقطه کنترلی (کمان)
    const midX = (from.x + point.x) / 2, midZ = (from.z + point.z) / 2;
    const ctrlY = Math.max(from.y, point.y) + 700 + dist * 0.16 + (w.kind === 'nuke' ? 900 : 0);
    const mesh = makeMissileMesh(w, side);
    mesh.position.set(from.x, from.y, from.z);
    scene.add(mesh);
    // ستون دود پرتاب
    const launchSmoke = [];
    const state = {
      kind: 'strike', side, weapon: w, tactic: tacticKey, site, target: point,
      mesh, t: 0, phase: 'launch', dur, from, ctrl: { x: midX, y: ctrlY, z: midZ },
      cb, exploded: false, smoke: launchSmoke, life: dur + 4,
    };
    missiles.push(state);
    if (audio) audio.missile();
    if (cb) cb({ ok: true });
    return state;
  }
  const WEAPONS_FALLBACK = { key: 'tow', name: 'موشک', dmg: 40, blastR: 100, size: 2, kind: 'missile', color: 0xffb84d, flight: 4 };

  /* موشک دشمن — از سایت دشمن به هدف */
  function fireEnemyStrike(point, weaponKey = 'caliber', cb = null) {
    const site = units.nearestSite(point.x, point.z, 'enemy');
    if (!site) return null;
    return fireStrike(point, weaponKey, 'direct', 'enemy', cb);
  }

  /* بمب جنگنده */
  function dropBomb(x, z, side, weaponKey = 'smart155') {
    const w = WEAPON_MAP[weaponKey] || WEAPONS_FALLBACK;
    const y = 700;
    bombs.push({
      x, y, z, vy: -60, vx: (Math.random() - 0.5) * 80, vz: (Math.random() - 0.5) * 80,
      side, w, mesh: null, life: 12,
    });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(9, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0x3f4650, roughness: 0.5, metalness: 0.6 }));
    mesh.position.set(x, y, z);
    scene.add(mesh);
    bombs[bombs.length - 1].mesh = mesh;
  }

  /* ---------- تریسر ---------- */
  function addTracer(from, to, color = 0xffe08a) {
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(from.x, from.y, from.z),
      new THREE.Vector3(to.x, to.y, to.z),
    ]);
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 }));
    scene.add(line);
    tracers.push({ line, age: 0, life: 0.25 });
  }

  /* ---------- آپدیت ---------- */
  function update(dt, t) {
    // موشک‌ها
    for (let i = missiles.length - 1; i >= 0; i--) {
      const m = missiles[i];
      m.t += dt;
      if (m.phase === 'launch') {
        const k = Math.min(1, m.t / 1.7);
        m.mesh.position.y = m.from.y + k * k * 340;
        m.mesh.rotation.x = -0.06;
        // دود پرتاب
        if (Math.random() < dt * 40) {
          spawnPuff(scene, m.mesh.position.clone().add(new THREE.Vector3(0, -30, 0)), 1.6, 3.4);
        }
        if (k >= 1) { m.phase = 'flight'; m.t = 0; }
      } else if (m.phase === 'flight') {
        const dur = m.dur;
        const k = Math.min(1, m.t / dur);
        // منحنی درجه ۲
        const p0 = m.from, p1 = m.ctrl, p2 = m.target;
        const ik = 1 - k;
        const x = ik * ik * p0.x + 2 * ik * k * p1.x + k * k * p2.x;
        const y0 = ik * ik * p0.y + 2 * ik * k * p1.y + k * k * p2.y;
        const z = ik * ik * p0.z + 2 * ik * k * p1.z + k * k * p2.z;
        // ارتفاع زمین
        const gy = Math.max(heightAt(x, z) + 20, y0 * (k > 0.85 ? (1 - (k - 0.85) / 0.15) * 0.9 + 0.1 : 1));
        const prev = m.mesh.position.clone();
        m.mesh.position.set(x, Math.max(gy, heightAt(x, z) + 30), z);
        // جهت‌گیری
        const dir = m.mesh.position.clone().sub(prev);
        if (dir.lengthSq() > 0.01) {
          const look = m.mesh.position.clone().add(dir.normalize().multiplyScalar(60));
          m.mesh.lookAt(look); // نوک مدل +z است → رو به جلو
        }
        // شعله
        if (m.mesh.userData.flame) m.mesh.userData.flame.scale.setScalar(0.8 + Math.random() * 0.5);
        // دود
        if (Math.random() < dt * 30) spawnPuff(scene, m.mesh.position.clone(), 1.0, 4.5);
        if (k >= 1) {
          // اصابت
          const ix = p2.x, iz = p2.z;
          const iy = heightAt(ix, iz);
          const destroyed = explosion(ix, iy + 8, iz, {
            radius: m.weapon.blastR, dmg: m.weapon.dmg, side: m.side,
          });
          if (m.side === 'player') {
            stats.hits++;
            stats.kills += destroyed.length;
          }
          scene.remove(m.mesh);
          missiles.splice(i, 1);
          if (m.cb) m.cb({ impacted: true, destroyed });
          if (state.onStrikeImpact) state.onStrikeImpact(m, destroyed);
          continue;
        }
      }
      m.life -= dt;
      if (m.life <= 0) { scene.remove(m.mesh); missiles.splice(i, 1); }
    }

    // بمب‌ها
    for (let i = bombs.length - 1; i >= 0; i--) {
      const b = bombs[i];
      b.life -= dt;
      b.vy -= 620 * dt;               // گرانش
      b.x += b.vx * dt; b.z += b.vz * dt;
      b.y += b.vy * dt;
      const gy = heightAt(b.x, b.z);
      b.mesh.position.set(b.x, b.y, b.z);
      b.mesh.rotation.x += dt * 4;
      if (b.y <= gy + 6 || b.life <= 0) {
        explosion(b.x, gy + 6, b.z, { radius: b.w.blastR * 0.7, dmg: b.w.dmg * 0.7, side: b.side });
        if (b.side === 'player') stats.hits++;
        scene.remove(b.mesh);
        bombs.splice(i, 1);
      }
    }

    // تریسرها
    for (let i = tracers.length - 1; i >= 0; i--) {
      const tr = tracers[i];
      tr.age += dt;
      tr.line.material.opacity = 1 - tr.age / tr.life;
      if (tr.age >= tr.life) { scene.remove(tr.line); tracers.splice(i, 1); }
    }

    // فلش‌ها
    for (let i = flashes.length - 1; i >= 0; i--) {
      const f = flashes[i];
      f.age += dt;
      const k = f.age / f.life;
      if (f.light) f.light.intensity = 40 * (1 - k) * (1 - k);
      if (f.sprite) {
        const s = 0.4 + k * 1;
        f.sprite.scale.set(f.grow * s * 0.4, f.grow * s * 0.4, 1);
        f.sprite.material.opacity = Math.max(0, 1 - k);
      }
      if (f.ring) {
        const s = 0.2 + k;
        f.ring.scale.set(s, s, 1);
        f.ring.material.opacity = Math.max(0, 0.85 * (1 - k));
      }
      if (k >= 1) {
        if (f.light) scene.remove(f.light);
        if (f.sprite) scene.remove(f.sprite);
        if (f.ring) scene.remove(f.ring);
        flashes.splice(i, 1);
      }
    }

    // آوار
    for (let i = debris.length - 1; i >= 0; i--) {
      const d = debris[i];
      d.life -= dt;
      d.vy -= 900 * dt;
      d.mesh.position.x += d.vx * dt;
      d.mesh.position.y += d.vy * dt;
      d.mesh.position.z += d.vz * dt;
      d.mesh.rotation.x += d.rx * dt;
      d.mesh.rotation.z += d.rz * dt;
      const gy = heightAt(d.mesh.position.x, d.mesh.position.z);
      if (d.mesh.position.y < gy + 8) {
        d.mesh.position.y = gy + 8;
        d.vy *= -0.35; d.vx *= 0.6; d.vz *= 0.6;
        d.rx *= 0.5; d.rz *= 0.5;
      }
      if (d.life <= 0) {
        scene.remove(d.mesh);
        debris.splice(i, 1);
      }
    }

    // ستون‌های دود
    for (let i = smokeCols.length - 1; i >= 0; i--) {
      const col = smokeCols[i];
      col.age += dt;
      const k = col.age / col.life;
      for (const c of col.cols) {
        c.sp.position.y += c.vy * dt;
        c.sp.position.x += c.ox * dt * 0.1;
        c.sp.position.z += c.oz * dt * 0.1;
        const sc = c.sp.scale.x + 30 * dt;
        c.sp.scale.set(sc, sc, 1);
        c.sp.material.opacity = Math.max(0, 0.75 * (1 - k));
      }
      if (k >= 1) {
        for (const c of col.cols) scene.remove(c.sp);
        smokeCols.splice(i, 1);
      }
    }
  }

  const state = {
    missiles, bombs, tracers, stats,
    fireStrike, fireEnemyStrike, dropBomb, explosion, addTracer, update,
    onExplosion: null, onStrikeImpact: null,
  };
  return state;
}

/* دود کوچک */
let puffTex = null;
export function spawnPuff(scene, pos, scale = 1, life = 3) {
  if (SMOKE_TEX) { puffTex = SMOKE_TEX; }
  if (!puffTex) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const c = cv.getContext('2d');
    const g = c.createRadialGradient(32, 32, 4, 32, 32, 32);
    g.addColorStop(0, 'rgba(210,210,214,0.85)');
    g.addColorStop(1, 'rgba(200,200,205,0)');
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
    puffTex = new THREE.CanvasTexture(cv);
  }
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false, opacity: 0.55 }));
  sp.position.copy(pos);
  sp.scale.set(50 * scale, 50 * scale, 1);
  scene.add(sp);
  // ساده: خودش با lifetime در update حذف نمی‌شود — از طریق flashes؟
  // به‌سادگی به لیست داخلی اضافه نمی‌شود؛ برای سادگی، opacity ثابت و حذف تدریجی توسط به‌روزرسانی جدا:
  puffRegistry.push({ sp, age: 0, life });
}
const puffRegistry = [];
export function updatePuffs(dt) {
  for (let i = puffRegistry.length - 1; i >= 0; i--) {
    const p = puffRegistry[i];
    p.age += dt;
    const k = p.age / p.life;
    const s = p.sp.scale.x + 24 * dt;
    p.sp.scale.set(s, s, 1);
    p.sp.material.opacity = Math.max(0, 0.55 * (1 - k));
    if (k >= 1) { p.sp.parent && p.sp.parent.remove(p.sp); puffRegistry.splice(i, 1); }
  }
}
