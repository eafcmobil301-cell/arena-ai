// VANGAR Night Racing — game configuration
export const GRAVITY = -12.5; // slightly heavier than earth for arcade-realism feel

export const CARS = [
  {
    id: "206",
    name: "پژو ۲۰۶",
    model: "/models/peugeot-206.glb",
    length: 3.83,
    width: 1.66,
    height: 1.42,
    wheelbase: 2.42,
    track: 1.4,
    wheelRadius: 0.3,
    mass: 1020,
    maxEngineForce: 5400,
    maxBrakeForce: 8600,
    maxSteer: 0.62,
    drive: "fwd",
    topSpeed: 185, // km/h display target
    power: "۱۱۰ اسب",
    zeroTo100: "۱۱٫۵ ثانیه",
    frontRe: /^wheel\.ft/i,
    rearRe: /^wheel\.bk/i,
    driver: { x: -0.36, y: 1.08, z: 0.05 }, // cockpit eye anchor (ground-relative height)
    colors: [
      { id: "white", name: "سفید", hex: "#ececee" },
      { id: "black", name: "مشکی", hex: "#15161a" },
      { id: "red", name: "قرمز", hex: "#b3121f" },
      { id: "blue", name: "آبی", hex: "#1b3f8f" },
      { id: "silver", name: "نقره‌ای", hex: "#9aa0a8" },
      { id: "yellow", name: "زرد", hex: "#e0a712" },
    ],
  },
  {
    id: "pars",
    name: "پژو پارس",
    model: "/models/peugeot-405.glb",
    length: 4.41,
    width: 1.72,
    height: 1.44,
    wheelbase: 2.67,
    track: 1.45,
    wheelRadius: 0.31,
    mass: 1120,
    maxEngineForce: 6100,
    maxBrakeForce: 9200,
    maxSteer: 0.58,
    drive: "fwd",
    topSpeed: 195,
    power: "۱۱۶ اسب",
    zeroTo100: "۱۰٫۸ ثانیه",
    frontRe: /^Wheel_F/i,
    rearRe: /^Wheel_R/i,
    driver: { x: -0.38, y: 1.1, z: 0.15 },
    colors: [
      { id: "white", name: "سفید", hex: "#eeeeef" },
      { id: "black", name: "مشکی", hex: "#131418" },
      { id: "wine", name: "زرشکی", hex: "#5d0f1c" },
      { id: "gray", name: "طوسی", hex: "#6f7378" },
      { id: "blue", name: "سرمه‌ای", hex: "#14284d" },
      { id: "cream", name: "کرم", hex: "#d9cfae" },
    ],
  },
];

export const QUALITY = {
  low: {
    label: "کم",
    bloom: false,
    fxaa: false,
    grain: false,
    vignette: false,
    glow: false,
    shadows: false,
    shadowSize: 512,
    traffic: 5,
    dpr: 1.0,
    reflections: false,
    streetLights: false,
    buildingLights: "low",
  },
  medium: {
    label: "متوسط",
    bloom: true,
    fxaa: true,
    grain: false,
    vignette: true,
    glow: true,
    shadows: false,
    shadowSize: 1024,
    traffic: 8,
    dpr: 1.25,
    reflections: true,
    streetLights: false,
    buildingLights: "low",
  },
  high: {
    label: "زیاد",
    bloom: true,
    fxaa: true,
    grain: true,
    vignette: true,
    glow: true,
    shadows: true,
    shadowSize: 1024,
    traffic: 12,
    dpr: 1.5,
    reflections: true,
    streetLights: true,
    buildingLights: "high",
  },
  ultra: {
    label: "فوق‌العاده",
    bloom: true,
    fxaa: true,
    grain: true,
    vignette: true,
    glow: true,
    shadows: true,
    shadowSize: 2048,
    traffic: 16,
    dpr: 1.75,
    reflections: true,
    streetLights: true,
    buildingLights: "high",
  },
};

export const CITY = {
  grid: 5, // 5x5 blocks
  blockSize: 64,
  roadWidth: 14,
  sidewalk: 2.6,
  get cell() {
    return this.blockSize + this.roadWidth;
  },
  get extent() {
    return this.grid * this.cell + this.roadWidth;
  },
};

export const MODES = [
  { id: "sprint", name: "مسابقهٔ اسپرنت", desc: "۳ حریف، ۶ چک‌پوینت، تا خط پایان" },
  { id: "timetrial", name: "زمان‌دار", desc: "تنهایی، بهترین رکوردت را ثبت کن" },
  { id: "free", name: "شهر آزاد", desc: "ترافیک، دریفت و آزادی کامل" },
];
