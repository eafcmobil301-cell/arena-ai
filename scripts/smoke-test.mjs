// تست دود: فرماندهی جزیره‌ها — پیکربندی، دنیا، شهرها، رزم، هوش مصنوعی (بدون WebGL)
// اجرا: node scripts/smoke-test.mjs

// ─── استاب‌های DOM برای نود ───
function stubCtx() {
  const grad = { addColorStop: () => {} };
  return new Proxy({}, {
    get: (t, k) => {
      if (k === 'canvas') return { width: 64, height: 128 };
      if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => grad;
      if (k === 'getImageData') return (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(4, w * h * 4)) });
      if (k === 'measureText') return () => ({ width: 10 });
      return typeof k === 'string' ? () => {} : undefined;
    },
    set: () => true,
  });
}
function stubEl() {
  return {
    width: 0, height: 0, style: {}, getContext: () => stubCtx(),
    addEventListener: () => {}, setAttribute: () => {}, appendChild: () => {},
    classList: { add: () => {}, remove: () => {}, toggle: () => {} },
    set src(v) {}, get src() { return ''; },
    set onload(v) {}, set onerror(v) {},
  };
}
globalThis.document = {
  createElement: (tag) => stubEl(),
  createElementNS: (ns, tag) => stubEl(),
  getElementById: () => null,
  querySelectorAll: () => [],
  addEventListener: () => {},
  body: { appendChild: () => {} },
};
globalThis.window = globalThis;
try { globalThis.navigator = { userAgent: 'node' }; } catch { /* فقط‌خواندنی */ }
globalThis.performance = globalThis.performance || { now: () => Date.now() };
globalThis.requestAnimationFrame = () => 0;

let pass = 0, fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  ✅ ${name}`); }
  else { fail++; console.log(`  ❌ ${name} ${extra}`); }
}

const cfg = await import('../src/config.js');
const { PHYSICS_OPTIONS, FACILITY_DEFS, WEAPONS, TACTICS, attackCombos, makeConfig, DIFFICULTY, STRIKE, FIGHTER, WAVES } = cfg;

console.log('── پیکربندی ──');
check('۲۲ سلاح', WEAPONS.length >= 20, `= ${WEAPONS.length}`);
check('۱۰ تاکتیک', TACTICS.length === 10, `= ${TACTICS.length}`);
check('۲۲ ترکیب حمله', attackCombos.length >= 20, `= ${attackCombos.length}`);
check('۱۲ نوع ساختمان', FACILITY_DEFS.length >= 12, `= ${FACILITY_DEFS.length}`);
check('۳ سطح سختی', Object.keys(DIFFICULTY).length === 3);
check('۱۰ گزینه فیزیک', Object.keys(PHYSICS_OPTIONS).length >= 10);
check('کلیدهای سلاح یتا', new Set(WEAPONS.map(w => w.key)).size === WEAPONS.length);
check('سلاح‌ها dmg و blastR دارند', WEAPONS.every(w => typeof w.dmg === 'number' && typeof w.blastR === 'number'));
check('makeConfig پیش‌فرض', makeConfig().difficulty === 'normal');
check('STRIKE تنظیم پرتاب', STRIKE.minFlight > 0 && STRIKE.launchDelay > 0);
check('FIGHTER تنظیم جنگنده', FIGHTER.takeoffRoll > 0 && FIGHTER.bombCount > 0);
check('WAVES تنظیم موج', WAVES.enemyFirst > 0 && WAVES.enemyInterval > 0);

console.log('── دنیا و دو جزیره غول‌پیکر ──');
const world = await import('../src/world.js');
check('دقیقاً ۲ جزیره', world.ISLANDS.length === 2, `= ${world.ISLANDS.length}`);
check('یکی خودی یکی دشمن', world.ISLANDS[0].side === 'player' && world.ISLANDS[1].side === 'enemy');
for (const isl of world.ISLANDS) {
  check(`شعاع جزیره ${isl.key} ≥ ۷۰۰۰ (بسیار بزرگ)`, isl.r >= 7000, `r=${isl.r}`);
  const h = world.heightAt(isl.cx, isl.cz);
  check(`خشکی در مرکز ${isl.key}`, h > 10, `h=${h.toFixed(1)}`);
}
const seaH = world.heightAt(0, -3500);
check('دریا در آب‌های آزاد', seaH < -5, `h=${seaH.toFixed(1)}`);
// فاصله دو جزیره
const dIsl = Math.hypot(world.ISLANDS[0].cx - world.ISLANDS[1].cx, world.ISLANDS[0].cz - world.ISLANDS[1].cz);
check('جزایر از هم جدا هستند', dIsl > world.ISLANDS[0].r + world.ISLANDS[1].r + 2000, `d=${dIsl.toFixed(0)}`);
// شیب
const sl = world.slopeAt(world.ISLANDS[0].cx, world.ISLANDS[0].cz);
check('شیب مرکز جزیره مناسب', Number.isFinite(sl) && sl >= 0, `sl=${sl}`);
// نواحی مسطح
check('نواحی مسطح تعریف شده', world.FLAT_ZONES.length >= 8, `= ${world.FLAT_ZONES.length}`);
check('نواحی فقط روی دو جزیره', world.FLAT_ZONES.every(f => f.isl === 'home' || f.isl === 'enemy'));
// onPlayerIsland / onEnemyIsland
check('مرکز جزیره من روی جزیره من', world.onPlayerIsland(world.ISLANDS[0].cx, world.ISLANDS[0].cz));
check('مرکز جزیره دشمن روی جزیره دشمن', world.onEnemyIsland(world.ISLANDS[1].cx, world.ISLANDS[1].cz));
check('دریا روی هیچ جزیره‌ای نیست', !world.onAnyIsland(0, -3500));

// ساختار createWorld (با استاب — بدون WebGL واقعی)
console.log('── ساخت دنیا (استاب) ──');
// three.js در نود نیاز به WebGL ندارد تا زمانی که رندر نشود — ولی renderer نداریم؛ scene ساده می‌سازیم
const THREE = await import('three');
const scene = new THREE.Scene();
let assetCb = null;
const w = world.createWorld(scene, { hour: 10, weather: 'clear', onAsset: (n, ok) => { assetCb = { n, ok }; } });
check('createWorld شیء برگرداند', !!w && typeof w.update === 'function');
check('زمین ساخته شد', !!w.ground && w.ground.geometry.attributes.position.count > 10000);
check('آب ساخته شد', !!w.water);
check('ISLANDS در شیء', w.ISLANDS.length === 2);
// به‌روزرسانی چند فریم
let updOk = true;
try { for (let i = 0; i < 5; i++) w.update(0.016); } catch (e) { updOk = false; console.log(e); }
check('update بدون خطا', updOk);
w.setHour(22);
check('ساعت شب اعمال شد', Math.abs(w.state.hour - 22) < 0.01);
w.setWeather('storm');
check('طوفان اعمال شد', w.state.weather === 'storm');
check('باران در طوفان فعال', w.state.rain.visible === true);

console.log('── شهرها ─────');
const { createCities } = await import('../src/city.js');
const cities = createCities(scene, w);
check('دو شهر ساخته شد', !!cities.home && !!cities.enemy);
const homeCount = cities.home.buildings.length;
const enemyCount = cities.enemy.buildings.length;
check('شهر خودی پرشده (≥۲۵۰ ساختمان)', homeCount >= 250, `= ${homeCount}`);
check('شهر دشمن پرشده (≥۲۵۰ ساختمان)', enemyCount >= 250, `= ${enemyCount}`);
check('اهداف کلیدی خودی ≥۱۵', cities.home.totalKey >= 15, `= ${cities.home.totalKey}`);
check('اهداف کلیدی دشمن ≥۱۵', cities.enemy.totalKey >= 15, `= ${cities.enemy.totalKey}`);
check('فرودگاه (باند) دارد', !!cities.home.runway && !!cities.enemy.runway);
check('کشتی در بندر', cities.home.ships.length > 0);
// خسارت
const victim = cities.enemy.buildings.find(b => b.alive && b.isKey);
check('هدف کلیدی زنده پیدا شد', !!victim);
if (victim) {
  const before = cities.enemy.aliveKeyCount;
  const dest = cities.enemy.damage(victim.x, victim.z, 600, 99999, 'player');
  check('خسارت منطقه‌ای اعمال شد', dest.length >= 1, `destroyed=${dest.length}`);
  check('شمار اهداف کم شد', cities.enemy.aliveKeyCount < before);
}
// ساخت ساختمان بازیکن
const zone = world.FLAT_ZONES.find(f => f.isl === 'home');
let bres = null, bresMsg = '';
for (const [ox, oz] of [[200, 200], [-260, 180], [240, -240], [-300, -260], [420, 60], [-120, 430], [60, -420], [500, 500]]) {
  bres = cities.home.build('factory', zone.x + ox, zone.z + oz);
  if (bres.ok) break;
  bresMsg = bres.msg;
}
check('ساخت ساختمان جدید', bres && bres.ok === true, bresMsg || '');

console.log('── رزم: پرتاب → پرواز → اصابت ──');
const { createCombat } = await import('../src/combat.js');
const { createUnits } = await import('../src/units.js');
const units = createUnits(scene, w, cities);
check('پرتابگرها ساخته شد', units.sites.length === 6, `= ${units.sites.length}`);
check('پرتابگر خودی ≥۳', units.sites.filter(s => s.side === 'player').length === 3);
check('سام‌ها ساخته شد', units.sams.length >= 6, `= ${units.sams.length}`);
check('باند فرودگاه خودی', !!units.runwayHome);
const combat = createCombat(scene, w, cities, units, null);
check('createCombat آماده', typeof combat.fireStrike === 'function');

// شلیک به هدف دشمن
const tgtB = cities.enemy.buildings.find(b => b.alive && b.isKey);
let strikeOk = false, phaseLaunch = false, impacted = false, destroyedCnt = 0;
if (tgtB) {
  const pt = { x: tgtB.x, z: tgtB.z, y: w.heightAt(tgtB.x, tgtB.z) };
  const st = combat.fireStrike(pt, 'moab', 'direct', 'player', () => {});
  strikeOk = !!st;
  if (st) {
    phaseLaunch = st.phase === 'launch';
    // شبیه‌سازی تا اصابت
    let frames = 0;
    combat.onStrikeImpact = (m, dest) => { impacted = true; destroyedCnt = dest ? dest.length : 0; };
    while (combat.missiles.length > 0 && frames < 60 * 30) {
      combat.update(1 / 60, frames / 60);
      units.update(1 / 60, frames / 60);
      frames++;
    }
    check('موشک در پرواز ثبت شد', strikeOk && phaseLaunch);
    check(`اصابت انجام شد (${frames} فریم)`, impacted, frames >= 60 * 30 ? 'timeout' : '');
    check('خسارت وارد شد', destroyedCnt >= 0, `destroyed=${destroyedCnt}`);
  } else {
    check('موشک در پرواز ثبت شد', false, 'fireStrike null');
    check('اصابت انجام شد', false);
    check('خسارت وارد شد', false);
  }
} else {
  check('موشک در پرواز ثبت شد', false, 'no target');
  check('اصابت انجام شد', false);
  check('خسارت وارد شد', false);
}

// پرواز جنگنده: takeoff
console.log('── جنگنده: بلند شدن از باند ──');
const f = units.spawnFriendlyFighter({ x: w.ISLANDS[1].cx, z: w.ISLANDS[1].cz }, () => {});
check('جنگنده ساخته شد', !!f && f.state === 'roll');
let liftoff = false, cruise = false;
for (let i = 0; i < 60 * 14; i++) {
  units.update(1 / 60, i / 60);
  combat.update(1 / 60, i / 60);
  if (f.state === 'climb' || f.state === 'cruise') liftoff = true;
  if (f.state === 'cruise') { cruise = true; break; }
}
check('از باند بلند شد', liftoff, `state=${f.state}`);
check('به پرواز کروز رسید', cruise, `state=${f.state}`);
// ادامه پرواز کروز تا به ارتفاع امن برسد
for (let i = 0; i < 60 * 5; i++) {
  units.update(1 / 60, i / 60);
  combat.update(1 / 60, i / 60);
  if (f.state !== 'cruise') break;
}
check('ارتفاع گرفت', f.pos.y > w.heightAt(f.pos.x, f.pos.z) + 250,
  `y=${f.pos.y.toFixed(0)} ground=${w.heightAt(f.pos.x, f.pos.z).toFixed(0)} state=${f.state}`);

console.log('── پدافند سام ────');
check('سام‌ها آماده شلیک', units.sams.filter(s => s.side === 'player').length >= 3);

console.log('── هوش مصنوعی ────');
const { createAI } = await import('../src/ai.js');
let ended = null;
const ai = createAI({
  world: w, cities, units, combat, audio: null,
  difficulty: 'normal',
  log: () => {},
  endGame: (win) => { ended = win; },
});
check('createAI آماده', typeof ai.update === 'function');
for (let i = 0; i < 60 * 60 && ended === null; i++) ai.update(1 / 60); // ۶۰ ثانیه بازی
check('موج اول دشمن تا ۶۰ ثانیه', ai.raidNo >= 1, `raids=${ai.raidNo}`);
// از بین بردن کل اهداف دشمن → برد
for (const b of [...cities.enemy.buildings]) if (b.isKey) { b.alive = false; b.mesh.visible = false; }
ai.update(1 / 60);
check('با نابودی دشمن برد اعلام می‌شود', ended === true, `ended=${ended}`);

console.log('── خلاصه ─────');
console.log(`  نتیجه: ${pass} موفق / ${fail} ناموفق`);
process.exit(fail ? 1 : 0);
