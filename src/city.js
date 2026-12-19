// شهرها — جزئیات بالا: آسمان‌خراش، مسکونی، صنعتی، فرودگاه، بندر، سد
import * as THREE from 'three';
import { FACILITY_DEFS } from './config.js';
import { heightAt, slopeAt, islandAt, FLAT_ZONES, ISLANDS, onPlayerIsland } from './world.js';
import { makeApartment, makeGovernmentBuilding, makeMilitaryBase, makeTerminal, makeControlTower, makeHangar, makeFighterJet } from './models.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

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

/* کمکی‌های محلی */
const mbox = (w, h, d, x = 0, y = 0, z = 0) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g; };
const mcyl = (rt, rb, h, seg, x = 0, y = 0, z = 0) => { const g = new THREE.CylinderGeometry(rt, rb, h, seg); g.translate(x, y, z); return g; };
const mmerge = (list) => mergeGeometries(list.filter(Boolean).map(g => (g.index ? g.toNonIndexed() : g)), false);

/* ویلا: بدنه + پیش‌باند + منبع آب */
function makeVilla(variant = 0) {
  const g = new THREE.Group();
  const cols = [0xe6ddcd, 0xd9cfc0, 0xcdd6d2];
  const m = new THREE.MeshStandardMaterial({ color: cols[variant % 3], roughness: 0.9 });
  const mGlass = new THREE.MeshStandardMaterial({ color: 0x274257, roughness: 0.15, metalness: 0.75, emissive: 0xffd98a, emissiveIntensity: 0 });
  const W = 46 + (variant % 3) * 8, D = 36, H = 24 + (variant % 2) * 8;
  const body = new THREE.Mesh(mmerge([
    mbox(W, H, D, 0, H / 2, 0),
    mbox(W + 3, 2.4, D + 3, 0, H + 1.2, 0),
    mbox(2, 5, D, W / 2, H + 3.6, 0),
    mbox(W, 5, 2, 0, H + 3.6, -D / 2),
    mcyl(4, 4, 7, 10, -W / 4, H + 5.5, -D / 5),
    mbox(6, 4.5, 5, W / 4, H + 4.2, D / 5),
  ]), m);
  body.castShadow = true;
  g.add(body);
  const wins = new THREE.Mesh(mmerge([
    mbox(W - 8, 7, 1.4, 0, 7, D / 2 + 0.5),
    mbox(W - 8, 7, 1.4, 0, 7, -D / 2 - 0.5),
    mbox(1.4, 7, D - 10, W / 2 + 0.5, 7, 0),
    mbox(1.4, 7, D - 10, -W / 2 - 0.5, 7, 0),
    mbox(10, 9, 1.4, 0, H - 6, D / 2 + 0.5),
  ]), mGlass);
  wins.name = 'windows';
  g.add(wins);
  g.userData.windowMat = mGlass;
  g.userData.w = W; g.userData.d = D; g.userData.h = H + 8;
  return g;
}

/* کارخانه: بدنه + دودک‌های راه‌راهی + لوله */
function makeFactoryModel(w, d, h) {
  const g = new THREE.Group();
  const m = new THREE.MeshStandardMaterial({ color: 0x9aa2ab, roughness: 0.85, metalness: 0.2 });
  const mDark = new THREE.MeshStandardMaterial({ color: 0x5c626a, roughness: 0.8 });
  const mRed = new THREE.MeshStandardMaterial({ color: 0xc23b2b, roughness: 0.8 });
  const mWhite = new THREE.MeshStandardMaterial({ color: 0xdfe3e6, roughness: 0.85 });
  const body = new THREE.Mesh(mmerge([
    mbox(w, h, d, 0, h / 2, 0),
    mbox(w + 4, 3, d + 4, 0, h + 1.5, 0),
    mbox(w * 0.4, h * 0.6, d * 0.5, w * 0.3, h * 0.3, -d * 0.2),
    mcyl(4, 5, 10, 10, -w * 0.3, h + 6, d * 0.25),
  ]), m);
  body.castShadow = true;
  g.add(body);
  // دودک راه‌راهی قرمز/سفید
  const ch = new THREE.Group();
  for (let i = 0; i < 5; i++) {
    const seg = new THREE.Mesh(mcyl(6.5 - i * 0.4, 7 - i * 0.4, 14, 10), i % 2 ? mWhite : mRed);
    seg.position.y = 7 + i * 14;
    ch.add(seg);
  }
  ch.position.set(-w * 0.34, 0, -d * 0.3);
  g.add(ch);
  // لوله‌ها
  const pipe = new THREE.Mesh(mmerge([
    mcyl(2.4, 2.4, w * 0.8, 8, 0, h + 8, 0),
    mbox(4, h * 0.7, 4, w * 0.36, h * 0.35, 0),
  ]), mDark);
  pipe.rotation.z = Math.PI / 2;
  pipe.position.set(0, 0, d * 0.34);
  g.add(pipe);
  g.userData.w = w; g.userData.d = d; g.userData.h = h + 14;
  return g;
}

/* آسمان‌خراش با عقب‌نشینی و آنتن */
function makeSkyscraperModel(w, d, h, variant = 0) {
  const g = new THREE.Group();
  const tones = [0xb9c2cb, 0xa8b4bf, 0xc7c2b6, 0x9fa9b8];
  const mBody = new THREE.MeshStandardMaterial({ color: tones[variant % 4], roughness: 0.65, metalness: 0.25 });
  const mGlass = new THREE.MeshStandardMaterial({ color: 0x1e3a4f, roughness: 0.12, metalness: 0.85, emissive: 0xffd98a, emissiveIntensity: 0 });
  const parts = [];
  const t1 = h * 0.6, t2 = h * 0.85;
  parts.push(mbox(w, t1, d, 0, t1 / 2, 0));
  parts.push(mbox(w * 0.82, t2 - t1, d * 0.82, 0, t1 + (t2 - t1) / 2, 0));
  parts.push(mbox(w * 0.6, h - t2, d * 0.6, 0, t2 + (h - t2) / 2, 0));
  parts.push(mbox(w * 0.66, 3, d * 0.66, 0, h + 1.5, 0));
  const body = new THREE.Mesh(mmerge(parts), mBody);
  body.castShadow = true;
  g.add(body);
  // آنتن
  const ant = new THREE.Mesh(mmerge([
    mcyl(0.7, 1.2, h * 0.2, 6, 0, h * 0.1, 0),
    mbox(h * 0.1, 1, 1, 0, h * 0.16, 0),
  ]), mBody);
  ant.position.y = h;
  g.add(ant);
  // نوار شیشه‌ای عمودی (چهار جبهه)
  const wins = new THREE.Mesh(mmerge([
    mbox(w * 0.7, h * 0.9, 1.6, 0, h * 0.47, d / 2 + 0.9),
    mbox(w * 0.7, h * 0.9, 1.6, 0, h * 0.47, -d / 2 - 0.9),
    mbox(1.6, h * 0.9, d * 0.7, w / 2 + 0.9, h * 0.47, 0),
    mbox(1.6, h * 0.9, d * 0.7, -w / 2 - 0.9, h * 0.47, 0),
  ]), mGlass);
  wins.name = 'windows';
  g.add(wins);
  g.userData.windowMat = mGlass;
  g.userData.w = w; g.userData.d = d; g.userData.h = h + h * 0.2;
  return g;
}

export class City {
  constructor(scene, isl, world) {
    this.scene = scene;
    this.isl = isl;               // {key, side, cx, cz, r, h}
    this.side = isl.side;
    this.zones = FLAT_ZONES.filter(z => z.isl === isl.key);
    this.buildings = [];
    this.facs = [];
    this.smokes = [];
    this.ships = [];
    this.windowMats = [];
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
    this.buildBase();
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

  /* قرار دادن مدل کامل به‌عنوان ساختمان */
  addModel(x, z, model, opts = {}) {
    if (!this.flatOk(x, z)) return null;
    const y = heightAt(x, z);
    model.position.set(x, y - 4, z);
    this.group.add(model);
    // نور پنجره‌ها
    const wm = model.userData.windowMat || (model.getObjectByName('windows') || {}).material;
    if (wm && !this.windowMats.includes(wm)) this.windowMats.push(wm);
    const b = {
      mesh: model, x, z, y,
      w: opts.w || model.userData.w || 60,
      d: opts.d || model.userData.d || 50,
      h: opts.h || model.userData.h || 60,
      hp: opts.hp ?? Math.round(80 + (opts.h || 60) * 0.6),
      maxHp: 0, side: this.side,
      key: !!opts.key,
      type: opts.type || 'building',
      name: opts.name || 'ساختمان',
      alive: true, isKey: !!opts.key,
      district: opts.district || '',
    };
    b.maxHp = b.hp;
    this.buildings.push(b);
    return b;
  }

  /* ---------- فرودگاه ---------- */
  buildAirport() {
    const zone = this.zoneByName(3);
    if (!zone) return;
    const x0 = zone.x, z0 = zone.z;
    const RL = 2300, RW = 74;                 // طول/عرض باند
    const yC = heightAt(x0, z0);
    const padTop = yC + 18;                   // سطح سکو (روی خاکریز)
    const mAsphalt = new THREE.MeshStandardMaterial({ color: 0x33363a, roughness: 0.96 });
    const mConcrete = new THREE.MeshStandardMaterial({ color: 0x8d9093, roughness: 0.95 });
    const mPaint = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.7, emissive: 0xffffff, emissiveIntensity: 0.06 });

    // سکوی بتنی بزرگ (تا انتهای باند در شیب فرو نرود)
    const slab = new THREE.Mesh(new THREE.BoxGeometry(RW + 26, 150, RL + 200), mConcrete);
    slab.position.set(x0, padTop - 75, z0);
    slab.receiveShadow = true;
    this.group.add(slab);

    // سطح باند
    const rwy = new THREE.Mesh(new THREE.BoxGeometry(RW, 5, RL), mAsphalt);
    rwy.position.set(x0, padTop + 2.5, z0);
    rwy.receiveShadow = true;
    this.group.add(rwy);

    // نوارهای فرود — تکسچر واقعی runway_tex
    const mark = new THREE.Mesh(new THREE.PlaneGeometry(RW - 6, RL - 24),
      new THREE.MeshStandardMaterial({ color: 0x9a9ea1, roughness: 0.92 }));
    mark.rotation.x = -Math.PI / 2;
    mark.position.set(x0, padTop + 5.4, z0);
    this.group.add(mark);
    new THREE.TextureLoader().load('./textures/runway_tex.png', (tx) => {
      tx.colorSpace = THREE.SRGBColorSpace;
      tx.anisotropy = 8;
      mark.material.map = tx;
      mark.material.color.setHex(0xffffff);
      mark.material.needsUpdate = true;
    }, undefined, () => {});

    // مرکز خط‌چین وسط باند
    for (let i = -8; i <= 8; i++) {
      const dash = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.6, 56), mPaint);
      dash.position.set(x0, padTop + 5.6, z0 + i * 130);
      this.group.add(dash);
    }
    // چراغ‌های لبه باند
    const mLightY = new THREE.MeshStandardMaterial({ color: 0xfff2b0, emissive: 0xffe9a0, emissiveIntensity: 1.6 });
    const mLightR = new THREE.MeshStandardMaterial({ color: 0xff8a7a, emissive: 0xff5040, emissiveIntensity: 1.4 });
    for (let i = -7; i <= 7; i++) {
      for (const sx of [-RW / 2 - 5, RW / 2 + 5]) {
        const lm = new THREE.Mesh(new THREE.SphereGeometry(2.6, 6, 5), i % 3 === 0 ? mLightR : mLightY);
        lm.position.set(x0 + sx, padTop + 6, z0 + i * 150);
        this.group.add(lm);
      }
    }
    // چراغ‌های مسیر نزدیک (approach) از انتهای باند
    for (let i = 1; i <= 8; i++) {
      const lm = new THREE.Mesh(new THREE.SphereGeometry(3, 6, 5), mLightY);
      lm.position.set(x0, padTop + 4, z0 - RL / 2 - 80 - i * 70);
      this.group.add(lm);
    }

    // تاکسی‌وی موازی + شاخه‌ها
    const twy = new THREE.Mesh(new THREE.BoxGeometry(66, 150, RL * 0.84), mAsphalt);
    twy.position.set(x0 + 185, padTop - 75, z0);
    this.group.add(twy);
    const twyTop = new THREE.Mesh(new THREE.BoxGeometry(66, 4, RL * 0.84), mAsphalt);
    twyTop.position.set(x0 + 185, padTop + 2, z0);
    this.group.add(twyTop);
    for (const cz of [-820, 0, 820]) {
      const conn = new THREE.Mesh(new THREE.BoxGeometry(185, 4, 60), mAsphalt);
      conn.position.set(x0 + 92, padTop + 2, z0 + cz);
      this.group.add(conn);
    }

    // اپرون (محوطه پارک)
    const apron = new THREE.Mesh(new THREE.BoxGeometry(560, 150, 420), mConcrete);
    apron.position.set(x0 + 470, padTop - 74, z0 + 260);
    this.group.add(apron);
    const apronTop = new THREE.Mesh(new THREE.BoxGeometry(560, 4, 420), mAsphalt);
    apronTop.position.set(x0 + 470, padTop + 2, z0 + 260);
    this.group.add(apronTop);

    // ترمینال مسافری
    const term = makeTerminal();
    term.position.set(x0 + 560, padTop + 4, z0 - 60);
    term.rotation.y = -Math.PI / 2;
    this.group.add(term);
    const wm = term.getObjectByName('windows');
    if (wm && !this.windowMats.includes(wm.material)) this.windowMats.push(wm.material);

    // برج مراقبت
    const tw = makeControlTower();
    tw.position.set(x0 + 330, padTop + 4, z0 + 560);
    this.group.add(tw);
    const twWin = tw.getObjectByName('windows');
    if (twWin && !this.windowMats.includes(twWin.material)) this.windowMats.push(twWin.material);

    // آشیانه‌های هواپیما
    for (let i = 0; i < 3; i++) {
      const hg = makeHangar(150, 110);
      hg.position.set(x0 + 320, padTop + 4, z0 - 420 - i * 210);
      hg.rotation.y = Math.PI / 2;
      this.group.add(hg);
    }

    // جنگنده‌های پارک‌شده
    for (let i = 0; i < 3; i++) {
      const jet = makeFighterJet(i % 2 ? 'enemy' : 'player');
      jet.position.set(x0 + 420 + i * 95, padTop + 10, z0 + 220 + (i % 2) * 90);
      jet.rotation.y = Math.PI + (Math.random() - 0.5) * 0.5;
      jet.userData.gear.visible = true;
      this.group.add(jet);
    }

    // بادسنج
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.6, 22, 6),
      new THREE.MeshStandardMaterial({ color: 0xcfd4d8, roughness: 0.7 }));
    pole.position.set(x0 - RW / 2 - 30, padTop + 11, z0 + RL / 2 - 200);
    this.group.add(pole);
    const sock = new THREE.Mesh(new THREE.ConeGeometry(4, 16, 8, 1, true),
      new THREE.MeshStandardMaterial({ color: 0xff8c3a, roughness: 0.9, side: THREE.DoubleSide }));
    sock.rotation.z = Math.PI / 2;
    sock.position.set(x0 - RW / 2 - 22, padTop + 20, z0 + RL / 2 - 200);
    this.group.add(sock);

    // وضعیت باند (پرواز)
    this.runway = { x: x0, z: z0, y: padTop + 6, dir: new THREE.Vector3(0, 0, 1) };
    this.airport = { x: x0, z: z0, padY: padTop, runway: this.runway };

    // ثبت ترمینال به‌عنوان هدف کلیدی فرودگاه
    const b = {
      mesh: term, x: x0 + 560, z: z0 - 60, y: padTop,
      w: 170, d: 62, h: 32, hp: 480, maxHp: 480, side: this.side,
      key: true, type: 'airport', name: 'فرودگاه بین‌المللی', alive: true, isKey: true, district: 'هوایی',
    };
    this.buildings.push(b);
    this.facs.push({ x: x0, z: z0, kind: 'airport', key: true, side: this.side, radius: 420 });
  }

  /* ---------- پایگاه نظامی ---------- */
  buildBase() {
    const zone = this.zoneByName(4);
    if (!zone) return;
    const x = zone.x, z = zone.z;
    const y = heightAt(x, z);
    const g = makeMilitaryBase(660, 500);
    g.position.set(x, y - 6, z);
    g.rotation.y = Math.random() * Math.PI * 0.5;
    this.group.add(g);
    const b = {
      mesh: g, x, z, y,
      w: 700, d: 540, h: 95, hp: 750, maxHp: 750, side: this.side,
      key: true, type: 'base', name: 'پایگاه نظامی', alive: true, isKey: true, district: 'نظامی',
    };
    this.buildings.push(b);
    this.facs.push({ x, z, kind: 'base', key: true, side: this.side, radius: 380 });
  }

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
    let ni = 0, govN = 0;
    const grid = 6;
    for (let gx = 0; gx < grid; gx++) {
      for (let gz = 0; gz < grid; gz++) {
        const x = fz.x + (gx - grid / 2) * (fz.r * 0.30) + (Math.random() - 0.5) * 70;
        const z = fz.z + (gz - grid / 2) * (fz.r * 0.30) + (Math.random() - 0.5) * 70;
        const dc = Math.hypot(x - fz.x, z - fz.z) / fz.r;
        const govSpot = govN < 3 && ((gx === 1 && gz === 1) || (gx === grid - 2 && gz === 1) || (gx === 1 && gz === grid - 2));
        if (!govSpot && (dc > 0.95 || !this.flatOk(x, z))) continue;
        const isKey = (gx === Math.floor(grid / 2) && gz === Math.floor(grid / 2)) || (ni < 8 && Math.random() < 0.5);
        const h = Math.round(90 + (1 - dc) * (140 + Math.random() * 320));
        const w = 46 + Math.random() * 60, d = 46 + Math.random() * 60;
        if (govSpot) {
          // ساختمان دولتی ستون‌دار — جستجو برای زمین نسبتاً هموار
          govN++;
          let px = x, pz = z;
          for (let ring = 1; ring <= 7; ring++) {
            if (islandAt(px, pz) && slopeAt(px, pz) < 0.55) break;
            const a = ring * 1.7;
            px = x + Math.cos(a) * ring * 85;
            pz = z + Math.sin(a) * ring * 85;
          }
          if (islandAt(px, pz)) {
            this.addModel(px, pz, makeGovernmentBuilding(), {
              w: 130, d: 90, h: 95, key: false, type: 'gov',
              name: 'ساختمان دولتی', district: 'دولتی', hp: 430,
            });
          }
        } else if (!isKey && Math.random() < 0.42) {
          // آپارتمان بلند با بالکون
          const floors = 6 + Math.floor(Math.random() * 8);
          this.addModel(x, z, makeApartment(floors, Math.floor(Math.random() * 3)), {
            w: 56, d: 46, h: floors * 10 + 20, type: 'building',
            name: 'برج مسکونی', district: 'مرکز شهر', hp: Math.round(90 + floors * 9),
          });
        } else if (!isKey && Math.random() < 0.6) {
          // آسمان‌خراش با پیش‌نشینی و آنتن
          this.addModel(x, z, makeSkyscraperModel(w, d, h, Math.floor(Math.random() * 4)), {
            w, d, h: h * 1.2, type: 'skyscraper', name: 'آسمان‌خراش',
            district: 'مرکز شهر', hp: Math.round(120 + h * 0.5),
          });
        } else {
          this.addBuilding(x, z, w, d, h, {
            key: isKey, type: 'skyscraper',
            name: isKey ? (names[ni++ % names.length]) : 'ساختمان مرکز شهر',
            beacon: h > 300, district: 'مرکز شهر',
          });
        }
      }
    }
  }

  /* ---------- مسکونی ---------- */
  buildResidential() {
    const isl = this.isl;
    const placed = [];
    for (let i = 0; i < 560; i++) {
      const a = Math.random() * Math.PI * 2;
      const rr = isl.r * (0.16 + Math.random() * 0.5);
      const x = isl.cx + Math.cos(a) * rr + (Math.random() - 0.5) * 700;
      const z = isl.cz + Math.sin(a) * rr + (Math.random() - 0.5) * 700;
      if (!this.flatOk(x, z)) continue;
      let bad = false;
      for (const q of placed) if (Math.abs(q[0] - x) < 74 && Math.abs(q[1] - z) < 64) { bad = true; break; }
      if (bad) continue;
      placed.push([x, z]);
      const isKey = Math.random() < 0.1;
      if (isKey) {
        const floors = 7 + Math.floor(Math.random() * 7);
        this.addModel(x, z, makeApartment(floors, Math.floor(Math.random() * 3)), {
          w: 56, d: 46, h: floors * 10 + 20, key: true, type: 'house',
          name: 'برج مسکونی', district: 'مسکونی', hp: Math.round(110 + floors * 9),
        });
      } else {
        const floors = 2 + Math.floor(Math.random() * 5);
        this.addModel(x, z, makeApartment(floors, Math.floor(Math.random() * 3)), {
          w: 54, d: 44, h: floors * 10 + 18, type: 'house',
          name: floors > 4 ? 'آپارتمان محله' : 'خانه مسکونی',
          district: 'مسکونی', hp: Math.round(70 + floors * 8),
        });
      }
    }
  }

  /* ---------- صنعتی ---------- */
  buildIndustrialZone() {
    const fz = this.zoneByName(2);
    if (!fz) return;
    const placed = [];
    for (let i = 0; i < 70; i++) {
      const x = fz.x + (Math.random() - 0.5) * fz.r * 1.6;
      const z = fz.z + (Math.random() - 0.5) * fz.r * 1.6;
      if (!this.flatOk(x, z)) continue;
      let bad = false;
      for (const q of placed) if (Math.abs(q[0] - x) < 140 && Math.abs(q[1] - z) < 120) { bad = true; break; }
      if (bad) continue;
      placed.push([x, z]);
      const isKey = Math.random() < 0.3;
      const w = (isKey ? 110 : 70) + Math.random() * 70, d = 60 + Math.random() * 60;
      const h = 30 + Math.random() * 30;
      const b = this.addModel(x, z, makeFactoryModel(w, d, h), {
        w, d, h: h + 20, key: isKey, type: 'factory',
        name: isKey ? 'کارخانه بزرگ' : 'کارخانه', district: 'صنعتی', hp: isKey ? 320 : 160,
      });
      if (b && Math.random() < 0.5) this.addSmoke(x, z, b.y + b.h, 0.8);
    }
  }

  /* ---------- ویلاها ---------- */
  buildVillas() {
    const isl = this.isl;
    const placed = [];
    for (let i = 0; i < 260; i++) {
      const a = Math.random() * Math.PI * 2;
      const rr = isl.r * (0.5 + Math.random() * 0.34);
      const x = isl.cx + Math.cos(a) * rr, z = isl.cz + Math.sin(a) * rr;
      if (!this.flatOk(x, z)) continue;
      let bad = false;
      for (const q of placed) if (Math.abs(q[0] - x) < 66 && Math.abs(q[1] - z) < 58) { bad = true; break; }
      if (bad) continue;
      placed.push([x, z]);
      const m = makeVilla(Math.floor(Math.random() * 3));
      this.addModel(x, z, m, {
        w: m.userData.w, d: m.userData.d, h: m.userData.h,
        type: 'villa', name: 'ویلا', district: 'حومه', hp: 130,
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
    const gl = 0.05 + 0.8 * night;
    for (const wm of this.windowMats) if (wm) wm.emissiveIntensity = gl;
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
