// ─── وضعیت سراسری بازی ───
export const G = {
  scene: null, camera: null, renderer: null, composer: null, clock: null,
  cfg: null,               // تنظیمات فیزیک (۱۰۰ آپشن)
  world: null,             // ماژول دنیا (زمین/آب/آسمان)
  city: null,              // ماژول شهرها
  units: null,             // ماژول یگان‌ها
  combat: null,            // ماژول جنگ
  ai: null,                // ماژول دشمن
  ui: null,

  state: 'loading',        // loading | menu | playing | paused | over
  result: null,            // win | lose
  difficulty: 'normal',
  scoreMul: 1,

  time: 8,                 // ساعت شبانه‌روز 0..24
  daySpeed: 0.35,          // سرعت چرخش روز (ساعت در ثانیه)
  autoDay: true,
  weather: 'clear',        // clear | cloudy | rain | fog | storm
  wind: 6,                 // متر بر ثانیه

  score: 0,
  kills: 0,
  shotsFired: 0,
  hitsLanded: 0,
  builtCount: 0,
  playerLives: 3,
  playerDeaths: 0,

  night: 0,                // 0 روز ← 1 شب
  elapsed: 0,
  fps: 0,
  shake: 0,                // لرزش دوربین
  paused: false,

  // فهرست‌ها (محتوای کامل در config)
  facilities: [],          // امکانات قابل ساخت
  enemyKeyTargets: [],     // اهداف کلیدی دشمن (برد/باخت)
  log: [],

  input: { keys: {}, fire: false, fireMissile: false, cycleLock: false, flare: false, camCycle: false },
};

export function log(msg, kind = '') {
  G.log.push({ msg, kind, t: 4.5 });
  if (G.log.length > 6) G.log.shift();
  if (G.ui) G.ui.pushLog(msg, kind);
}

export function addScore(n) {
  G.score += n;
}
