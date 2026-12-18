// Race logic: checkpoints, rivals AI, traffic, positions, results
import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  Vector3,
} from "@babylonjs/core";
import { Vehicle } from "./vehicle.js";
import { clamp } from "./utils.js";

const TRAFFIC_COLORS = ["#9aa3ad", "#2b3a55", "#7a1f2b", "#c9ccd1", "#274a3a", "#54406e", "#b9b2a2"];

export class RaceManager {
  /**
   * @param {object} opts {scene, mode, route, spawnPoints, quality, playerSpec, color, onFinish, city}
   */
  constructor(opts) {
    this.scene = opts.scene;
    this.mode = opts.mode;
    this.route = opts.route;
    this.spawnPoints = opts.spawnPoints;
    this.quality = opts.quality;
    this.onFinish = opts.onFinish;
    this.city = opts.city;
    this.time = 0;
    this.cpIndex = 0;
    this.rivals = [];
    this.traffic = [];
    this.markers = [];
    this.finished = false;
    this.started = false;
    this.totalCps = this.route.length;
    this.positionText = "";
    this.cpText = "";
    this.nextCp = this.route[0];
    this._buildMarkers();
    if (this.mode === "sprint") this._spawnRivals(opts);
    if (this.mode !== "none") this._spawnTraffic(this.quality.traffic);
  }

  _buildMarkers() {
    const scene = this.scene;
    for (let i = 0; i < this.route.length; i++) {
      const p = this.route[i];
      const ring = MeshBuilder.CreateTorus(
        `cp${i}`,
        { diameter: 9, thickness: 0.35, tessellation: 24 },
        scene
      );
      ring.position.copyFrom(p);
      ring.position.y = 4.6;
      const next = this.route[(i + 1) % this.route.length];
      const dir = next.subtract(p);
      const heading = Math.atan2(dir.x, dir.z);
      ring.rotationQuaternion = null;
      ring.rotation.set(Math.PI / 2, heading, 0);
      const mat = new StandardMaterial(`cpMat${i}`, scene);
      mat.emissiveColor = i === 0 ? new Color3(0.2, 1, 0.4) : new Color3(0.15, 0.7, 1);
      mat.diffuseColor = Color3.Black();
      mat.specularColor = Color3.Black();
      mat.alpha = 0.85;
      ring.material = mat;
      ring.isPickable = false;
      this.markers.push({ mesh: ring, mat, index: i });

      // finish banner text on start/finish
      if (i === 0) {
        const banner = MeshBuilder.CreatePlane("finishBanner", { width: 12, height: 2.4 }, scene);
        banner.position.copyFrom(p);
        banner.position.y = 6.4;
        banner.rotation.y = heading;
        const tex = new DynamicTexture("finishTex", { width: 512, height: 96 }, scene, true);
        const ctx = tex.getContext();
        ctx.fillStyle = "rgba(0,0,0,0.75)";
        ctx.fillRect(0, 0, 512, 96);
        ctx.font = "bold 64px Vazirmatn, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#38e1ff";
        ctx.shadowColor = "#38e1ff";
        ctx.shadowBlur = 22;
        ctx.fillText("پایان مسابقه", 256, 50);
        tex.update(false);
        const bmat = new StandardMaterial("finishMat", scene);
        bmat.emissiveTexture = tex;
        bmat.diffuseColor = Color3.Black();
        bmat.specularColor = Color3.Black();
        bmat.backFaceCulling = false;
        banner.material = bmat;
        banner.isPickable = false;
      }
    }
  }

  async _spawnRivals(opts) {
    const specs = [opts.playerSpec, opts.playerSpec, opts.playerSpec];
    const names = ["آرش", "سارا", "نوید"];
    const colors = ["#b3121f", "#1b3f8f", "#e0a712"];
    for (let i = 0; i < 3; i++) {
      const sp = this.spawnPoints[(i + 1) % this.spawnPoints.length];
      try {
        const v = await Vehicle.loadGLB(this.scene, specs[i], colors[i]);
        v.reset({ pos: sp.pos.clone(), heading: sp.heading });
        v.isPlayer = false;
        v.aiSkill = 0.72 + i * 0.08;
        v.aiName = names[i];
        v.aiCp = 0;
        this.rivals.push(v);
      } catch (e) {
        console.warn("rival load failed", e);
      }
    }
  }

  _spawnTraffic(count) {
    if (!this.city || !this.city.roads || !count) return;
    const roads = this.city.roads;
    for (let i = 0; i < count; i++) {
      const color = TRAFFIC_COLORS[i % TRAFFIC_COLORS.length];
      const v = Vehicle.loadProcedural(this.scene, color);
      v.isTraffic = true;
      const lane = this._randomLane(roads);
      v.aiLane = lane;
      v.aiSpeed = 8 + Math.random() * 8; // m/s
      this._placeOnLane(v, Math.random());
      this.traffic.push(v);
    }
  }

  _randomLane(roads) {
    const rd = roads[Math.floor(Math.random() * roads.length)];
    const dir = Math.random() < 0.5 ? 1 : -1;
    // right-hand traffic offset
    let laneOffset;
    if (rd.axis === "v") laneOffset = rd.offset + (dir > 0 ? 3.5 : -3.5);
    else laneOffset = rd.offset + (dir > 0 ? -3.5 : 3.5); // +X travel: right side = -Z? derive below
    return { rd, dir, laneOffset };
  }

  _lanePoint(lane, t) {
    // t in 0..1 along the road
    const { rd, dir, laneOffset } = lane;
    const span = rd.to - rd.from;
    const along = rd.from + span * t;
    if (rd.axis === "v") {
      // road runs along Z at x=offset; travel dir along Z
      return new Vector3(laneOffset, 0, dir > 0 ? along : rd.to - (along - rd.from));
    }
    // road runs along X at z=offset
    return new Vector3(dir > 0 ? along : rd.to - (along - rd.from), 0, laneOffset);
  }

  _placeOnLane(v, t) {
    const p = this._lanePoint(v.aiLane, t);
    const p2 = this._lanePoint(v.aiLane, Math.min(1, t + 0.02));
    const dir = p2.subtract(p);
    const heading = Math.atan2(dir.x, dir.z);
    v.reset({ pos: new Vector3(p.x, 0.9, p.z), heading });
    v.aiT = t;
  }

  /** Advance timers/markers; call before vehicle updates. */
  preUpdate(dt) {
    if (!this.started || this.finished) return;
    this.time += dt;
    // animate current checkpoint marker
    for (const m of this.markers) {
      if (m.index === this.cpIndex) {
        m.mesh.rotation.z += dt * 1.5;
        const pulse = 0.65 + Math.sin(this.time * 5) * 0.3;
        m.mat.emissiveColor = new Color3(0.2 * pulse, 1 * pulse, 0.5 * pulse);
      }
    }
  }

  /** Check player checkpoint progress. */
  checkPlayer(player) {
    if (!this.started || this.finished || this.mode === "free") return;
    const target = this.route[this.cpIndex];
    const d = Math.hypot(player.chassis.position.x - target.x, player.chassis.position.z - target.z);
    if (d < 9.5) {
      this.cpIndex++;
      const marker = this.markers[this.cpIndex - 1];
      if (marker) {
        marker.mat.emissiveColor = new Color3(0.25, 0.3, 0.35);
      }
      if (this.cpIndex >= this.route.length) {
        this.finished = true;
        if (this.onFinish) this.onFinish({ time: this.time, drift: player.driftScore, place: this._playerPlace(player) });
      } else {
        const nm = this.markers[this.cpIndex];
        if (nm) nm.mat.emissiveColor = new Color3(0.2, 1, 0.4);
        this.nextCp = this.route[this.cpIndex];
      }
    }
    // texts
    const place = this._playerPlace(player);
    if (this.mode === "sprint") {
      this.positionText = `مقام ${toPe(place)}/${toPe(this.rivals.length + 1)}`;
      this.cpText = `چک‌پوینت ${toPe(Math.min(this.cpIndex + 1, this.route.length))}/${toPe(this.route.length)}`;
    } else if (this.mode === "timetrial") {
      this.cpText = `${toPe(Math.min(this.cpIndex + 1, this.route.length))}/${toPe(this.route.length)}`;
      this.positionText = "";
    }
  }

  _playerPlace(player) {
    if (this.mode !== "sprint") return 1;
    const prog = (v) => (v.aiCp !== undefined && v !== player ? v.aiCp + 0 : this.cpIndex);
    let place = 1;
    const myProg = prog(player);
    for (const r of this.rivals) {
      if (r.aiCp > myProg) place++;
      else if (r.aiCp === myProg) {
        // tie-break by distance to next cp
        const myD = distTo(player, this.route[Math.min(this.cpIndex, this.route.length - 1)]);
        const rD = distTo(r, this.route[Math.min(r.aiCp, this.route.length - 1)]);
        if (rD < myD) place++;
      }
    }
    return place;
  }

  /** AI for rivals + traffic. Call per frame. */
  updateAI(dt, player) {
    // rivals follow the route
    for (const r of this.rivals) {
      if (r._disposed) continue;
      const tgtIdx = Math.min(r.aiCp + 1, this.route.length - 1);
      const tgt = this.route[tgtIdx];
      const input = this._steerToward(r, tgt, r.aiSkill);
      // checkpoint pass
      const d = Math.hypot(r.chassis.position.x - this.route[r.aiCp].x, r.chassis.position.z - this.route[r.aiCp].z);
      if (d < 10) r.aiCp = Math.min(r.aiCp + 1, this.route.length - 1);
      // rubber-band: mild catch-up if behind the player
      if (player) {
        const gap = this.cpIndex - r.aiCp;
        if (gap >= 2) input.throttle = 1;
        if (gap <= -2) input.throttle = Math.min(input.throttle, 0.55);
      }
      r.update(dt, input);
      if (r.aiCp >= this.route.length - 1 && this.mode === "sprint") r.finished = true;
    }
    // a rival finished -> end the race for the player too
    if (this.mode === "sprint" && !this.finished && this.rivals.some((r) => r.finished)) {
      this.finished = true;
      if (this.onFinish) {
        this.onFinish({ time: this.time, drift: player.driftScore, place: this._playerPlace(player) });
      }
    }

    // traffic
    for (const t of this.traffic) {
      if (t._disposed) continue;
      const input = { throttle: 0.6, brake: 0, steer: 0, handbrake: 0 };
      // advance lane parameter based on speed
      const laneLen = t.aiLane.rd.to - t.aiLane.rd.from;
      t.aiT += ((t.speed * (t.aiLane.dir > 0 ? 1 : 1)) / Math.max(1, laneLen)) * dt;
      if (t.aiT > 1.08) {
        // respawn on a fresh lane near the player
        t.aiLane = this._randomLane(this.city.roads);
        t.aiT = Math.random() * 0.1;
        this._placeOnLane(t, t.aiT);
        void laneLen;
      } else {
        const p = this._lanePoint(t.aiLane, clamp(t.aiT, 0, 1));
        const p2 = this._lanePoint(t.aiLane, clamp(t.aiT + 0.015, 0, 1));
        const toT = p2.subtract(p);
        const heading = Math.atan2(toT.x, toT.z);
        const desired = this._steerTowardPoint(t, p, heading, 0.9);
        // slow down if something ahead (player or another car)
        const ahead = this._obstacleAhead(t);
        if (ahead < 12) {
          desired.throttle = 0;
          desired.brake = ahead < 6 ? 1 : 0.4;
        } else {
          desired.throttle = clamp((t.aiSpeed - t.speedKmh / 3.6) * 0.4 + 0.5, 0, 1);
        }
        t.update(dt, desired);
      }

      // despawn far away -> respawn ahead of player
      if (player) {
        const dx = t.chassis.position.x - player.chassis.position.x;
        const dz = t.chassis.position.z - player.chassis.position.z;
        if (dx * dx + dz * dz > 260 * 260) {
          t.aiLane = this._randomLane(this.city.roads);
          const f = player.forwardWorld();
          const aheadPos = player.chassis.position.add(f.scale(90 + Math.random() * 60));
          // find nearest lane point roughly: pick random t near that area — simple: random t
          t.aiT = Math.random();
          this._placeOnLane(t, t.aiT);
          void aheadPos;
        }
      }
    }
  }

  _obstacleAhead(t) {
    let minD = 999;
    const f = t.forwardWorld();
    const p = t.chassis.position;
    const check = (o) => {
      if (!o || o === t || !o.chassis || o._disposed) return;
      const dx = o.chassis.position.x - p.x;
      const dz = o.chassis.position.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > 30) return;
      const dot = (dx * f.x + dz * f.z) / (d || 1);
      if (dot > 0.85 && d < minD) minD = d;
    };
    check(this.playerProxy);
    for (const o of this.traffic) check(o);
    for (const r of this.rivals) check(r);
    return minD;
  }

  _steerToward(vehicle, target, skill) {
    const p = vehicle.chassis.position;
    const f = vehicle.forwardWorld();
    const dx = target.x - p.x;
    const dz = target.z - p.z;
    const dist = Math.hypot(dx, dz) || 1;
    const dot = (dx * f.x + dz * f.z) / dist;
    const cross = f.x * dz - f.z * dx;
    const angle = Math.atan2(cross, dot);
    const steer = clamp(-angle * 1.8, -1, 1);
    let throttle = clamp(0.55 + skill * 0.45, 0, 1);
    let brake = 0;
    if (Math.abs(angle) > 0.7) {
      throttle *= 0.35;
      brake = 0.35;
    }
    // slow down near sharp route corners
    if (dist < 16 && Math.abs(angle) > 0.5) brake = 0.5;
    return { throttle, brake, steer, handbrake: 0 };
  }

  _steerTowardPoint(vehicle, point, heading, skill) {
    const p = vehicle.chassis.position;
    const f = vehicle.forwardWorld();
    const dx = point.x - p.x;
    const dz = point.z - p.z;
    const dist = Math.hypot(dx, dz) || 1;
    const dot = (dx * f.x + dz * f.z) / dist;
    const cross = f.x * dz - f.z * dx;
    const angle = Math.atan2(cross, dot);
    void heading;
    void skill;
    return {
      throttle: 0.7,
      brake: 0,
      steer: clamp(-angle * 2.2, -1, 1),
      handbrake: 0,
    };
  }

  dispose() {
    for (const r of this.rivals) r.dispose();
    for (const t of this.traffic) t.dispose();
    for (const m of this.markers) m.mesh.dispose();
    this.rivals = [];
    this.traffic = [];
    this.markers = [];
  }
}

function distTo(v, p) {
  return Math.hypot(v.chassis.position.x - p.x, v.chassis.position.z - p.z);
}

function toPe(n) {
  return String(n).replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d]);
}

void Mesh;
