// Arcade vehicle physics + AI drivers
import * as THREE from 'three';

const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class Vehicle {
  constructor(cfg, track) {
    this.cfg = cfg;
    this.track = track;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.heading = 0;
    this.input = { throttle: 0, brake: 0, steer: 0, hand: false };
    this.events = [];
    this.hint = -1;
    this.prevIdx = 0;
    this.lap = 1;
    this.drift = 0;
    this.offroad = false;
    this.wheelSpin = 0;
    this.steerVis = 0;
    this.visRoll = 0;
    this.visPitch = 0;
    this.finished = false;
    this.isPlayer = false;
    this.lastLapT = 0;
    this.bestLap = null;
    this.finishedAt = null;
  }

  placeAtStart(back, lateral) {
    const tr = this.track, N = tr.samples.length;
    const idx = ((N - back) % N + N) % N;
    const s = tr.samples[idx];
    this.pos.set(s.pos.x + s.side.x * lateral, 0, s.pos.z + s.side.z * lateral);
    this.heading = s.heading;
    this.vel.set(0, 0, 0);
    this.hint = idx; this.prevIdx = idx;
    this.lap = 1; this.finished = false; this.finishedAt = null;
    this.drift = 0; this.wheelSpin = 0; this.steerVis = 0;
    this.visRoll = 0; this.visPitch = 0;
    this.events.length = 0;
  }

  get speedKmh() { return this.vel.length() * 3.6; }
  get forwardSpeed() {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    return this.vel.x * fx + this.vel.z * fz;
  }
  get progress() { return (this.lap - 1) * this.track.length + this.track.samples[this.hint < 0 ? 0 : this.hint].dist; }

  step(dt) {
    const c = this.cfg, tr = this.track, inp = this.input;
    this.events.length = 0;
    const maxV = c.top / 3.6;

    // nearest centerline sample
    let idx = tr.nearestIndex(this.pos, this.hint);
    this.hint = idx;
    let lat = tr.lateral(this.pos, idx);
    let s = tr.samples[idx];

    this.offroad = Math.abs(lat) > tr.hw + 0.2 && Math.abs(lat) < tr.wallDist;

    // basis
    let fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    let rx = Math.cos(this.heading), rz = -Math.sin(this.heading);
    let vF = this.vel.x * fx + this.vel.z * fz;
    let vR = this.vel.x * rx + this.vel.z * rz;

    // engine / brake / drag
    const invMass = 1 / c.mass;
    let a = 0;
    if (inp.throttle > 0) {
      const falloff = Math.max(0.12, 1 - (Math.abs(vF) / maxV) * 0.9);
      a += inp.throttle * c.power * invMass * falloff;
    }
    if (inp.brake > 0) {
      if (vF > 0.4) a -= inp.brake * 15 * invMass;
      else a -= inp.brake * 4.2 * invMass; // reverse
    }
    a -= Math.sign(vF) * ((this.offroad ? 3.2 : 0.5) + (inp.hand && Math.abs(vF) > 1 ? 2.2 : 0)) * invMass;
    a -= vF * Math.abs(vF) * 0.0018 * invMass;
    vF += a * dt;
    if (vF < -7) vF = -7;
    if (vF > maxV) vF += (maxV - vF) * Math.min(1, dt * 2.5);

    // world vel after longitudinal update
    this.vel.set(fx * vF + rx * vR, 0, fz * vF + rz * vR);

    // steering
    const spd = Math.abs(vF);
    const speedF = 1 / (1 + Math.pow(spd * 0.072, 1.6));
    let yaw = inp.steer * c.steer * speedF * (vF >= 0 ? 1 : -1);
    if (inp.hand) yaw *= 1.55;
    this.heading += yaw * dt;

    // re-project + lateral grip
    fx = Math.sin(this.heading); fz = Math.cos(this.heading);
    rx = Math.cos(this.heading); rz = -Math.sin(this.heading);
    vF = this.vel.x * fx + this.vel.z * fz;
    vR = this.vel.x * rx + this.vel.z * rz;

    const grip = c.grip * (this.offroad ? 0.55 : 1) * (inp.hand ? 0.32 : 1);
    vR *= Math.exp(-grip * 6.5 * dt);
    this.vel.set(fx * vF + rx * vR, 0, fz * vF + rz * vR);
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;

    this.drift = Math.atan2(vR, Math.abs(vF) + 0.6);

    // wall collision
    idx = tr.nearestIndex(this.pos, this.hint);
    this.hint = idx;
    lat = tr.lateral(this.pos, idx);
    s = tr.samples[idx];
    if (Math.abs(lat) > tr.wallDist) {
      const sign = Math.sign(lat);
      const over = Math.abs(lat) - tr.wallDist;
      this.pos.x -= s.side.x * sign * over;
      this.pos.z -= s.side.z * sign * over;
      const vr = this.vel.x * s.side.x * sign + this.vel.z * s.side.z * sign;
      if (vr > 0) {
        this.vel.x -= s.side.x * sign * vr * 1.55;
        this.vel.z -= s.side.z * sign * vr * 1.55;
        this.vel.multiplyScalar(0.8);
        if (vr > 3.5) this.events.push({ type: 'wall', power: Math.min(1, vr / 13), x: this.pos.x, z: this.pos.z });
      }
    }
    // rescue if stuck far outside
    if (Math.abs(lat) > 25) {
      const cpos = s.pos;
      this.pos.set(cpos.x, 0, cpos.z);
      this.heading = s.heading;
      this.vel.set(0, 0, 0);
      this.events.push({ type: 'respawn' });
    }

    // lap / progress
    const N = tr.samples.length;
    const fwdDot = s.tan.x * this.vel.x + s.tan.z * this.vel.z;
    if (this.prevIdx > N * 0.85 && idx < N * 0.15 && fwdDot > 0) {
      this.lap++;
      this.events.push({ type: 'lap', lap: this.lap });
    } else if (this.prevIdx < N * 0.15 && idx > N * 0.85 && fwdDot < 0) {
      this.lap = Math.max(1, this.lap - 1);
    }
    this.prevIdx = idx;

    // visuals
    this.wheelSpin += (vF / Math.max(0.2, c.model.wheelR)) * dt;
    this.steerVis += (inp.steer * 0.42 - this.steerVis) * Math.min(1, dt * 10);
    const targetRoll = -this.drift * 0.35 - inp.steer * 0.04 * Math.min(1, spd / 15);
    const targetPitch = clamp(-a * 0.016, -0.06, 0.06);
    this.visRoll += (targetRoll - this.visRoll) * Math.min(1, dt * 7);
    this.visPitch += (targetPitch - this.visPitch) * Math.min(1, dt * 6);
  }
}

export function stepWorld(dt, vehicles) {
  for (const v of vehicles) v.step(dt);
  // car-car collisions
  for (let i = 0; i < vehicles.length; i++) {
    for (let j = i + 1; j < vehicles.length; j++) {
      const a = vehicles[i], b = vehicles[j];
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
      const d2 = dx * dx + dz * dz;
      const R = 4.3;
      if (d2 < R * R && d2 > 1e-8) {
        const d = Math.sqrt(d2), nx = dx / d, nz = dz / d, pen = R - d;
        const ma = a.cfg.mass, mb = b.cfg.mass, tm = ma + mb;
        a.pos.x -= nx * pen * (mb / tm); a.pos.z -= nz * pen * (mb / tm);
        b.pos.x += nx * pen * (ma / tm); b.pos.z += nz * pen * (ma / tm);
        const rvx = b.vel.x - a.vel.x, rvz = b.vel.z - a.vel.z;
        const vn = rvx * nx + rvz * nz;
        if (vn < 0) {
          const imp = -vn * 0.8;
          a.vel.x -= nx * imp * (mb / tm); a.vel.z -= nz * imp * (mb / tm);
          b.vel.x += nx * imp * (ma / tm); b.vel.z += nz * imp * (ma / tm);
          if (-vn > 4.5) {
            const pw = Math.min(1, -vn / 14);
            a.events.push({ type: 'crash', power: pw });
            b.events.push({ type: 'crash', power: pw });
          }
        }
      }
    }
  }
}

export class AIController {
  constructor(vehicle, track, opts = {}) {
    this.v = vehicle;
    this.track = track;
    this.skill = opts.skill ?? 1;
    this.baseLane = opts.lane ?? 0;
    this.phase = Math.random() * 10;
    this.speedScale = 1;
    this.time = 0;
  }

  update(dt, allVehicles) {
    const v = this.v, tr = this.track, c = v.cfg;
    this.time += dt;
    const N = tr.samples.length;
    const segLen = tr.length / N;
    const vF = v.forwardSpeed;
    const spd = Math.abs(vF);

    // lookahead target with lane offset
    const look = clamp(Math.round((7 + spd * 0.55) / segLen), 4, 40);
    const ti = (v.hint + look) % N;
    const ts = tr.samples[ti];
    const lane = this.baseLane + Math.sin(this.time * 0.4 + this.phase) * 0.7;
    const tx = ts.pos.x + ts.side.x * lane;
    const tz = ts.pos.z + ts.side.z * lane;
    const desired = Math.atan2(tx - v.pos.x, tz - v.pos.z);
    let diff = wrapAngle(desired - v.heading);

    // avoidance: car ahead within 9m
    for (const o of allVehicles) {
      if (o === v) continue;
      const dx = o.pos.x - v.pos.x, dz = o.pos.z - v.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 9) {
        const fwd = Math.sin(v.heading) * dx + Math.cos(v.heading) * dz;
        if (fwd > 2 && Math.abs(diff) < 0.7) diff += (v.pos.x - o.pos.x > 0 ? -1 : 1) * 0.18;
      }
    }

    const steer = clamp(diff * 1.9, -1, 1);

    // target speed from curvature ahead
    let curv = 0;
    for (let k = 0; k < 16; k++) curv = Math.max(curv, tr.samples[(v.hint + k) % N].curv);
    const latA = 6.8 * this.skill;
    let vTarget = curv > 1e-4 ? Math.sqrt(latA / curv) : c.top / 3.6;
    vTarget = Math.min(vTarget, c.top / 3.6) * this.speedScale;
    vTarget = Math.max(vTarget, 9);

    let throttle = 0, brake = 0;
    if (vF < vTarget - 0.4) throttle = 1;
    else if (vF > vTarget + 1.6) brake = clamp((vF - vTarget) / 6, 0, 1);
    const hand = Math.abs(diff) > 0.55 && vF > 17;

    v.input.throttle = throttle;
    v.input.brake = brake;
    v.input.steer = steer;
    v.input.hand = hand;
  }
}
