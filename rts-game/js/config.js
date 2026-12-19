// ===== Game configuration: nations, buildings, units, balance =====

export const MAP = {
  size: 1500,          // world is size x size units
  cell: 5,             // pathfinding grid cell
  waterLevel: 1.2,     // terrain below this = water
  fogCell: 12,         // fog of war grid cell
};

export const NATIONS = [
  { id: 0,  name: 'Azure Federation',  nameFa: 'فدراسیون آزور',    color: 0x2f7bff, css: '#2f7bff', personality: 'balanced'  },
  { id: 1,  name: 'Crimson Empire',    nameFa: 'امپراتوری سرخ',    color: 0xff3b30, css: '#ff3b30', personality: 'aggressive'},
  { id: 2,  name: 'Emerald Republic',  nameFa: 'جمهوری زمردی',     color: 0x2ecc71, css: '#2ecc71', personality: 'swarm'     },
  { id: 3,  name: 'Golden Union',      nameFa: 'اتحادیه طلایی',    color: 0xf5b301, css: '#f5b301', personality: 'economic'  },
  { id: 4,  name: 'Violet Kingdom',    nameFa: 'پادشاهی بنفش',     color: 0x9b59ff, css: '#9b59ff', personality: 'air'       },
  { id: 5,  name: 'Arctic Union',      nameFa: 'اتحادیه قطبی',     color: 0x7fe7ff, css: '#7fe7ff', personality: 'defensive' },
  { id: 6,  name: 'Desert Sultanate',  nameFa: 'سلطان‌نشین صحرا',  color: 0xff8c42, css: '#ff8c42', personality: 'siege'     },
  { id: 7,  name: 'Iron Confederacy',  nameFa: 'کنفدراسیون آهنین',  color: 0xb8c4ce, css: '#b8c4ce', personality: 'balanced'  },
  { id: 8,  name: 'Oceanic League',    nameFa: 'لیگ اقیانوسی',     color: 0x17c3b2, css: '#17c3b2', personality: 'naval'     },
  { id: 9,  name: 'Shadow Syndicate',  nameFa: 'سندیکای سایه',     color: 0x5a4a8a, css: '#5a4a8a', personality: 'missile'   },
  { id: 10, name: 'Solar Dynasty',     nameFa: 'سلسله خورشیدی',    color: 0xffd23f, css: '#ffd23f', personality: 'tech'      },
  { id: 11, name: 'Verdant Alliance',  nameFa: 'اتحاد سبز',        color: 0xa3e635, css: '#a3e635', personality: 'chaos'     },
];

export const PERSONALITIES = {
  balanced:  { fa: 'متعادل',      army: 1.0, eco: 1.0, def: 1.0, aggro: 0.5, air: 0.25, naval: 0.1, missile: 0.3 },
  aggressive:{ fa: 'تهاجمی',      army: 1.3, eco: 0.8, def: 0.6, aggro: 1.0, air: 0.2,  naval: 0.1, missile: 0.3 },
  swarm:     { fa: 'انبوه',       army: 1.5, eco: 0.9, def: 0.7, aggro: 0.8, air: 0.1,  naval: 0.0, missile: 0.1 },
  economic:  { fa: 'اقتصادی',     army: 0.8, eco: 1.6, def: 0.8, aggro: 0.3, air: 0.2,  naval: 0.1, missile: 0.2 },
  air:       { fa: 'هوایی',       army: 1.1, eco: 1.0, def: 0.8, aggro: 0.7, air: 0.7,  naval: 0.1, missile: 0.4 },
  defensive: { fa: 'دفاعی',      army: 1.0, eco: 1.0, def: 1.8, aggro: 0.2, air: 0.2,  naval: 0.1, missile: 0.5 },
  siege:     { fa: 'محاصره‌گر',   army: 1.1, eco: 1.0, def: 1.0, aggro: 0.6, air: 0.15, naval: 0.1, missile: 0.4 },
  naval:     { fa: 'دریایی',      army: 1.0, eco: 1.1, def: 1.0, aggro: 0.5, air: 0.3,  naval: 0.8, missile: 0.3 },
  missile:   { fa: 'موشکی',      army: 0.9, eco: 1.0, def: 1.0, aggro: 0.4, air: 0.2,  naval: 0.1, missile: 1.0 },
  tech:      { fa: 'فناوری‌محور', army: 1.0, eco: 1.2, def: 1.0, aggro: 0.5, air: 0.3,  naval: 0.2, missile: 0.4 },
  chaos:     { fa: 'آشوب‌طلب',    army: 1.2, eco: 1.0, def: 0.8, aggro: 0.9, air: 0.4,  naval: 0.3, missile: 0.6 },
};

// kind: ground | air | naval
export const UNITS = {
  soldier:  { name: 'سرباز',          cost: 40,  pop: 1, hp: 70,   dmg: 7,  range: 28, rate: 1.0, speed: 10, size: 1.1, kind: 'ground', buildTime: 3,  vision: 34, desc: 'پیاده‌نظام ارزان و سریع' },
  tank:     { name: 'تانک',           cost: 190, pop: 3, hp: 460,  dmg: 36, range: 36, rate: 2.4, speed: 7.5, size: 2.3, kind: 'ground', buildTime: 9,  vision: 40, desc: 'نیروی اصلی زرهی' },
  artillery:{ name: 'توپخانه',       cost: 230, pop: 3, hp: 230,  dmg: 78, range: 85, rate: 4.2, speed: 5.5, size: 2.3, kind: 'ground', aoe: 9, buildTime: 11, vision: 44, desc: 'برد بلند، آسیب منطقه‌ای' },
  aa:       { name: 'خودروی پدافند',  cost: 170, pop: 2, hp: 280,  dmg: 17, range: 62, rate: 0.7, speed: 8.5, size: 2.0, kind: 'ground', vsAir: true, buildTime: 8, vision: 46, desc: 'ضد هوایی زمینی' },
  fighter:  { name: 'جنگنده',        cost: 270, pop: 2, hp: 210,  dmg: 24, range: 42, rate: 1.3, speed: 30, size: 2.1, kind: 'air', buildTime: 10, vision: 55, desc: 'سریع، حمله به زمین و هوا' },
  drone:    { name: 'پهپاد',          cost: 95,  pop: 1, hp: 80,   dmg: 11, range: 32, rate: 1.0, speed: 24, size: 1.2, kind: 'air', buildTime: 5,  vision: 60, desc: 'ارزان، شناسایی عالی' },
  heli:     { name: 'بالگرد',         cost: 210, pop: 2, hp: 300,  dmg: 19, range: 38, rate: 1.2, speed: 15, size: 2.0, kind: 'air', buildTime: 9,  vision: 48, desc: 'عمود پرواز، پایدار' },
  tanker:   { name: 'سوخت‌رسان',      cost: 160, pop: 2, hp: 260,  dmg: 0,  range: 0,  rate: 0,   speed: 22, size: 2.5, kind: 'air', aura: { range: 80, dmgMul: 1.3 }, buildTime: 9, vision: 50, desc: 'افزایش آسیب جنگنده‌های اطراف' },
  carrier:  { name: 'ناو هواپیمابر', cost: 950, pop: 8, hp: 2600, dmg: 32, range: 75, rate: 1.6, speed: 6.5, size: 7.5, kind: 'naval', vsAir: true, spawns: 'fighter', buildTime: 26, vision: 70, desc: 'جنگنده تولید می‌کند، پدافند قوی' },
};

export const BUILDINGS = {
  hq:         { name: 'مقر فرماندهی',   cost: 0,   hp: 3200, size: 7, power: 0,   vision: 70,  buildTime: 0,  desc: 'قلب کشور — با نابودی آن می‌بازی' },
  barracks:   { name: 'پادگان',         cost: 150, hp: 850,  size: 4, power: 10,  vision: 40,  buildTime: 8,  trains: ['soldier'], desc: 'آموزش سرباز' },
  factory:    { name: 'کارخانه جنگی',   cost: 320, hp: 1050, size: 5, power: 25,  vision: 42,  buildTime: 12, trains: ['tank', 'artillery', 'aa'], desc: 'تانک، توپخانه، پدافند زمینی' },
  airbase:    { name: 'پایگاه هوایی',   cost: 360, hp: 1050, size: 5, power: 30,  vision: 42,  buildTime: 14, trains: ['fighter', 'drone', 'heli', 'tanker'], desc: 'جنگنده، پهپاد، بالگرد، سوخت‌رسان' },
  shipyard:   { name: 'کارخانه کشتی',   cost: 520, hp: 1250, size: 6, power: 40,  vision: 45,  buildTime: 20, trains: ['carrier'], desc: 'ناو هواپیمابر' },
  silo:       { name: 'سیلوی موشک',     cost: 420, hp: 950,  size: 4, power: 35,  vision: 50,  buildTime: 15, ability: 'missile', desc: 'شلیک موشک بالستیک به هر نقطه نقشه' },
  sam:        { name: 'پدافند هوایی',   cost: 260, hp: 750,  size: 3, power: 20,  vision: 75,  buildTime: 10, weapon: { dmg: 26, range: 95, rate: 1.1, vsAir: true, vsMissile: true }, desc: 'سرنگونی هواپیما و موشک' },
  tower:      { name: 'برجک دیده‌بانی', cost: 110, hp: 550,  size: 2, power: 5,   vision: 120, buildTime: 6,  desc: 'دید بسیار وسیع' },
  skyscraper: { name: 'آسمان‌خراش',     cost: 210, hp: 650,  size: 3, power: 15,  vision: 38,  buildTime: 10, income: 7, desc: 'درآمد اقتصادی' },
  powerplant: { name: 'نیروگاه',        cost: 210, hp: 750,  size: 4, power: -70, vision: 38,  buildTime: 10, desc: 'تولید برق' },
  radar:      { name: 'رادار',          cost: 190, hp: 550,  size: 3, power: 15,  vision: 85,  buildTime: 9,  airDetect: 170, desc: 'کشف هواپیماهای دشمن از دور' },
  depot:      { name: 'تعمیرگاه',       cost: 160, hp: 650,  size: 3, power: 10,  vision: 38,  buildTime: 8,  repair: true, desc: 'تعمیر واحدها و ساختمان‌های اطراف' },
  bunker:     { name: 'سنگر دفاعی',     cost: 130, hp: 1000, size: 3, power: 0,   vision: 45,  buildTime: 7,  weapon: { dmg: 13, range: 58, rate: 1.4 }, desc: 'برجک مسلسل دفاعی' },
};

export const UPGRADES = {
  dmg:    { name: 'افزایش آسیب',   cost: 350, desc: '+۲۰٪ آسیب همه واحدها' },
  armor:  { name: 'زره تقویت‌شده',  cost: 350, desc: '+۲۵٪ جان همه واحدها' },
  speed:  { name: 'موتور پیشرفته',  cost: 300, desc: '+۱۵٪ سرعت حرکت' },
  eco:    { name: 'اقتصاد شکوفا',   cost: 300, desc: '+۲۵٪ درآمد' },
  vision: { name: 'دید پیشرفته',   cost: 250, desc: '+۲۰٪ برد دید' },
};

export const BALANCE = {
  startTreasury: 900,
  startPopulation: 60,
  baseIncome: 4,            // treasury per second from population tax base
  popTax: 0.06,             // per population per second
  popGrowth: 0.55,          // population per second (up to cap)
  popCap: 220,
  cityIncome: 5,            // per captured neutral city per second
  missileCost: 180,
  missileCooldown: 25,
  missileDamage: 320,
  missileAoE: 16,
  maxUnitsPerNation: 140,
  repairRate: 14,           // hp per second from depot
  xpPerKill: 12,
  xpLevel: 100,             // xp to level up (max level 3)
  veterancyDmg: 0.12,       // +12% dmg per level
  veterancyHp: 0.10,        // +10% hp per level
  fogUpdate: 0.4,
  aiTick: 0.8,
};

export const HOTKEYS = {
  '1': 'barracks', '2': 'factory', '3': 'airbase', '4': 'shipyard', '5': 'silo',
  '6': 'sam', '7': 'tower', '8': 'skyscraper', '9': 'powerplant', '0': 'radar',
  'q': 'bunker', 'w': 'depot',
};
