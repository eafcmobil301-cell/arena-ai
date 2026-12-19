// شهرها — جزئیات بالا: آسمان‌خراش، مسکونی، صنعتی، فرودگاه، بندر، سد
import * as THREE from 'three';
import { FACILITY_DEFS } from './config.js';
import { heightAt, slopeAt, islandAt, FLAT_ZONES, ISLANDS, onPlayerIsland } from './world.js';

/* تکسچر پنجره (برای نور شب) */
function windowTexture() {
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 256;
  const c = cv.getContext('2d');
  c.fillStyle = '#23262b'; c.fillRect(0, 0, 128, 256);
  for (let y = 6; y < 250; y += 14) {
    for (let x = 6; x < 122; x += 14) {
      const lit = Math.random() < 0.42;
      c.fillStyle = lit ? (Math.random() < 0.8 ? '#ffd98a' : '#bfe6ff') : '#14161a';
      c.fillRect(x, y, 9, 9);
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function runwayTexture() {
  const cv = document.createElement('canvas');
  cv.width = 64; cv.height = 1024;
  const c = cv.getContext('2d');
  c.fillStyle = '#3a3d42'; c.fillRect(0, 0, 64, 1024);
  c.fillStyle = '#e8e8e8';
  for (let y = 20; y < 1000; y += 64) c.fillRect(30, y, 4, 34);
  c.fillRect(6, 8, 52, 10); c.fillRect(6, 1006, 52, 10);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let winTex = null;

export class City {
  constructor(scene, isl, world) {
    this.scene = scene;
    this.isl = isl;               // {key, side, cx, cz, r, h}
    this.side = isl.side;
    this.buildings = [];
    this.smokes = [];
    this.ships = [];
    this.group = new THREE.Group();
    scene.add(this.group);
    if (!winTex) winTex = windowTexture();
    this.geoBox = new THREE.BoxGeometry(1, 1, 1);
    this.geoBox.translate(0, 0.5, 0); // pivot پایین
    this.matWall = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.85, metalness: 0.08,
      emissive: 0xffffff, emissiveMap: winTex, emissiveIntensity: 0.0,
    });
    // فایساد باکیفیت (4096) — جایگزین تکسچر موقت
    new THREE.TextureLoader().load('./textures/city_facade.png', (tx) => {
      tx.colorSpace = THREE.SRGBColorSpace;
      tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
      this.matWall.map = tx;
      this.matWall.emissiveMap = tx;
      this.matWall.needsUpdate = true;
    }, undefined, () => {});
    this.matPlain = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.05 });
    this.buildAirport();
    this.buildPort();
    this.buildPowerplant();
    this.buildDam();
    this.buildDowntown();
    this.buildResidential();
    this.buildIndustrialZone();
    this.buildVillas();
  }

  /* ---------- کمکی‌ها ---------- */
  zone(name) { return FLAT_ZONES.find(f => f.isl === this.isl.key && (name ? f.name === name : true)); }
  zoneByName(sub) {
    // FLAT_ZONES نام ندارد — بر اساس ترتیب: home:0..3, enemy:0..3
    const list = FLAT_ZONES.filter(f => f.isl === this.isl.key);
    return list[sub];
  }
  flatOk(x, z) {
    if (!islandAt(x, z)) return false;
    if (slopeAt(x, z) > 0.42) return false;
    return true;
  }
  addBuilding(x, z, w, d, h, opts = {}) {
    if (!this.flatOk(x, z)) return null;
    const y = heightAt(x, z);
    const key = !!opts.key;
    const mesh = new THREE.Mesh(this.geoBox, opts.plain ? this.matPlain : this.matWall);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y - 4, z);
    mesh.castShadow = key || h > 130; mesh.receiveShadow = true;
    this.group.add(mesh);
    const b = {
      mesh, x, z, y, w, d, h,
      hp: opts.hp ?? Math.round(60 + h * 0.5 + w * 1.2),
      maxHp: 0, side: this.side, key,
      type: opts.type || 'building',
      name: opts.name || 'ساختمان',
      alive: true, isKey: key,
      district: opts.district || '',
    };
    b.maxHp = b.hp;
    // چراغ برج/نوک
    if (opts.beacon && h > 160) {
      const bm = new THREE.Mesh(new THREE.SphereGeometry(6, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0xff3020 }));
      bm.position.y = h + 8;
      mesh.add(bm);
      b.beacon = bm;
    }
    this.buildings.push(b);
    return b;
  }

  /* ---------- فرودگاه ---------- */
  buildAirport() {
    const fz = this.zoneByName(3);
    if (!fz) return;
    const cx = fz.x, cz = fz.z;
    // باند
    const rwTex = runwayTexture();
    const rwMat = new THREE.MeshStandardMaterial({ map: rwTex, roughness: 0.95 });
    new THREE.TextureLoader().load('./textures/runway_tex.png', (tx) => {
      tx.colorSpace = THREE.SRGBColorSpace;
      rwMat.map = tx; rwMat.needsUpdate = true;
    }, undefined, () => {});
    const rw = new THREE.Mesh(new THREE.BoxGeometry(160, 6, 1500), rwMat);
    const ry = heightAt(cx, cz);
    rw.position.set(cx, ry + 2, cz);
    rw.rotation.y = Math.PI / 5;
    rw.receiveShadow = true;
    this.group.add(rw);
    this.runway = { x: cx, z: cz, y: ry + 8, dir: new THREE.Vector3(Math.sin(Math.PI / 5), 0, Math.cos(Math.PI / 5)) };
    // ترمینال + برج مراقبت + آشیانه
    this.addBuilding(cx + 240, cz + 140, 130, 46, 42, { key: true, type: 'airport', name: 'ترمینال فرودگاه', district: 'فرودگاه' });
    this.addBuilding(cx + 150, cz - 160, 26, 26, 110, { key: true, type: 'tower', name: 'برج مراقبت', beacon: true, district: 'فرودگاه' });
    for (let i = 0; i < 3; i++) {
      this.addBuilding(cx - 200 + i * 120, cz + 220, 90, 70, 30, { plain: true, type: 'hangar', name: 'آشیانه', district: 'فرودگاه' });
    }
  }

  /* ---------- بندر ---------- */
  buildPort() {
    const fz = this.zoneByName(1);
    if (!fz) return;
    const cx = fz.x, cz = fz.z;
    // اسکله به سمت دریا
    const dirOut = new THREE.Vector3(cx - this.isl.cx, 0, cz - this.isl.cz).normalize();
    for (let i = 0; i < 3; i++) {
      const px = cx + dirOut.x * (330 + i * 150), pz = cz + dirOut.z * (330 + i * 150);
      const pier = new THREE.Mesh(this.geoBox, this.matPlain);
      pier.scale.set(40, 8, 260);
      pier.position.set(px, 4, pz);
      pier.rotation.y = Math.atan2(dirOut.x, dirOut.z);
      this.group.add(pier);
      // جرثقیل
      const cr = new THREE.Mesh(this.geoBox, new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.7 }));
      cr.scale.set(10, 70, 10);
      cr.position.set(px + 30, 6, pz);
      this.group.add(cr);
    }
    this.addBuilding(cx - dirOut.x * 160, cz - dirOut.z * 160, 120, 60, 36, { key: true, type: 'port', name: 'انبار بندر', district: 'بندر' });
    // کشتی‌ها
    const shipMat = new THREE.MeshStandardMaterial({ color: 0x556677, roughness: 0.7 });
    for (let i = 0; i < 3; i++) {
      const ship = new THREE.Group();
      const hull = new THREE.Mesh(this.geoBox, shipMat);
      hull.scale.set(60, 22, 240);
      ship.add(hull);
      const cab = new THREE.Mesh(this.geoBox, this.matPlain);
      cab.scale.set(34, 26, 60);
      cab.position.set(0, 22, -70);
      ship.add(cab);
      const sx = cx + dirOut.x * (520 + i * 300) + (Math.random() - 0.5) * 200;
      const sz = cz + dirOut.z * (520 + i * 300) + (Math.random() - 0.5) * 200;
      ship.position.set(sx, 6, sz);
      ship.rotation.y = Math.random() * Math.PI * 2;
      this.group.add(ship);
      this.ships.push({ g: ship, ph: Math.random() * 6.28 });
    }
  }

  /* ---------- نیروگاه ---------- */
  buildPowerplant() {
    const fz = this.zoneByName(2);
    if (!fz) return;
    const cx = fz.x, cz = fz.z;
    this.addBuilding(cx, cz, 120, 70, 44, { key: true, type: 'power', name: 'نیروگاه', district: 'صنعتی' });
    // بخش‌های خنک‌کننده
    const coolMat = new THREE.MeshStandardMaterial({ color: 0xb9c0c8, roughness: 0.9 });
    for (let i = 0; i < 2; i++) {
      const cool = new THREE.Mesh(new THREE.CylinderGeometry(34, 44, 70, 14, 1, true), coolMat);
      cool.position.set(cx + 90 + i * 90, heightAt(cx, cz) + 35, cz - 60);
      this.group.add(cool);
      this.addSmoke(cx + 90 + i * 90, cz - 60, heightAt(cx, cz) + 76, 1.2);
    }
  }

  /* ---------- سد ---------- */
  buildDam() {
    // در گلوگاه بین کوه‌ها — نزدیک‌ترین نقطه مرتفع داخل جزیره
    const isl = this.isl;
    let best = null, bestH = -1;
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      for (let rr = isl.r * 0.3; rr < isl.r * 0.75; rr += 120) {
        const x = isl.cx + Math.cos(a) * rr, z = isl.cz + Math.sin(a) * rr;
        if (!islandAt(x, z)) continue;
        const h = heightAt(x, z);
        const s = slopeAt(x, z);
        if (s > 0.3 && s < 0.7 && h > bestH && h > isl.h * 0.5) { bestH = h; best = { x, z, h }; }
      }
    }
    if (!best) return;
    const dam = new THREE.Mesh(this.geoBox, new THREE.MeshStandardMaterial({ color: 0xa8b0b8, roughness: 0.95 }));
    dam.scale.set(240, 90, 34);
    dam.position.set(best.x, best.h - 10, best.z);
    dam.rotation.y = Math.random() * Math.PI;
    dam.castShadow = true;
    this.group.add(dam);
    const b = {
      mesh: dam, x: best.x, z: best.z, y: best.h, w: 240, d: 34, h: 90,
      hp: 420, maxHp: 420, side: this.side, key: true, type: 'dam',
      name: 'سد بزرگ', alive: true, isKey: true, district: 'سرزمینی',
    };
    this.buildings.push(b);
    // دریاچه پشت سد (دیسک آبی)
    const lake = new THREE.Mesh(new THREE.CircleGeometry(260, 24),
      new THREE.MeshStandardMaterial({ color: 0x1d5f86, roughness: 0.2, metalness: 0.4 }));
    lake.rotation.x = -Math.PI / 2;
    lake.position.set(best.x, best.h + 6, best.z);
    this.group.add(lake);
  }

  /* ---------- مرکز شهر ---------- */
  buildDowntown() {
    const fz = this.zoneByName(0);
    if (!fz) return;
    const names = ['برج مرکزی', 'هتل بین‌المللی', 'مرکز تجارت', 'وزارتخانه', 'برج مخابرات', 'بیمارستان مرکزی', 'دانشگاه', 'رادیو تلویزیون'];
    let ni = 0;
    const grid = 6;
    for (let gx = 0; gx < grid; gx++) {
      for (let gz = 0; gz < grid; gz++) {
        const x = fz.x + (gx - grid / 2) * (fz.r * 0.30) + (Math.random() - 0.5) * 70;
        const z = fz.z + (gz - grid / 2) * (fz.r * 0.30) + (Math.random() - 0.5) * 70;
        const dc = Math.hypot(x - fz.x, z - fz.z) / fz.r;
        if (dc > 0.95 || !this.flatOk(x, z)) continue;
        const isKey = (gx === Math.floor(grid / 2) && gz === Math.floor(grid / 2)) || (ni < 8 && Math.random() < 0.5);
        const h = Math.round(90 + (1 - dc) * (140 + Math.random() * 320));
        const w = 46 + Math.random() * 60, d = 46 + Math.random() * 60;
        this.addBuilding(x, z, w, d, h, {
          key: isKey, type: 'skyscraper',
          name: isKey ? (names[ni++ % names.length]) : 'آسمان‌خراش',
          beacon: h > 300, district: 'مرکز شهر',
        });
      }
    }
  }

  /* ---------- مسکونی ---------- */
  buildResidential() {
    const isl = this.isl;
    for (let i = 0; i < 520; i++) {
      const a = Math.random() * Math.PI * 2;
      const rr = isl.r * (0.16 + Math.random() * 0.5);
      const x = isl.cx + Math.cos(a) * rr + (Math.random() - 0.5) * 700;
      const z = isl.cz + Math.sin(a) * rr + (Math.random() - 0.5) * 700;
      if (!this.flatOk(x, z)) continue;
      const h = 26 + Math.random() * 95;
      const isKey = Math.random() < 0.16;
      this.addBuilding(x, z, 34 + Math.random() * 40, 34 + Math.random() * 40, h, {
        key: isKey, type: 'house',
        name: isKey ? 'برج مسکونی' : 'خانه مسکونی', district: 'مسکونی',
      });
    }
  }

  /* ---------- صنعتی ---------- */
  buildIndustrialZone() {
    const fz = this.zoneByName(2);
    if (!fz) return;
    for (let i = 0; i < 64; i++) {
      const x = fz.x + (Math.random() - 0.5) * fz.r * 1.6;
      const z = fz.z + (Math.random() - 0.5) * fz.r * 1.6;
      if (!this.flatOk(x, z)) continue;
      const isKey = Math.random() < 0.3;
      const b = this.addBuilding(x, z, 60 + Math.random() * 90, 50 + Math.random() * 70, 26 + Math.random() * 46, {
        plain: true, key: isKey, type: 'factory',
        name: isKey ? 'کارخانه بزرگ' : 'کارخانه', district: 'صنعتی',
      });
      if (b && Math.random() < 0.5) this.addSmoke(x, z, b.y + b.h, 0.8);
    }
  }

  /* ---------- ویلاها ---------- */
  buildVillas() {
    const isl = this.isl;
    for (let i = 0; i < 240; i++) {
      const a = Math.random() * Math.PI * 2;
      const rr = isl.r * (0.5 + Math.random() * 0.34);
      const x = isl.cx + Math.cos(a) * rr, z = isl.cz + Math.sin(a) * rr;
      if (!this.flatOk(x, z)) continue;
      this.addBuilding(x, z, 40 + Math.random() * 30, 34 + Math.random() * 24, 16 + Math.random() * 16, {
        plain: Math.random() < 0.5, type: 'villa', name: 'ویلا', district: 'حومه',
      });
    }
  }

  /* ---------- دود ---------- */
  addSmoke(x, z, y, scale = 1) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const c = cv.getContext('2d');
    const g = c.createRadialGradient(32, 32, 4, 32, 32, 32);
    g.addColorStop(0, 'rgba(150,150,155,0.85)');
    g.addColorStop(1, 'rgba(120,120,125,0)');
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(cv);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.55 }));
    sp.position.set(x, y + 30 * scale, z);
    sp.scale.set(60 * scale, 60 * scale, 1);
    this.group.add(sp);
    this.smokes.push({ sp, y0: y, sc: scale, ph: Math.random() * 6.28 });
  }

  /* ---------- خسارت ---------- */
  damage(px, pz, radius, dmg, attackerSide) {
    const destroyed = [];
    for (const b of this.buildings) {
      if (!b.alive) continue;
      const dx = b.x - px, dz = b.z - pz;
      const dist = Math.sqrt(dx * dx + dz * dz);
      const reach = radius + Math.max(b.w, b.d) * 0.5;
      if (dist > reach) continue;
      const fall = 1 - Math.min(1, dist / reach) * 0.7;
      b.hp -= dmg * fall;
      if (b.hp <= 0) {
        b.alive = false;
        b.mesh.visible = false;
        destroyed.push(b);
        if (b.beacon) b.beacon.visible = false;
      } else {
        // تخریب جزئی: کج شدن
        const dmgRatio = 1 - b.hp / b.maxHp;
        b.mesh.rotation.z = (Math.random() - 0.5) * 0.22 * dmgRatio;
        b.mesh.scale.y = b.h * (1 - dmgRatio * 0.35);
      }
    }
    return destroyed;
  }

  /* ساخت ساختمان جدید توسط بازیکن */
  build(defKey, x, z) {
    const def = FACILITY_DEFS.find(d => d.key === defKey);
    if (!def) return { ok: false, msg: 'نامعتبر' };
    if (this.side !== 'player') return { ok: false, msg: 'فقط روی جزیره خودی' };
    if (!onPlayerIsland(x, z)) return { ok: false, msg: 'خارج از جزیره شماست' };
    if (slopeAt(x, z) > 0.26) return { ok: false, msg: 'زمین شیب‌دار است' };
    for (const b of this.buildings) {
      if (!b.alive) continue;
      if (Math.hypot(b.x - x, b.z - z) < Math.max(b.w, b.d) * 0.6 + 40) return { ok: false, msg: 'به ساختمان دیگری نزدیک است' };
    }
    const b = this.addBuilding(x, z, def.w, def.d, def.h, {
      plain: true, key: true, type: def.key, name: def.name, district: 'ساخت‌وساز',
      hp: def.hp,
    });
    if (!b) return { ok: false, msg: 'زمین نامناسب' };
    b.cost = def.cost;
    return { ok: true, b };
  }

  buildZone(x, z) { return this.flatOk(x, z); }

  get aliveKeyCount() { return this.buildings.filter(b => b.alive && b.isKey).length; }
  get totalKey() { return this.buildings.filter(b => b.isKey).length; }
  get aliveCount() { return this.buildings.filter(b => b.alive).length; }

  /* ---------- آپدیت ---------- */
  update(dt, t, dayFactor) {
    // نور پنجره‌ها در شب
    const night = Math.pow(1 - (dayFactor ?? 1), 1.5);
    this.matWall.emissiveIntensity = night * 0.85;
    // دود
    for (const s of this.smokes) {
      const k = ((t * 0.22 + s.ph) % 1);
      s.sp.position.y = s.y0 + 20 + k * 260 * s.sc;
      const sc = (40 + k * 160) * s.sc;
      s.sp.scale.set(sc, sc, 1);
      s.sp.material.opacity = 0.5 * (1 - k) * (0.4 + night * 0.6 + 0.6);
    }
    // کشتی‌ها
    for (const s of this.ships) {
      s.g.position.y = 6 + Math.sin(t * 0.7 + s.ph) * 6;
      s.g.rotation.z = Math.sin(t * 0.5 + s.ph) * 0.03;
    }
    // چراغ‌های هشدار ساختمان‌های آسیب‌دیده
    for (const b of this.buildings) {
      if (b.beacon && b.alive) b.beacon.visible = ((t * 2 + b.x) % 1) < 0.5;
    }
  }

  /* نزدیک‌ترین هدف کلیدی به نقطه */
  nearestKey(x, z, maxDist = 1e9) {
    let best = null, bd = maxDist;
    for (const b of this.buildings) {
      if (!b.alive || !b.isKey) continue;
      const d = Math.hypot(b.x - x, b.z - z);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }
  buildingAt(x, z, tol = 90) {
    let best = null, bd = tol;
    for (const b of this.buildings) {
      if (!b.alive) continue;
      const d = Math.hypot(b.x - x, b.z - z);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }
}

export function createCities(scene, world) {
  const byKey = {};
  for (const isl of ISLANDS) {
    if (isl.side === 'none') continue;
    byKey[isl.key] = new City(scene, isl, world);
  }
  return {
    home: byKey.home,
    enemy: byKey.enemy,
    all: Object.values(byKey),
    update(dt, t, dayFactor) { for (const c of this.all) c.update(dt, t, dayFactor); },
    nearestKeyTo(x, z, side) {
      const c = side === 'enemy' ? this.enemy : this.home;
      return c.nearestKey(x, z);
    },
  };
}
