// Headless smoke test: track geometry, car models, physics, AI
import * as THREE from 'three';
import { buildTrack } from '../web/src/track.js';
import { buildCar } from '../web/src/car.js';
import { CARS } from '../web/src/config.js';
import { Vehicle, stepWorld, AIController } from '../web/src/physics.js';

let failures = 0;
function ok(cond, msg) {
  if (cond) console.log('✅', msg);
  else { console.log('❌', msg); failures++; }
}
function dummyTex() {
  const t = {
    repeat: { set() {}, copy() {} }, wrapS: 0, wrapT: 0, colorSpace: '',
    needsUpdate: true, dispose() {}, clone: () => dummyTex(), copy: () => t
  };
  return t;
}
const T = new Proxy({}, {
  get: (t, k) => {
    if (k === 'logo') return null;
    if (k === 'facade') return () => ({ map: dummyTex(), emissive: dummyTex() });
    return () => dummyTex();
  }
});

// ---- track ----
const track = buildTrack(T);
ok(track.length > 700 && track.length < 3000, `track length ${track.length.toFixed(0)}m`);
ok(track.samples.length === 720, `samples ${track.samples.length}`);
let nanCount = 0;
for (const s of track.samples) {
  if (!isFinite(s.pos.x) || !isFinite(s.pos.z) || !isFinite(s.heading) || !isFinite(s.curv)) nanCount++;
}
ok(nanCount === 0, `track samples finite (${nanCount} bad)`);
const midLat = track.lateral(track.samples[300].pos, 300);
ok(Math.abs(midLat) < 0.01, `lateral offset at centerline = ${midLat.toFixed(3)}`);

// ---- cars ----
for (const cfg of CARS) {
  const mesh = buildCar(cfg, 0xffffff);
  let verts = 0, bad = 0;
  mesh.traverse(o => {
    if (o.geometry && o.geometry.attributes.position) {
      verts += o.geometry.attributes.position.count;
      const arr = o.geometry.attributes.position.array;
      for (let i = 0; i < arr.length; i++) if (!isFinite(arr[i])) { bad++; break; }
    }
  });
  ok(bad === 0 && verts > 3000 && mesh.userData.wheels.length === 4,
    `${cfg.en}: ${verts} verts, ${mesh.userData.wheels.length} wheels, bad=${bad}`);
}

// ---- physics: straight acceleration (start straight ≈ 60m) ----
const v = new Vehicle(CARS[0], track);
v.placeAtStart(6, 0);
const p0 = { x: v.pos.x, z: v.pos.z };
v.input.throttle = 1;
for (let i = 0; i < 360; i++) stepWorld(1 / 120, [v]); // 3s
const dist = Math.hypot(v.pos.x - p0.x, v.pos.z - p0.z);
ok(isFinite(v.pos.x) && dist > 25, `accelerated ${dist.toFixed(0)}m in 3s, speed ${v.speedKmh.toFixed(0)} km/h`);
ok(v.speedKmh > 70 && v.speedKmh <= CARS[0].top + 2, `speed within limits (${v.speedKmh.toFixed(0)}/${CARS[0].top})`);

// ---- physics: steering changes heading ----
const v2 = new Vehicle(CARS[1], track);
v2.placeAtStart(6, 0);
const h0 = v2.heading;
v2.input.throttle = 1; v2.input.steer = 1;
for (let i = 0; i < 240; i++) stepWorld(1 / 120, [v2]);
ok(Math.abs(v2.heading - h0) > 0.2, `steering changed heading by ${(v2.heading - h0).toFixed(2)} rad`);

// ---- AI race simulation ----
const cars = [];
const aiList = [];
for (let i = 0; i < 4; i++) {
  const vv = new Vehicle(CARS[i], track);
  vv.placeAtStart(6 + (i % 2) * 5, i % 2 ? 2.1 : -2.1);
  cars.push(vv);
  if (i > 0) aiList.push(new AIController(vv, track, { skill: 0.9, lane: i % 2 ? 2 : -2 }));
}
cars[0].input.throttle = 1;
let offroadFrames = 0, maxLat = 0;
for (let f = 0; f < 2400; f++) { // 20s
  for (const ai of aiList) ai.update(1 / 60, cars);
  stepWorld(1 / 120, cars);
  for (const c of cars) {
    const lat = Math.abs(track.lateral(c.pos, track.nearestIndex(c.pos, c.hint)));
    maxLat = Math.max(maxLat, lat);
    if (lat > track.wallDist + 0.6) offroadFrames++;
  }
}
ok(cars.every(c => isFinite(c.pos.x) && isFinite(c.pos.z)), 'all cars finite after 20s');
ok(offroadFrames === 0, `no wall tunneling (max lateral ${maxLat.toFixed(2)}m)`);
ok(cars.slice(1).every(c => c.progress > 200), `AI progressed: ${cars.slice(1).map(c => c.progress.toFixed(0)).join(', ')}m`);

console.log(failures === 0 ? '\n🎯 ALL SMOKE TESTS PASSED' : `\n💥 ${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
