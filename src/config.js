// تنظیمات کلی بازی — فرماندهی جزیره‌ها

export const PHYSICS_OPTIONS = {
  'گرانش زمین': 9.81,
  'گرانش ماه': 1.62,
  'گرانش مریخ': 3.72,
  'گرانش مشتری': 24.79,
  'گرانش زهره': 8.87,
  'گرانش تایتان': 1.35,
  'بی‌وزنی': 0.0,
  'جاذبه مضاعف': 19.62,
  'جاذبه نیم‌بند': 4.9,
  'جاذبه ابر سنگین': 39.2,
};

export const FACILITY_DEFS = [
  { key: 'factory', name: 'کارخانه', cost: 900, hp: 160, w: 22, h: 14, d: 16, color: 0x8a97a8, desc: 'صنعت و درآمد' },
  { key: 'power', name: 'نیروگاه', cost: 1400, hp: 130, w: 26, h: 12, d: 22, color: 0xb0b8c4, desc: 'انرژی شهر' },
  { key: 'dam', name: 'سد', cost: 1700, hp: 260, w: 46, h: 24, d: 12, color: 0x9aa6b2, desc: 'آب و انرژی' },
  { key: 'refinery', name: 'پالایشگاه', cost: 1500, hp: 120, w: 28, h: 16, d: 24, color: 0xc4b28a, desc: 'سوخت جنگی' },
  { key: 'port', name: 'بندر', cost: 1300, hp: 140, w: 34, h: 10, d: 26, color: 0x7f8fa0, desc: 'تجارت دریایی' },
  { key: 'airport', name: 'فرودگاه', cost: 2200, hp: 150, w: 70, h: 6, d: 30, color: 0x5b6570, desc: 'پرواز جنگنده‌ها' },
  { key: 'hospital', name: 'بیمارستان', cost: 800, hp: 120, w: 20, h: 16, d: 16, color: 0xe8eef4, desc: 'درمان' },
  { key: 'school', name: 'مدرسه', cost: 600, hp: 100, w: 24, h: 12, d: 14, color: 0xd9c9a3, desc: 'آموزش' },
  { key: 'tower', name: 'برج مخابرات', cost: 1100, hp: 110, w: 8, h: 46, d: 8, color: 0xcfd6de, desc: 'ارتباطات' },
  { key: 'market', name: 'بازار', cost: 700, hp: 90, w: 22, h: 10, d: 18, color: 0xc9a86a, desc: 'اقتصاد مردمی' },
  { key: 'base', name: 'پایگاه نظامی', cost: 2000, hp: 240, w: 34, h: 12, d: 26, color: 0x5f6f55, desc: 'دفاع زمینی' },
  { key: 'park', name: 'پارک', cost: 300, hp: 60, w: 26, h: 4, d: 22, color: 0x4f9e58, desc: 'فضای سبز' },
];

// سلاح‌های قابل انتخاب برای شلیک ماهواره‌ای (۲۰+ مدل)
export const WEAPONS = [
  { key: 'tow',    name: 'موشک تاو',           dmg: 34,  speed: 460,  splash: 60,  blastR: 90,  flight: 3.2, color: 0xffb84d, size: 1.6, kind: 'missile' },
  { key: 'javelin',name: 'جاولین',             dmg: 42,  speed: 520,  splash: 70,  blastR: 100, flight: 3.0, color: 0xffa94d, size: 1.8, kind: 'missile' },
  { key: 'hellfire',name:'هل‌فایر',            dmg: 48,  speed: 600,  splash: 80,  blastR: 110, flight: 2.8, color: 0xff8c42, size: 1.9, kind: 'missile' },
  { key: 'kornet', name: 'کورنت',              dmg: 55,  speed: 560,  splash: 90,  blastR: 120, flight: 3.1, color: 0xff7a45, size: 2.0, kind: 'missile' },
  { key: 'tomahawk',name:'تاماهاک',            dmg: 90,  speed: 700,  splash: 160, blastR: 210, flight: 5.5, color: 0x9ad0ff, size: 2.4, kind: 'missile' },
  { key: 'caliber',name: 'کالیبر',             dmg: 85,  speed: 680,  splash: 150, blastR: 200, flight: 5.2, color: 0x8ec9ff, size: 2.3, kind: 'missile' },
  { key: 'brahmos',name: 'برهموس',             dmg: 120, speed: 900,  splash: 170, blastR: 230, flight: 4.6, color: 0xffd166, size: 2.6, kind: 'missile' },
  { key: 'zircon', name: 'زیرکون',             dmg: 140, speed: 1100, splash: 180, blastR: 250, flight: 4.2, color: 0x66e0ff, size: 2.7, kind: 'missile' },
  { key: 'jhonson',name: 'اسکرامپ ۳۷۵',       dmg: 100, speed: 640,  splash: 260, blastR: 320, flight: 5.0, color: 0xffe066, size: 2.8, kind: 'missile' },
  { key: 'moab',   name: 'مادر بمب‌ها',        dmg: 200, speed: 420,  splash: 420, blastR: 480, flight: 6.5, color: 0xff9f43, size: 4.0, kind: 'bomb' },
  { key: 'foab',   name: 'پدر بمب‌ها',         dmg: 260, speed: 400,  splash: 520, blastR: 600, flight: 7.0, color: 0xff6b35, size: 4.6, kind: 'bomb' },
  { key: 'gbu57',  name: 'GBU-57 سنگ‌شکن',     dmg: 300, speed: 380,  splash: 340, blastR: 400, flight: 6.8, color: 0xc0c5ce, size: 4.2, kind: 'bomb' },
  { key: 'railgun',name: 'ریل‌گان',            dmg: 160, speed: 2400, splash: 90,  blastR: 130, flight: 1.6, color: 0x74b9ff, size: 2.2, kind: 'shell' },
  { key: 'smart155',name:'هوشمند ۱۵۵',         dmg: 70,  speed: 800,  splash: 140, blastR: 180, flight: 3.6, color: 0xfdcb6e, size: 2.0, kind: 'shell' },
  { key: 'himag',  name: 'هیماج',              dmg: 110, speed: 850,  splash: 210, blastR: 260, flight: 4.0, color: 0xe17055, size: 2.5, kind: 'missile' },
  { key: 'smerch', name: 'اسمرچ',              dmg: 130, speed: 750,  splash: 300, blastR: 340, flight: 4.4, color: 0xd63031, size: 2.9, kind: 'rocket' },
  { key: 'grad',   name: 'گراد',               dmg: 45,  speed: 700,  splash: 120, blastR: 160, flight: 3.3, color: 0xe84393, size: 1.9, kind: 'rocket' },
  { key: 'seed',   name: 'پراکنده‌ساز',        dmg: 60,  speed: 650,  splash: 350, blastR: 380, flight: 3.8, color: 0x00cec9, size: 2.4, kind: 'rocket' },
  { key: 'thermo', name: 'ترموباریک',          dmg: 150, speed: 480,  splash: 380, blastR: 440, flight: 5.4, color: 0xff6348, size: 3.2, kind: 'bomb' },
  { key: 'nuclear',name: 'کلاهک هسته‌ای',       dmg: 420, speed: 820,  splash: 620, blastR: 900, flight: 7.5, color: 0x55efc4, size: 5.0, kind: 'nuke' },
  { key: 'kinetic',name: 'میله کینتیک',        dmg: 340, speed: 2800, splash: 300, blastR: 360, flight: 1.8, color: 0xdfe6e9, size: 3.4, kind: 'shell' },
  { key: 'cruise', name: 'کروز مافوق‌صوت',     dmg: 175, speed: 1500, splash: 200, blastR: 260, flight: 3.4, color: 0xa29bfe, size: 2.7, kind: 'missile' },
];

export const WEAPON_MAP = Object.fromEntries(WEAPONS.map(w => [w.key, w]));

export const TACTICS = [
  { key: 'direct',   name: 'حمله مستقیم',   mult: 1.0,  desc: 'شلیک سرراست' },
  { key: 'flanking', name: 'حمله بال',      mult: 0.85, desc: 'چرخش از جناح' },
  { key: 'barrage',  name: 'باران توپخانه', mult: 1.25, desc: 'شلیک گروهی' },
  { key: 'sneak',    name: 'نفوذ پنهان',    mult: 0.7,  desc: 'کمتر دیده می‌شود' },
  { key: 'blitz',    name: 'بیتس',          mult: 1.15, desc: 'حمله سریع' },
  { key: 'siege',    name: 'محاصره',        mult: 1.4,  desc: 'خسارت بیشتر' },
  { key: 'decoy',    name: 'فریب',          mult: 0.6,  desc: 'جنگ الکترونیک' },
  { key: 'swarm',    name: 'هاجم',          mult: 1.05, desc: 'سیل موشک' },
  { key: 'stealth',  name: 'پنهان‌کاری',    mult: 0.9,  desc: 'رادارگریز' },
  { key: 'allout',   name: 'همه‌جانبه',      mult: 1.6,  desc: 'بیشترین خسارت' },
];

export const TACTIC_MAP = Object.fromEntries(TACTICS.map(t => [t.key, t]));

// ترکیب‌های حمله (۲۰ عملیات آماده)
export const attackCombos = WEAPONS.map((w, i) => {
  const t = TACTICS[i % TACTICS.length];
  return {
    id: i,
    name: `${w.name} × ${t.name}`,
    desc: `${w.desc || ''} ${w.kind === 'nuke' ? '• خسارت فوق‌العاده' : ''} ${t.desc}`,
    weapon: w.key, tactic: t.key,
  };
});
// اصلاح desc از روی نام
attackCombos.forEach((c, i) => {
  const w = WEAPONS[i], t = TACTICS[i % TACTICS.length];
  c.desc = `${w.name} با ${t.name} — ${t.desc}`;
});

export const DIFFICULTY = {
  easy: { name: 'آسان', enemyRate: 58, enemyDmg: 0.7, samRate: 1.4 },
  normal: { name: 'متوسط', enemyRate: 42, enemyDmg: 1.0, samRate: 1.0 },
  hard: { name: 'سخت', enemyRate: 30, enemyDmg: 1.4, samRate: 0.75 },
};

// تنظیمات عملیاتی
export const STRIKE = {
  launchDelay: 1.6,        // مکث قبل از خروج موشک از سیلو
  cruiseAlt: 900,          // ارتفاع پرواز
  minFlight: 3.0,          // حداقل زمان پرواز (انیمیشن)
  maxFlight: 12.0,         // حداکثر زمان پرواز
  baseSpeed: 1350,         // سرعت پایه
};

export const FIGHTER = {
  takeoffRoll: 4.2,        // ثانیه دویدن روی باند
  climbSpeed: 140,
  cruiseSpeed: 620,
  bombCount: 4,
  bombInterval: 0.4,
  hp: 100,
};

export const WAVES = {
  enemyFirst: 18,          // ثانیه اولین حمله
  enemyInterval: 46,
  enemyCount: [1, 2, 3],
};

export function makeConfig(overrides = {}) {
  return Object.assign({
    difficulty: 'normal',
    weather: 'clear',
    hour: 14,
    gravity: PHYSICS_OPTIONS['گرانش زمین'],
    bloom: true,
  }, overrides);
}
