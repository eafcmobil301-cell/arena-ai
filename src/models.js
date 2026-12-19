// مدل‌های واقع‌گرایانه — بر اساس عکس‌های مرجع (TEL، سیلو، MQ-9، F-35، فرودگاه، آپارتمان، پایگاه)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ───────── کمکی‌ها ───────── */
const box = (w, h, d, x = 0, y = 0, z = 0) => {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
};
const cyl = (rt, rb, h, seg, x = 0, y = 0, z = 0, rx = 0, rz = 0) => {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
};
/* بازیابی ارجاعات userData بعد از clone (clone ارجاعات را از دست می‌دهد) */
function hydrate(g) {
  g.userData = {};
  for (const n of ['glow', 'gear', 'prop', 'flag', 'windows', 'canister', 'radar']) {
    const o = g.getObjectByName(n);
    if (o) g.userData[n] = o;
  }
  if (g.userData.windows) g.userData.windowMat = g.userData.windows.material;
  return g;
}

const merge = (list) => {
  // یکدست‌سازی index برای جلوگیری از خطای سازگاری
  const geos = list.filter(Boolean).map(g => (g.index ? g.toNonIndexed() : g));
  return mergeGeometries(geos, false);
};
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.15, ...o });

/* بال ذوزنقی (برای جنگنده/پهپاد) */
function wingGeo(span, rootChord, tipChord, sweep, thick = 1.6) {
  const s = new THREE.Shape();
  s.moveTo(0, rootChord / 2);
  s.lineTo(0, -rootChord / 2);
  s.lineTo(span, -tipChord / 2 - sweep);
  s.lineTo(span, tipChord / 2 - sweep);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false });
  g.translate(0, 0, -thick / 2);
  return g;
}

/* ───────── جنگنده (الگوی F-35: بدنه منشوری، بال‌های ذوزنقه، دو بالهٔ کج، نازل تک) ───────── */
const _fighterCache = {};
export function makeFighterJet(side = 'player') {
  if (_fighterCache[side]) return hydrate(_fighterCache[side].clone());
  const g = new THREE.Group();
  const bodyCol = side === 'player' ? 0x8b939c : 0x8a8178;
  const accent = side === 'player' ? 0x3d6fa8 : 0xa83d3d;
  const mBody = mat(bodyCol, { roughness: 0.55, metalness: 0.35 });
  const mDark = mat(0x2a2e33, { roughness: 0.4, metalness: 0.5 });
  const mGlass = mat(0x14283c, { roughness: 0.1, metalness: 0.85, emissive: 0x0a1a2a, emissiveIntensity: 0.4 });

  const parts = [];
  // بدنه مرکزی — استوانه شش‌ضلعی کمی تخت (بدنهٔ استیلت)
  const fus = new THREE.CylinderGeometry(7.5, 10, 78, 6);
  fus.rotateX(Math.PI / 2);
  fus.scale(1.25, 0.78, 1);
  parts.push(fus);
  // دماغهٔ تیز با لبه‌های برش‌خورده (chines)
  const nose = new THREE.ConeGeometry(7.5, 34, 6);
  nose.rotateX(Math.PI / 2);
  nose.scale(1.3, 0.62, 1);
  nose.translate(0, 0, 56);
  parts.push(nose);
  // لبه‌های جانبی (chines) تا دماغه
  for (const sx of [-1, 1]) {
    const chine = box(3.4, 1.4, 62, sx * 10.5, -0.5, 14);
    parts.push(chine);
  }
  // ورودی‌های هوا (کانارد جانبی تیره)
  for (const sx of [-1, 1]) parts.push(box(7, 7.5, 22, sx * 9.5, -1.5, -4));
  // بال‌های ذوزنقه‌ای
  const wR = wingGeo(38, 30, 10, 12, 2.2);           // راست
  wR.rotateX(-Math.PI / 2); wR.rotateY(0);           // در صفحه افقی
  wR.translate(7, -1, 4);
  parts.push(wR);
  const wL = wR.clone();
  wL.scale(-1, 1, 1);
  parts.push(wL);
  // باله‌های عمودی کج‌شده (دو تیغهٔ canted)
  for (const sx of [-1, 1]) {
    const fin = box(1.8, 17, 16, sx * 7, 9, -30);
    fin.rotateZ(sx * -0.42);
    parts.push(fin);
  }
  // سطوح افقی دُم
  for (const sx of [-1, 1]) {
    const st = wingGeo(14, 14, 6, 6, 1.6);
    st.rotateX(-Math.PI / 2);
    st.translate(sx * 4, 0, -32);
    if (sx < 0) st.scale(-1, 1, 1);
    parts.push(st);
  }
  const bodyGeo = merge(parts);
  const body = new THREE.Mesh(bodyGeo, mBody);
  body.castShadow = true;
  g.add(body);

  // کانوپی (شیشهٔ تیره)
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(6.4, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), mGlass);
  canopy.scale.set(0.9, 0.75, 2.1);
  canopy.position.set(0, 5.2, 16);
  g.add(canopy);

  // نازل موتور (حلقه + هستهٔ داغ)
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(6.4, 7.6, 9, 14, 1, true), mDark);
  nozzle.rotation.x = Math.PI / 2;
  nozzle.position.z = -42;
  g.add(nozzle);
  const glow = new THREE.Mesh(new THREE.CircleGeometry(5.6, 16),
    new THREE.MeshBasicMaterial({ color: 0xffa040 }));
  glow.position.z = -46.5;
  glow.rotation.y = Math.PI;
  g.add(glow);

  // چرخ فرود (قابل مخفی‌سازی)
  const gear = new THREE.Group();
  const mTire = mat(0x17181a, { roughness: 0.95, metalness: 0 });
  for (const [x, z] of [[0, 26], [-9, -6], [9, -6]]) {
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 7, 6), mDark);
    strut.position.set(x, -8, z);
    gear.add(strut);
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 2.4, 10), mTire);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(x, -12, z);
    gear.add(wheel);
  }
  g.add(gear);

  // نشان و رنگ‌آمیزی
  const stripe = new THREE.Mesh(box(24, 0.6, 3, 0, 4.4, -8),
    new THREE.MeshStandardMaterial({ color: accent, roughness: 0.6 }));
  g.add(stripe);

  glow.name = 'glow';
  gear.name = 'gear';
  g.userData.glow = glow;
  g.userData.gear = gear;
  _fighterCache[side] = g;
  return hydrate(g.clone());
}

/* ───────── پهپاد MQ-9 ریپر (بال بلند، دُم V، ملخ عقب، توپ دوربین) ───────── */
let _reaperProto = null;
export function makeReaperDrone() {
  if (_reaperProto) return hydrate(_reaperProto.clone());
  const g = new THREE.Group();
  const mGray = mat(0x9aa1a8, { roughness: 0.6, metalness: 0.25 });
  const mDark = mat(0x30343a, { roughness: 0.5 });
  const parts = [];
  // بدنهٔ کشیده با دماغهٔ برآمده
  const fus = new THREE.CylinderGeometry(3.4, 4.6, 58, 10);
  fus.rotateX(Math.PI / 2);
  fus.scale(1, 1.15, 1);
  parts.push(fus);
  const hump = new THREE.SphereGeometry(5.2, 12, 8);
  hump.scale(1, 0.8, 1.7);
  hump.translate(0, 3.4, 16);   // برآمدگی مخابراتی جلو
  parts.push(hump);
  const noseBall = new THREE.SphereGeometry(3.4, 10, 8); // دماغه
  noseBall.translate(0, 0, 32);
  parts.push(noseBall);
  // بال‌های خیلی بلند با اندکی افت (آنهدایدرال)
  for (const sx of [-1, 1]) {
    const w = wingGeo(64, 12, 7, 4, 1.4);
    w.rotateX(-Math.PI / 2);
    w.translate(sx * 3, -1, 4);
    if (sx < 0) w.scale(-1, 1, 1);
    w.rotateZ(sx * 0.05);
    parts.push(w);
  }
  // دُم V (دو تیغهٔ کج)
  for (const sx of [-1, 1]) {
    const fin = box(1.4, 14, 12, sx * 5, 6, -26);
    fin.rotateZ(sx * -0.62);
    parts.push(fin);
  }
  // سطح افقی کوچک وسط
  parts.push(box(16, 1.2, 7, 0, 1, -24));
  const geo = merge(parts);
  const body = new THREE.Mesh(geo, mGray);
  body.castShadow = true;
  g.add(body);
  // توپ دوربین زیر دماغه
  const ball = new THREE.Mesh(new THREE.SphereGeometry(3.6, 12, 10), mDark);
  ball.position.set(0, -4.4, 24);
  g.add(ball);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(1.5, 12), mat(0x0a1420, { roughness: 0.05, metalness: 0.9 }));
  lens.position.set(0, -5.2, 26.6);
  lens.rotation.x = -0.9;
  g.add(lens);
  // ملخ عقب (دو تیغه + دیسک)
  const prop = new THREE.Group();
  prop.add(new THREE.Mesh(new THREE.CircleGeometry(9, 18),
    new THREE.MeshBasicMaterial({ color: 0x1c1e22, transparent: true, opacity: 0.35, side: THREE.DoubleSide })));
  for (let i = 0; i < 3; i++) {
    const bl = new THREE.Mesh(box(1.6, 17, 0.8), mDark);
    bl.rotation.z = (i / 3) * Math.PI * 2;
    prop.add(bl);
  }
  prop.position.z = -31;
  prop.name = 'prop';
  g.add(prop);
  g.userData.prop = prop;
  // چراغ‌های ناوبری
  const nav = new THREE.Mesh(new THREE.SphereGeometry(1.2, 8, 6),
    new THREE.MeshBasicMaterial({ color: side0nav() }));
  nav.position.set(66, -1, 4);
  g.add(nav);
  _reaperProto = g;
  return hydrate(g.clone());
}
function side0nav() { return 0x30ff60; }

/* ───────── پهپاد انتحاری (الگوی شاهد: بال مثلثی، بدنهٔ باریک) ───────── */
let _shahedProto = null;
export function makeKamikazeDrone() {
  if (_shahedProto) return hydrate(_shahedProto.clone());
  const g = new THREE.Group();
  const mBody = mat(0xb9bec4, { roughness: 0.65, metalness: 0.2 });
  const parts = [];
  // بدنهٔ لوله‌ای کوچک
  const fus = new THREE.CylinderGeometry(2.6, 3.4, 34, 8);
  fus.rotateX(Math.PI / 2);
  parts.push(fus);
  const nose = new THREE.ConeGeometry(2.6, 10, 8);
  nose.rotateX(Math.PI / 2);
  nose.translate(0, 0, 22);
  parts.push(nose);
  // بال مثلثی بزرگ (دلتا)
  const tri = new THREE.Shape();
  tri.moveTo(0, 14); tri.lineTo(0, -14); tri.lineTo(-46, -30); tri.lineTo(-46, 30);
  tri.closePath();
  const delta = new THREE.ExtrudeGeometry(tri, { depth: 1.6, bevelEnabled: false });
  delta.rotateX(-Math.PI / 2);
  delta.translate(0, -1, -8);
  parts.push(delta);
  // بالهٔ عمودی کوچک
  parts.push(box(1.4, 10, 9, 0, 6, -16));
  const body = new THREE.Mesh(merge(parts), mBody);
  body.castShadow = true;
  g.add(body);
  // ملخ عقب
  const prop = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const bl = new THREE.Mesh(box(1.2, 12, 0.6), mat(0x33363a));
    bl.rotation.z = (i / 3) * Math.PI * 2;
    prop.add(bl);
  }
  prop.position.z = -19;
  prop.name = 'prop';
  g.add(prop);
  g.userData.prop = prop;
  _shahedProto = g;
  return hydrate(g.clone());
}

/* ───────── پرتابگر متحرک TEL (الگوی تپول: کامیون چندمحوره + کانتر بزرگ) ───────── */
export function makeLauncherTEL() {
  const g = new THREE.Group();
  const mOlive = mat(0x4a5340, { roughness: 0.8, metalness: 0.15 });
  const mDark = mat(0x2c302a, { roughness: 0.85 });
  const mTire = mat(0x141517, { roughness: 0.98, metalness: 0 });
  const mTube = mat(0x59634d, { roughness: 0.6, metalness: 0.35 });

  // شاسی بلند
  const chassis = new THREE.Mesh(merge([
    box(20, 7, 96, 0, 12, 0),            // بدنهٔ اصلی
    box(22, 12, 20, 0, 17, 38),          // کابین جلو
    box(16, 5, 30, 0, 8, -30),           // سکوی عقب
  ]), mOlive);
  chassis.castShadow = true;
  g.add(chassis);
  // شیشهٔ کابین
  const win = new THREE.Mesh(box(18, 5, 1.4, 0, 19, 47.6), mat(0x183042, { roughness: 0.15, metalness: 0.7 }));
  g.add(win);
  // ۸ محور چرخ (۱۶ چرخ)
  const wheelGeo = new THREE.CylinderGeometry(7, 7, 5.4, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheels = new THREE.InstancedMesh(wheelGeo, mTire, 16);
  const mtx = new THREE.Matrix4();
  let wi = 0;
  for (let a = 0; a < 8; a++) {
    const z = -40 + a * 11;
    for (const sx of [-1, 1]) {
      mtx.makeTranslation(sx * 11.5, 7, z);
      wheels.setMatrixAt(wi++, mtx);
    }
  }
  wheels.instanceMatrix.needsUpdate = true;
  wheels.castShadow = true;
  g.add(wheels);
  // کانتر موشک بزرگ افقی (قابل برافراشتن)
  const cradle = new THREE.Group();
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(9.5, 9.5, 86, 16), mTube);
  tube.rotation.x = Math.PI / 2;
  tube.position.y = 0;
  cradle.add(tube);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(9.5, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), mTube);
  cap.rotation.x = Math.PI / 2;
  cap.position.z = 43;
  cradle.add(cap);
  // حلقه‌های تقویت
  for (let i = -3; i <= 3; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(9.8, 0.9, 6, 18), mDark);
    ring.position.z = i * 12;
    cradle.add(ring);
  }
  cradle.position.set(0, 27, -6);
  cradle.name = 'canister';
  g.add(cradle);
  // بازوهای هیدرولیک
  for (const sx of [-1, 1]) {
    const arm = new THREE.Mesh(box(2.4, 16, 2.4, sx * 7, 20, -40), mDark);
    g.add(arm);
  }
  // چراغ‌های هشدار
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(2, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xff3020 }));
  beacon.position.set(0, 25, 46);
  g.add(beacon);

  // عملکرد برافراشتن کانتر: k∈[0,1]
  g.userData.erect = (k) => {
    cradle.rotation.x = -k * (Math.PI / 2 - 0.12);   // افقی → عمودی تقریبی
    beacon.material.color.setHex(k > 0.5 && Math.random() > 0.5 ? 0xff3020 : 0x601010);
  };
  g.userData.canister = cradle;
  return g;
}

/* ───────── سام‌تل (سیستم S-400: کامیون + ۴ کانتر + رادار چرخان) ───────── */
export function makeSAMTEL() {
  const g = new THREE.Group();
  const mOlive = mat(0x46503f, { roughness: 0.8 });
  const mDark = mat(0x272b26, { roughness: 0.85 });
  const mTire = mat(0x141517, { roughness: 0.98, metalness: 0 });
  // شاسی
  const chassis = new THREE.Mesh(merge([
    box(19, 6, 64, 0, 11, 0),
    box(20, 11, 16, 0, 16, 26),
  ]), mOlive);
  chassis.castShadow = true;
  g.add(chassis);
  // چرخ‌ها
  const wg = new THREE.CylinderGeometry(6.2, 6.2, 5, 14);
  wg.rotateZ(Math.PI / 2);
  const wheels = new THREE.InstancedMesh(wg, mTire, 12);
  const m4 = new THREE.Matrix4();
  let wi = 0;
  for (let a = 0; a < 6; a++) for (const sx of [-1, 1]) {
    m4.makeTranslation(sx * 10.5, 6.5, -26 + a * 10.5);
    wheels.setMatrixAt(wi++, m4);
  }
  wheels.instanceMatrix.needsUpdate = true;
  g.add(wheels);
  // بستر پرتاب (کمی کج) + ۴ کانتر ۲×۲
  const bed = new THREE.Group();
  const tubeGeo = new THREE.CylinderGeometry(5.4, 5.4, 52, 12);
  tubeGeo.rotateX(Math.PI / 2 - 0.30);   // کمی به بالا
  for (const [x, y] of [[-6.4, 4], [6.4, 4], [-6.4, 15], [6.4, 15]]) {
    const t = new THREE.Mesh(tubeGeo, mOlive);
    t.position.set(x, y, -6);
    bed.add(t);
    const capT = new THREE.Mesh(new THREE.CircleGeometry(5.2, 12), mDark);
    capT.position.set(x + Math.sin(0.30) * 0, y + Math.sin(0.30) * 25.6, -6 + Math.cos(0.30) * 25.6);
    capT.rotation.x = -0.30 + Math.PI / 0.0001 * 0; // رو به جلو-بالا
    capT.rotation.x = -0.30;
    bed.add(capT);
  }
  g.add(bed);
  // رادار (پنل مسطح روی برج)
  const radar = new THREE.Group();
  const pole = new THREE.Mesh(cyl(1.6, 2.2, 22, 8, 0, 11, 0), mDark);
  radar.add(pole);
  const panel = new THREE.Mesh(box(16, 11, 1.6, 0, 24, 0), mat(0x8f978c, { roughness: 0.4, metalness: 0.5 }));
  radar.add(panel);
  radar.position.set(0, 14, -30);
  radar.name = 'radar';
  g.add(radar);
  g.userData.radar = radar;
  return g;
}

/* ───────── سیلوی زیرزمینی (الگو: در بتنی-فولادی، دریچه‌های انفجاری، تهویه) ───────── */
export function makeSiloComplex() {
  const g = new THREE.Group();
  const mConc = mat(0x9b9c96, { roughness: 0.95, metalness: 0 });
  const mSteel = mat(0x6f757b, { roughness: 0.5, metalness: 0.7 });
  const mHazard = mat(0xd8b23a, { roughness: 0.8 });
  // صفحهٔ بتنی
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(64, 70, 6, 24), mConc);
  pad.position.y = 3;
  pad.receiveShadow = true;
  g.add(pad);
  // درهای انفجاری ضخیم (دو نیمه)
  for (const sx of [-1, 1]) {
    const door = new THREE.Mesh(merge([
      box(46, 7, 62, 0, 0, 0),
      // پرچم‌های لبه
      ...Array.from({ length: 6 }, (_, i) => box(3, 8.4, 4, -18 + i * 7.2, 0, 30)),
      ...Array.from({ length: 6 }, (_, i) => box(3, 8.4, 4, -18 + i * 7.2, 0, -30)),
    ]), mSteel);
    door.position.set(sx * 24, 9.5, 0);
    door.castShadow = true;
    g.add(door);
    // لولاها
    const hinge = new THREE.Mesh(cyl(3.4, 3.4, 14, 8, sx * 48, 10, 0, 0, Math.PI / 2), mSteel);
    g.add(hinge);
  }
  // نوار خطر
  const hz = new THREE.Mesh(new THREE.TorusGeometry(58, 2.4, 6, 40), mHazard);
  hz.rotation.x = Math.PI / 2;
  hz.position.y = 6.4;
  g.add(hz);
  // برج‌های تهویه
  for (const [x, z] of [[-52, 46], [52, 46]]) {
    const v = new THREE.Mesh(merge([
      cyl(6, 7, 20, 10, 0, 10, 0),
      box(16, 4, 16, 0, 22, 0),
    ]), mConc);
    v.position.set(x, 0, z);
    g.add(v);
    const fan = new THREE.Mesh(new THREE.CircleGeometry(5, 12), mSteel);
    fan.position.set(x, 22.5, z);
    fan.rotation.x = -Math.PI / 2;
    g.add(fan);
  }
  // تابلوی هشدار
  const sign = new THREE.Mesh(box(20, 10, 1.6, 0, 12, 66), mat(0x8c1f1f, { roughness: 0.7 }));
  sign.rotation.x = -0.2;
  g.add(sign);
  // پایه‌های فنس
  const postGeo = cyl(1, 1.2, 12, 6);
  const posts = new THREE.InstancedMesh(postGeo, mSteel, 16);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    m4.makeTranslation(Math.cos(a) * 92, 6, Math.sin(a) * 92);
    posts.setMatrixAt(i, m4);
  }
  posts.instanceMatrix.needsUpdate = true;
  g.add(posts);
  return g;
}

/* ───────── آپارتمان (الگو: قاب سفید + شبکهٔ بالکن‌های عمیق + پشت‌بام تجهیزات) ───────── */
const _aptCache = {};
export function makeApartment(floors = 6, variant = 0) {
  const key = `${floors}_${variant}`;
  if (_aptCache[key]) return _aptCache[key];
  const W = [46, 58, 40][variant % 3];
  const D = [34, 40, 30][variant % 3];
  const FH = 11;                     // ارتفاع طبقه
  const H = floors * FH;
  const mFrame = mat([0xe8e2d6, 0xd9d4c8, 0xcfd4d6][variant % 3], { roughness: 0.9, metalness: 0 });
  const mGlass = mat(0x1d3548, { roughness: 0.12, metalness: 0.8, emissive: 0xffd98a, emissiveIntensity: 0 });
  const mRail = mat(0x8fa3b0, { roughness: 0.3, metalness: 0.6, transparent: true, opacity: 0.75 });
  const mRoof = mat(0x7d7f7a, { roughness: 0.9 });
  const mAC = mat(0xb8bcc0, { roughness: 0.7, metalness: 0.3 });

  const g = new THREE.Group();
  const frameParts = [], glassParts = [], railParts = [], roofParts = [];
  // هستهٔ ساختمان
  frameParts.push(box(W, H, D, 0, H / 2, 0));
  // ستون‌های قاب جلو/عقب (شبکهٔ سفید)
  const cols = Math.max(3, Math.round(W / 16));
  for (let i = 0; i <= cols; i++) {
    const x = -W / 2 + (i / cols) * W;
    frameParts.push(box(3.2, H + 2, 3.4, x, (H + 2) / 2, D / 2 + 1.2));
    frameParts.push(box(3.2, H + 2, 3.4, x, (H + 2) / 2, -D / 2 - 1.2));
  }
  // طبقه‌ها: طاقچه‌های عمیق با سقف چوبی‌نما + شیشهٔ عقب‌نشین + نرده
  for (let f = 0; f < floors; f++) {
    const y0 = f * FH;
    // کف بیرونی هر طبقه (لبهٔ طبقه)
    frameParts.push(box(W + 3, 1.6, D + 3, 0, y0 + FH - 0.8, 0));
    // شیشهٔ عقب‌نشینه (در عمق بالکن)
    for (const sz of [1, -1]) {
      glassParts.push(box(W - 6, FH - 3.4, 1.2, 0, y0 + FH / 2 - 0.6, sz * (D / 2 - 7)));
    }
    // نردهٔ شیشه‌ای بالکن
    for (const sz of [1, -1]) {
      railParts.push(box(W - 4, 4.2, 0.9, 0, y0 + FH - 3.4, sz * (D / 2 + 1.4)));
    }
    // کف/سقف داخلی بالکن (تیره برای عمق)
    frameParts.push(box(W - 5, 1, 9, 0, y0 + 0.9, D / 2 - 3.4));
    frameParts.push(box(W - 5, 1, 9, 0, y0 + 0.9, -D / 2 + 3.4));
  }
  // طبقهٔ همکف: ویترین شیشه‌ای
  glassParts.push(box(W - 4, 8.4, 1.4, 0, 5, D / 2 + 0.6));
  glassParts.push(box(W - 4, 8.4, 1.4, 0, 5, -D / 2 - 0.6));
  // پشت‌بام: پیش‌باند، منبع آب، کولر، ماهواره
  roofParts.push(box(W + 2, 3.4, 2, 0, H + 1.7, D / 2));
  roofParts.push(box(W + 2, 3.4, 2, 0, H + 1.7, -D / 2));
  roofParts.push(box(2, 3.4, D + 2, W / 2, H + 1.7, 0));
  roofParts.push(box(2, 3.4, D + 2, -W / 2, H + 1.7, 0));
  roofParts.push(cyl(5, 5, 9, 12, -W / 4, H + 6, -D / 5));          // منبع آب
  roofParts.push(cyl(5, 5, 9, 12, -W / 4 + 11, H + 6, -D / 5));
  roofParts.push(box(9, 6, 7, W / 4, H + 4, D / 6));                // کولر
  roofParts.push(box(7, 5, 6, W / 4 + 10, H + 3.5, D / 6));
  // آنتن
  roofParts.push(cyl(0.5, 0.7, 16, 6, W / 3, H + 10, -D / 3));

  const frameMesh = new THREE.Mesh(merge(frameParts), mFrame);
  const glassMesh = new THREE.Mesh(merge(glassParts), mGlass);
  glassMesh.name = 'windows';
  const railMesh = new THREE.Mesh(merge(railParts), mRail);
  const roofMesh = new THREE.Mesh(merge(roofParts), mRoof);
  frameMesh.castShadow = true; frameMesh.receiveShadow = true;
  g.add(frameMesh, glassMesh, railMesh, roofMesh);
  g.userData.windowMat = mGlass;
  _aptCache[key] = g;
  return g;
}

/* ───────── ساختمان دولتی (ستون‌ها، پلکان، پرچم) ───────── */
let _govProto = null;
export function makeGovernmentBuilding() {
  if (_govProto) return _govProto.clone();
  const g = new THREE.Group();
  const mStone = mat(0xdcd6c4, { roughness: 0.92, metalness: 0 });
  const mStone2 = mat(0xcfc8b4, { roughness: 0.92 });
  const mGlass = mat(0x22384c, { roughness: 0.15, metalness: 0.75, emissive: 0xffd98a, emissiveIntensity: 0 });
  const parts = [];
  // پلکان ورودی (۳ پله)
  parts.push(box(76, 3, 44, 0, 1.5, 4));
  parts.push(box(70, 3, 40, 0, 4.5, 2));
  parts.push(box(64, 3, 36, 0, 7.5, 0));
  // بدنهٔ اصلی
  parts.push(box(72, 34, 34, 0, 26, -4));
  // بال‌های جانبی
  parts.push(box(26, 26, 30, -46, 22, -4));
  parts.push(box(26, 26, 30, 46, 22, -4));
  // تیرسره (اتیز)
  parts.push(box(80, 5, 40, 0, 45.5, -4));
  // سقف تزئینی
  parts.push(box(60, 4, 26, 0, 50, -4));
  const body = new THREE.Mesh(merge(parts), mStone);
  body.castShadow = true;
  g.add(body);
  // ستون‌های کلاسیک (۶ ستون)
  const colParts = [];
  for (let i = 0; i < 6; i++) {
    const x = -25 + i * 10;
    colParts.push(cyl(2.6, 3, 30, 12, x, 26, 16));
    colParts.push(box(7, 2.4, 7, x, 42, 16));      // سرستون
    colParts.push(box(7, 2.4, 7, x, 11.5, 16));    // پایه
  }
  const cols = new THREE.Mesh(merge(colParts), mStone2);
  cols.castShadow = true;
  g.add(cols);
  // شیشه‌ها
  const wins = new THREE.Mesh(merge([
    box(58, 24, 1.4, 0, 26, 13.6),
    box(22, 18, 1.4, -46, 22, 11.6),
    box(22, 18, 1.4, 46, 22, 11.6),
  ]), mGlass);
  wins.name = 'windows';
  g.add(wins);
  // پرچم
  const pole = new THREE.Mesh(cyl(0.7, 0.9, 60, 8, 0, 60, 26), mat(0xb9bdc2, { metalness: 0.8, roughness: 0.3 }));
  g.add(pole);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(22, 13, 8, 4),
    new THREE.MeshStandardMaterial({ color: 0x2e8b57, roughness: 0.8, side: THREE.DoubleSide }));
  flag.position.set(11.5, 82, 26);
  flag.name = 'flag';
  g.add(flag);
  g.userData.flag = flag;
  g.userData.windowMat = mGlass;
  _govProto = g;
  return hydrate(g.clone());
}

/* ───────── پایگاه نظامی (دیوار حفاظی، برج نگهبانی، پادگان، توری کمین) ───────── */
export function makeMilitaryBase(W = 320, D = 240) {
  const g = new THREE.Group();
  const mWall = mat(0xa8a294, { roughness: 0.95 });
  const mCamo = mat(0x5c6b4a, { roughness: 0.95 });
  const mBarrack = mat(0x8f957e, { roughness: 0.9 });
  const mDark = mat(0x3a3e36, { roughness: 0.85 });
  const mTire = mat(0x17181a, { roughness: 0.95 });

  // دیوارهای حفاظی (T-wall) با درِ ورودی
  const wallParts = [];
  const H = 18, T = 7;
  wallParts.push(box(W, H, T, 0, H / 2, -D / 2));
  wallParts.push(box(W, H, T, 0, H / 2, D / 2));
  wallParts.push(box(T, H, D, -W / 2, H / 2, 0));
  // دیوار راست با شکاف در
  wallParts.push(box(T, H, D * 0.38, W / 2, H / 2, -D * 0.31));
  wallParts.push(box(T, H, D * 0.38, W / 2, H / 2, D * 0.31));
  wallParts.push(box(T, H * 0.45, D * 0.24, W / 2, H + H * 0.225, 0)); // تاج بالای در
  const walls = new THREE.Mesh(merge(wallParts), mWall);
  walls.castShadow = true;
  walls.receiveShadow = true;
  g.add(walls);
  // برج‌های نگهبانی ۴ گوشه
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const tower = new THREE.Group();
    const shaft = new THREE.Mesh(cyl(4.5, 6, 30, 8), mWall);
    shaft.position.y = 15;
    tower.add(shaft);
    const cab = new THREE.Mesh(merge([
      box(16, 9, 16, 0, 34, 0),
      box(20, 2, 20, 0, 39.5, 0),
    ]), mBarrack);
    cab.castShadow = true;
    tower.add(cab);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(2.4, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xfff3c0 }));
    lamp.position.set(sx * 6, 36, sz * 6);
    tower.add(lamp);
    tower.position.set(sx * (W / 2 - 6), 0, sz * (D / 2 - 6));
    g.add(tower);
  }
  // پادگان‌ها (۲ ردیف ساختمان)
  const barrackParts = [];
  for (let r = 0; r < 2; r++) {
    const bz = -D * 0.18 + r * D * 0.34;
    barrackParts.push(box(W * 0.5, 16, 34, -W * 0.16, 8, bz));
    // در و پنجره‌های ریتمیک
    for (let i = 0; i < 7; i++) {
      const x = -W * 0.16 - W * 0.22 + i * (W * 0.44 / 6);
      barrackParts.push(box(6, 9, 1.6, x, 5.5, bz + 17.4));
      barrackParts.push(box(7, 5, 1.4, x, 13, bz + 17.4));
    }
  }
  const barrack = new THREE.Mesh(merge(barrackParts), mBarrack);
  barrack.castShadow = true;
  g.add(barrack);
  // توری کمین (نیم‌استوانه سبز)
  const net = new THREE.Mesh(new THREE.CylinderGeometry(26, 26, 70, 14, 1, true, 0, Math.PI), mCamo);
  net.rotation.z = Math.PI / 2;
  net.rotation.y = Math.PI / 2;
  net.position.set(W * 0.22, 0.5, -D * 0.2);
  g.add(net);
  // مخازن سوخت
  const tanks = new THREE.Mesh(merge([
    cyl(14, 14, 22, 16, 0, 11, 0),
    cyl(14, 14, 22, 16, 34, 11, 0),
  ]), mat(0xc9ccc4, { roughness: 0.55, metalness: 0.6 }));
  tanks.position.set(W * 0.28, 0, D * 0.24);
  tanks.castShadow = true;
  g.add(tanks);
  // آنتن مخابرات
  const mast = new THREE.Mesh(merge([
    cyl(0.8, 1.4, 52, 6, 0, 26, 0),
    box(14, 1.2, 1.2, 0, 44, 0),
    box(1.2, 1.2, 10, 0, 40, 0),
  ]), mDark);
  mast.position.set(-W * 0.34, 0, D * 0.3);
  g.add(mast);
  // خودروی گشتی
  const jeep = new THREE.Mesh(merge([
    box(14, 6, 26, 0, 7, 0),
    box(12, 6, 10, 0, 13, -4),
    box(13, 4, 4, 0, 11, 12),
  ]), mCamo);
  jeep.position.set(W * 0.1, 0, D * 0.06);
  jeep.rotation.y = 0.7;
  jeep.castShadow = true;
  g.add(jeep);
  for (const [jx, jz] of [[-6, 9], [6, 9], [-6, -8], [6, -8]]) {
    const wh = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 3, 10), mTire);
    wh.rotation.z = Math.PI / 2;
    wh.position.set(jx + W * 0.1, 4, jz + D * 0.06);
    g.add(wh);
  }
  return g;
}

/* ───────── ترمینال فرودگاه (شیشه، پل‌های هواپیما، تابلو) ───────── */
export function makeTerminal() {
  const g = new THREE.Group();
  const mGlass = mat(0x2a4a66, { roughness: 0.1, metalness: 0.85, emissive: 0x88bbff, emissiveIntensity: 0.12 });
  const mFrame = mat(0xcdd2d6, { roughness: 0.6, metalness: 0.35 });
  const mRoof = mat(0xb0b6bb, { roughness: 0.7, metalness: 0.3 });
  // بدنهٔ شیشه‌ای
  const body = new THREE.Mesh(merge([
    box(150, 30, 52, 0, 15, 0),
    box(150, 6, 58, 0, 33, 0),          // لبهٔ سقف بیرون‌زده
    box(160, 4, 62, 0, 38, 0),          // سقف
    // ستون‌های قاب شیشه
    ...Array.from({ length: 9 }, (_, i) => box(3, 30, 3, -66 + i * 16.5, 15, 26.5)),
    ...Array.from({ length: 9 }, (_, i) => box(3, 30, 3, -66 + i * 16.5, 15, -26.5)),
  ]), mFrame);
  body.castShadow = true;
  g.add(body);
  const glass = new THREE.Mesh(merge([
    box(144, 24, 1.6, 0, 15, 26.8),
    box(144, 24, 1.6, 0, 15, -26.8),
    box(1.6, 24, 50, 75.5, 15, 0),
    box(1.6, 24, 50, -75.5, 15, 0),
  ]), mGlass);
  glass.name = 'windows';
  g.add(glass);
  g.userData.windowMat = mGlass;
  // پل‌های هواپیما (دو بازو)
  for (const sx of [-1, 1]) {
    const bridge = new THREE.Mesh(merge([
      box(56, 9, 10, sx * 105, 24, 20),
      box(10, 9, 34, sx * 78, 24, 36),
    ]), mFrame);
    bridge.castShadow = true;
    g.add(bridge);
    const cab = new THREE.Mesh(box(14, 11, 12, sx * 130, 24, 20), mGlass);
    g.add(cab);
  }
  // تابلوی نام فرودگاه
  const board = new THREE.Mesh(box(44, 12, 2, 0, 48, 0), mat(0x123a66, { roughness: 0.4, emissive: 0x2255aa, emissiveIntensity: 0.5 }));
  g.add(board);
  const mast = new THREE.Mesh(cyl(1.4, 1.8, 14, 8, 0, 41, 0), mFrame);
  g.add(mast);
  return g;
}

/* ───────── برج مراقبت فرودگاه ───────── */
export function makeControlTower() {
  const g = new THREE.Group();
  const mConc = mat(0xc4c8cb, { roughness: 0.85 });
  const mGlass = mat(0x1a3348, { roughness: 0.08, metalness: 0.9, emissive: 0x99ccff, emissiveIntensity: 0.25 });
  const shaft = new THREE.Mesh(merge([
    cyl(9, 13, 66, 12, 0, 33, 0),
    cyl(15, 15, 5, 12, 0, 68, 0),       // لبهٔ کابین
  ]), mConc);
  shaft.castShadow = true;
  g.add(shaft);
  // کابین شیشه‌ای (هشت‌ضلعی برآمده)
  const cab = new THREE.Mesh(new THREE.CylinderGeometry(17, 14, 16, 8), mGlass);
  cab.position.y = 78;
  cab.name = 'windows';
  g.add(cab);
  g.userData.windowMat = mGlass;
  // سقف + آنتن + رادار چرخان
  const roof = new THREE.Mesh(merge([
    cyl(19, 17, 3.5, 8, 0, 87.5, 0),
    cyl(0.7, 1, 16, 6, 0, 97, 0),
  ]), mConc);
  g.add(roof);
  const radar = new THREE.Group();
  const bar = new THREE.Mesh(box(20, 2.4, 2.4, 0, 0, 0), mat(0xd8dadd, { metalness: 0.6, roughness: 0.4 }));
  radar.add(bar);
  radar.position.y = 105;
  g.add(radar);
  g.userData.radar = radar;
  return g;
}

/* ───────── آشیانهٔ هواپیما (سقف قوسی + در بزرگ) ───────── */
export function makeHangar(W = 120, D = 90) {
  const g = new THREE.Group();
  const mMetal = mat(0xaeb4b9, { roughness: 0.55, metalness: 0.55 });
  const mDoor = mat(0x7d848a, { roughness: 0.7, metalness: 0.4 });
  // سقف قوسی (نیم‌استوانه)
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(D / 2, D / 2, W, 20, 1, false, 0, Math.PI), mMetal);
  roof.rotation.z = Math.PI / 2;
  roof.position.y = 0;
  roof.castShadow = true;
  g.add(roof);
  // دیوارهای جانبی
  const walls = new THREE.Mesh(merge([
    box(W, 14, 4, 0, 7, D / 2 - 2),
    box(W, 14, 4, 0, 7, -D / 2 + 2),
  ]), mMetal);
  g.add(walls);
  // درِ کشویی جلو (درِ اصلی با پنل‌ها)
  const doorParts = [];
  for (let i = 0; i < 6; i++) doorParts.push(box(W / 6 - 2, 30, 2.4, -W / 2 + W / 12 + i * (W / 6), 15, D / 2 - 0.5));
  const door = new THREE.Mesh(merge(doorParts), mDoor);
  g.add(door);
  // پنل‌های درب پشتی
  const back = new THREE.Mesh(box(W, 30, 2.4, 0, 15, -D / 2 + 0.5), mDoor);
  g.add(back);
  return g;
}

/* ───────── کشتی بهبودیافته (بدنهٔ تیز، پل فرماندهی، جرثقیل) ───────── */
export function makeCargoShip() {
  const g = new THREE.Group();
  const mHull = mat(0x3d4b5c, { roughness: 0.7, metalness: 0.3 });
  const mDeck = mat(0x6a727a, { roughness: 0.85 });
  const mWhite = mat(0xdfe3e6, { roughness: 0.7 });
  const parts = [];
  // بدنه با دماغهٔ تیز (شکل‌داده با چند جعبه)
  parts.push(box(52, 20, 220, 0, 10, 0));
  parts.push(box(40, 18, 40, 0, 9, 128));     // پاشنه/دماغه عقب
  const bow = new THREE.Mesh(new THREE.ConeGeometry(26, 60, 4), mHull);
  bow.rotation.x = -Math.PI / 2;
  bow.rotation.y = Math.PI / 4;
  bow.scale.set(1, 0.75, 1);
  bow.position.set(0, 10, -138);
  g.add(bow);
  const hull = new THREE.Mesh(merge(parts), mHull);
  hull.castShadow = true;
  g.add(hull);
  g.add(new THREE.Mesh(box(48, 3, 200, 0, 21, 0), mDeck));
  // پل فرماندهی
  const bridge = new THREE.Mesh(merge([
    box(36, 26, 30, 0, 35, 78),
    box(40, 4, 34, 0, 50, 78),
    box(4, 20, 4, 0, 62, 78),
  ]), mWhite);
  bridge.castShadow = true;
  g.add(bridge);
  // کانتینرها
  const contCols = [0x8c3b30, 0x3b5d8c, 0x8c7a30, 0x3d8c56];
  for (let i = 0; i < 8; i++) {
    const c = new THREE.Mesh(box(24, 12, 48, (i % 2 ? 12 : -12), 28 + Math.floor(i / 4) * 12, -60 + (i % 4) * 52),
      mat(contCols[i % 4], { roughness: 0.85, metalness: 0.2 }));
    g.add(c);
  }
  return g;
}
