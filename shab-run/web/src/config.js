// SHAB-RUN — configuration: Iranian cars, track layout, gameplay constants
export const TRACK_POINTS = [
  [0, 0], [64, -4], [122, 8], [164, 42], [172, 92],
  [142, 134], [92, 156], [42, 148], [8, 118],
  [-26, 108], [-66, 96], [-96, 56], [-86, 12], [-44, -12]
].map(([x, z]) => ({ x, z }));

export const TRACK = {
  halfWidth: 7.0,
  wallDist: 7.55,      // lateral distance where the barrier pushes back
  samples: 720,
  laps: 3,
  roadRepeat: 13       // meters per road texture tile
};

export const RACE = {
  aiCount: 3,
  countdown: 3.4,
  gravity: 9.81
};

// Each car: physics + procedural model parameters (all real Iranian-market cars)
export const CARS = [
  {
    id: 'pride111', name: 'سایپا پراید ۱۱۱', en: 'SAIPA PRIDE 111', type: 'hatch',
    top: 152, power: 8.6, grip: 0.84, steer: 2.55, mass: 0.88, drift: 0.72,
    color: 0xe9eaea,
    model: { L: 3.86, W: 1.60, rideH: 0.30, bodyH: 0.62, wheelR: 0.27, track: 0.66,
      cab: { z0: -1.05, z1: 0.72, roofY: 1.32, wB: 0.86, wR: 0.74, front: 0.62, rear: 0.78 },
      nose: 0.30, tail: 0.24, suv: 0 }
  },
  {
    id: 'pars', name: 'ایران‌خودرو پارس', en: 'IKCO PARS', type: 'sedan',
    top: 190, power: 11.4, grip: 0.90, steer: 2.4, mass: 1.08, drift: 0.66,
    color: 0xc9ccd1,
    model: { L: 4.48, W: 1.76, rideH: 0.28, bodyH: 0.66, wheelR: 0.31, track: 0.72,
      cab: { z0: -1.30, z1: 1.05, roofY: 1.42, wB: 0.88, wR: 0.76, front: 0.78, rear: 1.05 },
      nose: 0.34, tail: 0.30, suv: 0 }
  },
  {
    id: 'samand', name: 'ایران‌خودرو سمند', en: 'IKCO SAMAND', type: 'sedan',
    top: 185, power: 10.8, grip: 0.88, steer: 2.45, mass: 1.05, drift: 0.64,
    color: 0x1c2a44,
    model: { L: 4.50, W: 1.78, rideH: 0.30, bodyH: 0.66, wheelR: 0.31, track: 0.72,
      cab: { z0: -1.28, z1: 1.02, roofY: 1.44, wB: 0.88, wR: 0.78, front: 0.74, rear: 1.02 },
      nose: 0.36, tail: 0.30, suv: 0 }
  },
  {
    id: 'dena', name: 'ایران‌خودرو دنا پلاس', en: 'IKCO DENA PLUS', type: 'sedan',
    top: 196, power: 12.2, grip: 0.92, steer: 2.4, mass: 1.12, drift: 0.62,
    color: 0xa51818,
    model: { L: 4.56, W: 1.80, rideH: 0.27, bodyH: 0.68, wheelR: 0.32, track: 0.74,
      cab: { z0: -1.32, z1: 1.08, roofY: 1.42, wB: 0.88, wR: 0.76, front: 0.80, rear: 1.08 },
      nose: 0.36, tail: 0.32, suv: 0 }
  },
  {
    id: 'pickup', name: 'پراید وانت', en: 'SAIPA PRIDE PICKUP', type: 'pickup',
    top: 148, power: 8.2, grip: 0.80, steer: 2.5, mass: 0.95, drift: 0.78,
    color: 0xdfe3e6,
    model: { L: 4.34, W: 1.66, rideH: 0.42, bodyH: 0.60, wheelR: 0.30, track: 0.70,
      cab: { z0: -0.35, z1: 1.15, roofY: 1.46, wB: 0.84, wR: 0.74, front: 0.72, rear: 0.55 },
      nose: 0.30, tail: 0.10, suv: 0, bed: 1.85 }
  },
  {
    id: 'haima', name: 'ایران‌خودرو هایما S7', en: 'IKCO HAIMA S7', type: 'suv',
    top: 188, power: 12.5, grip: 0.87, steer: 2.2, mass: 1.32, drift: 0.58,
    color: 0x2f3336,
    model: { L: 4.52, W: 1.86, rideH: 0.46, bodyH: 0.74, wheelR: 0.35, track: 0.78,
      cab: { z0: -1.55, z1: 1.30, roofY: 1.72, wB: 0.90, wR: 0.82, front: 0.66, rear: 0.85 },
      nose: 0.38, tail: 0.34, suv: 1 }
  }
];

export const PAINTS = [
  { c: 0xf2f2f2, n: 'سفید' },
  { c: 0xc9ccd1, n: 'نقره‌ای' },
  { c: 0xa51818, n: 'قرمز' },
  { c: 0x141a26, n: 'مشکی' },
  { c: 0x1c2a44, n: 'سرمه‌ای' }
];

export const AI_COLORS = [0x1fe0d4, 0xffb347, 0xe85d9c];

export const KEYS = {
  gas: ['ArrowUp', 'KeyW'], brake: ['ArrowDown', 'KeyS'],
  left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'],
  hand: ['Space'], cam: ['KeyC'], pause: ['Escape', 'KeyP'], reset: ['KeyR']
};

export function fmtTime(t) {
  if (t == null || !isFinite(t)) return '—';
  const m = Math.floor(t / 60), s = Math.floor(t % 60), d = Math.floor((t % 1) * 10);
  return `${m}:${String(s).padStart(2, '0')}.${d}`;
}
