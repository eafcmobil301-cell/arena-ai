// Raycast vehicle physics on Havok: suspension, tire grip, gearbox, drift, cockpit
import {
  Color3,
  Matrix,
  MeshBuilder,
  PBRMaterial,
  PhysicsAggregate,
  PhysicsRaycastResult,
  PhysicsShapeType,
  Quaternion,
  SceneLoader,
  StandardMaterial,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import "@babylonjs/loaders";
import { clamp, damp, reparentPreserve, subtreeBounds, tintModel } from "./utils.js";

const UP = new Vector3(0, 1, 0);
const TRAVEL = 0.18; // suspension travel (m)
const SUSP_K = 46000;
const SUSP_C = 2400;

export class Vehicle {
  /**
   * Load a GLB car, normalize scale/orientation/ground, rig wheels, add physics.
   */
  static async loadGLB(scene, spec, colorHex) {
    const result = await SceneLoader.ImportMeshAsync("", spec.model, "", scene);
    const v = new Vehicle(scene, spec);

    const all = [...result.meshes, ...(result.transformNodes || [])];
    const seen = new Set();
    const uniq = [];
    for (const n of all) {
      if (!seen.has(n)) {
        seen.add(n);
        uniq.push(n);
      }
    }

    // wheel group candidates by name
    const wheelNodes = uniq.filter((n) => /wheel/i.test(n.name || "") && !/material/i.test(n.name || ""));
    // overall bounds (pre-normalization)
    let min = null;
    let max = null;
    for (const m of result.meshes) {
      if (m.getTotalVertices && m.getTotalVertices() === 0) continue;
      m.computeWorldMatrix(true);
      const bi = m.getBoundingInfo();
      if (!bi) continue;
      const bb = bi.boundingBox;
      if (!min) {
        min = bb.minimumWorld.clone();
        max = bb.maximumWorld.clone();
      } else {
        min = Vector3.Minimize(min, bb.minimumWorld);
        max = Vector3.Maximize(max, bb.maximumWorld);
      }
    }
    if (!min) throw new Error("empty car model: " + spec.model);

    // front direction from wheel names
    const fronts = wheelNodes.filter((n) => spec.frontRe.test(n.name)).map((n) => subtreeBounds(n)).filter(Boolean);
    const rears = wheelNodes.filter((n) => spec.rearRe.test(n.name)).map((n) => subtreeBounds(n)).filter(Boolean);
    let frontVec = new Vector3(0, 0, 1);
    if (fronts.length && rears.length) {
      const fc = fronts.reduce((a, b) => a.add(b.center), new Vector3()).scale(1 / fronts.length);
      const rc = rears.reduce((a, b) => a.add(b.center), new Vector3()).scale(1 / rears.length);
      const f = fc.subtract(rc);
      f.y = 0;
      if (f.lengthSquared() > 0.02) frontVec = f.normalize();
    }

    // wrapper node: normalize scale + rotation + ground offset here
    const carRoot = new TransformNode("carRoot_" + spec.id, scene);
    const tops = uniq.filter((n) => !n.parent);
    for (const t of tops) reparentPreserve(t, carRoot);

    // scale: target length along the dominant horizontal axis
    const size = max.subtract(min);
    const alongFront = Math.abs(frontVec.x) > Math.abs(frontVec.z) ? size.x : size.z;
    const currentLen = alongFront > 0.5 ? alongFront : Math.max(size.x, size.z);
    const k = spec.length / Math.max(0.5, currentLen);
    carRoot.scaling.setAll(k);
    carRoot.rotation = new Vector3(0, Math.atan2(-frontVec.x, frontVec.z), 0);

    // ground align (measure, then shift carRoot.position.y)
    scene.renderingCanvas && null;
    let pmin = null;
    let pmax = null;
    for (const m of result.meshes) {
      if (m.getTotalVertices && m.getTotalVertices() === 0) continue;
      m.computeWorldMatrix(true);
      const bi = m.getBoundingInfo();
      if (!bi) continue;
      const bb = bi.boundingBox;
      if (!pmin) {
        pmin = bb.minimumWorld.clone();
        pmax = bb.maximumWorld.clone();
      } else {
        pmin = Vector3.Minimize(pmin, bb.minimumWorld);
        pmax = Vector3.Maximize(pmax, bb.maximumWorld);
      }
    }
    carRoot.position.y = -pmin.y;
    carRoot.computeWorldMatrix(true);

    // final bounds
    let bmin = null;
    let bmax = null;
    for (const m of result.meshes) {
      if (m.getTotalVertices && m.getTotalVertices() === 0) continue;
      m.computeWorldMatrix(true);
      const bi = m.getBoundingInfo();
      if (!bi) continue;
      const bb = bi.boundingBox;
      if (!bmin) {
        bmin = bb.minimumWorld.clone();
        bmax = bb.maximumWorld.clone();
      } else {
        bmin = Vector3.Minimize(bmin, bb.minimumWorld);
        bmax = Vector3.Maximize(bmax, bb.maximumWorld);
      }
    }

    // chassis: invisible physics box, parent of all visuals
    const totalH = Math.max(0.9, bmax.y - bmin.y);
    const ch = totalH * 0.72;
    const cy = bmin.y + totalH * 0.42; // slightly below visual middle
    const chassis = MeshBuilder.CreateBox(
      "chassis_" + spec.id,
      { width: spec.width * 0.94, height: ch, depth: spec.length * 0.94 },
      scene
    );
    chassis.position.set((bmin.x + bmax.x) / 2, cy, (bmin.z + bmax.z) / 2);
    chassis.isVisible = false;
    chassis.isPickable = false;
    v.chassis = chassis;
    v._chassisSize = { w: spec.width * 0.94, h: ch, l: spec.length * 0.94, cy };
    reparentPreserve(carRoot, chassis);
    v.carRoot = carRoot;

    // ---- rig wheels ----
    const cx = (bmin.x + bmax.x) / 2;
    const cz = (bmin.z + bmax.z) / 2;
    const infos = [];
    for (const wn of wheelNodes) {
      const b = subtreeBounds(wn);
      if (!b) continue;
      const dx = b.center.x - cx;
      const dz = b.center.z - cz;
      const halfW = (bmax.x - bmin.x) / 2;
      const halfL = (bmax.z - bmin.z) / 2;
      if (Math.abs(dx) < halfW * 0.3 && Math.abs(dz) < halfL * 0.3) continue; // outlier at center
      infos.push({
        node: wn,
        name: wn.name,
        world: b.center.clone(),
        size: b.size.clone(),
        isFront: spec.frontRe.test(wn.name),
      });
    }
    // fill to 4 by mirroring the diagonal of the missing quadrant
    const quadOf = (c) => `${c.x > cx ? 1 : 0}${c.z > cz ? 1 : 0}`;
    while (infos.length >= 3 && infos.length < 4) {
      const have = new Set(infos.map((i) => quadOf(i.world)));
      const missing = ["00", "01", "10", "11"].find((q) => !have.has(q));
      if (!missing) break;
      const oppQ = `${missing[0] === "1" ? 0 : 1}${missing[1] === "1" ? 0 : 1}`;
      const opp = infos.find((i) => quadOf(i.world) === oppQ);
      if (!opp) break;
      infos.push({
        node: null,
        name: "wheel.mirror." + missing,
        world: new Vector3(2 * cx - opp.world.x, opp.world.y, 2 * cz - opp.world.z),
        size: opp.size.clone(),
        isFront: missing[1] === "1",
      });
    }

    v.wheels = infos.slice(0, 4).map((info) => {
      const local = new Vector3(info.world.x - chassis.position.x, info.world.y - chassis.position.y, info.world.z - chassis.position.z);
      const pivot = new TransformNode("wpivot_" + info.name, scene);
      pivot.parent = chassis;
      pivot.position.copyFrom(local);
      pivot.rotationQuaternion = Quaternion.Identity();
      if (info.node) {
        for (const wm of info.node.getChildMeshes()) {
          reparentPreserve(wm, pivot);
        }
      }
      const maxDim = Math.max(info.size.x, info.size.y, info.size.z);
      const radius = clamp(maxDim * 0.5, 0.24, 0.42);
      return {
        pivot,
        base: local.clone(),
        front: info.isFront || local.z > 0,
        isLeft: local.x < 0,
        radius,
        spin: 0,
        steer: 0,
        compression: TRAVEL * 0.4,
        contact: false,
        lastOffset: TRAVEL * 0.4,
        _attach: null,
      };
    });
    // ensure both axles represented: if all front flags same, use z sign
    if (v.wheels.every((w) => w.front) || v.wheels.every((w) => !w.front)) {
      for (const w of v.wheels) w.front = w.base.z > 0;
    }

    // physics
    v.aggregate = new PhysicsAggregate(chassis, PhysicsShapeType.BOX, { mass: spec.mass, restitution: 0.06, friction: 0.4 }, scene);
    v.body = v.aggregate.body;
    v.body.setLinearDamping(0.1);
    v.body.setAngularDamping(0.6);

    if (colorHex) tintModel(carRoot, colorHex);
    v._buildLights();
    v._buildInterior(spec);
    return v;
  }

  /** Procedural low-poly car for traffic (collides with player). */
  static loadProcedural(scene, colorHex, opts = {}) {
    const spec = {
      id: "traffic",
      length: 4.2,
      width: 1.72,
      height: 1.45,
      wheelbase: 2.5,
      track: 1.44,
      wheelRadius: 0.3,
      mass: 1050,
      maxEngineForce: 4200,
      maxBrakeForce: 7000,
      maxSteer: 0.5,
      drive: "fwd",
      frontRe: /$a/,
      rearRe: /$a/,
      driver: { x: -0.35, y: 1.05, z: 0 },
      colors: [],
      isTraffic: true,
      topSpeed: 130,
      ...opts,
    };
    const v = new Vehicle(scene, spec);
    const chassis = MeshBuilder.CreateBox("tchassis", { width: 1.62, height: 0.8, depth: 4.1 }, scene);
    chassis.position.set(0, 0.74, 0);
    chassis.isVisible = false;
    chassis.isPickable = false;
    v.chassis = chassis;
    v._chassisSize = { w: 1.62, h: 0.8, l: 4.1, cy: 0.74 };
    v.carRoot = chassis;

    const hex = colorHex || "#8899aa";
    const bodyMat = new PBRMaterial("tbody", scene);
    bodyMat.albedoColor = new Color3(
      parseInt(hex.slice(1, 3), 16) / 255,
      parseInt(hex.slice(3, 5), 16) / 255,
      parseInt(hex.slice(5, 7), 16) / 255
    );
    bodyMat.metallic = 0.55;
    bodyMat.roughness = 0.32;
    const body = MeshBuilder.CreateBox("tbodyv", { width: 1.68, height: 0.6, depth: 4.15 }, scene);
    body.material = bodyMat;
    body.parent = chassis;
    body.position.y = 0.1;
    const cabin = MeshBuilder.CreateBox("tcabin", { width: 1.5, height: 0.5, depth: 2.0 }, scene);
    const glass = new PBRMaterial("tglass", scene);
    glass.albedoColor = new Color3(0.03, 0.04, 0.06);
    glass.metallic = 0.9;
    glass.roughness = 0.1;
    cabin.material = glass;
    cabin.parent = chassis;
    cabin.position.set(0, 0.62, -0.15);
    // headlight strips
    const hlMat = new PBRMaterial("thl", scene);
    hlMat.emissiveColor = new Color3(1.4, 1.3, 1.0);
    for (const sx of [-0.55, 0.55]) {
      const hl = MeshBuilder.CreateBox("thlb", { width: 0.32, height: 0.12, depth: 0.05 }, scene);
      hl.material = hlMat;
      hl.parent = chassis;
      hl.position.set(sx, 0.12, 2.08);
    }

    const tire = new StandardMaterial("ttire", scene);
    tire.diffuseColor = new Color3(0.04, 0.04, 0.045);
    const wheels = [];
    const corners = [
      { x: -0.76, z: 1.3, front: true },
      { x: 0.76, z: 1.3, front: true },
      { x: -0.76, z: -1.3, front: false },
      { x: 0.76, z: -1.3, front: false },
    ];
    for (const cn of corners) {
      const pivot = new TransformNode("tpivot", scene);
      pivot.parent = chassis;
      pivot.position.set(cn.x, 0.3 - 0.74, cn.z); // wheel center world y=0.3
      pivot.rotationQuaternion = Quaternion.Identity();
      const wheel = MeshBuilder.CreateCylinder("twheel", { height: 0.24, diameter: 0.6, tessellation: 12 }, scene);
      wheel.rotation.z = Math.PI / 2;
      wheel.material = tire;
      wheel.parent = pivot;
      wheels.push({
        pivot,
        base: pivot.position.clone(),
        front: cn.front,
        isLeft: cn.x < 0,
        radius: 0.3,
        spin: 0,
        steer: 0,
        compression: TRAVEL * 0.4,
        contact: false,
        lastOffset: TRAVEL * 0.4,
        _attach: null,
      });
    }
    v.wheels = wheels;

    v.aggregate = new PhysicsAggregate(chassis, PhysicsShapeType.BOX, { mass: spec.mass, restitution: 0.06, friction: 0.4 }, scene);
    v.body = v.aggregate.body;
    v.body.setLinearDamping(0.1);
    v.body.setAngularDamping(0.6);
    return v;
  }

  constructor(scene, spec) {
    this.scene = scene;
    this.spec = spec;
    this.plugin = scene.getPhysicsEngine().getPhysicsPlugin();
    this.input = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
    this.gear = 1;
    this.rpm = 900;
    this.speed = 0;
    this.driftScore = 0;
    this.driftCombo = 1;
    this._shiftCd = 0;
    this._reverseHold = 0;
    this._ray = new PhysicsRaycastResult();
    this._disposed = false;
    this.isPlayer = false;
    this._drifting = false;
    this._driftGain = 0;
    this.steerWheel = null;
    this._brakeMat = null;
    this._interior = null;
  }

  _gy(h) {
    // ground-relative height -> chassis-local (center origin)
    return h - this._chassisSize.cy;
  }

  _buildLights() {
    const scene = this.scene;
    const blMat = new PBRMaterial("brakeMat_" + this.spec.id, scene);
    blMat.emissiveColor = new Color3(0.5, 0.02, 0.02);
    blMat.albedoColor = new Color3(0.2, 0.02, 0.02);
    for (const sx of [-0.5, 0.5]) {
      const bl = MeshBuilder.CreateBox("brakelight", { width: 0.34, height: 0.13, depth: 0.06 }, scene);
      bl.material = blMat;
      bl.parent = this.chassis;
      bl.position.set(sx, this._gy(0.62), -this._chassisSize.l / 2 - 0.02);
    }
    this._brakeMat = blMat;
  }

  _buildInterior(spec) {
    const scene = this.scene;
    const interior = new TransformNode("interior_" + spec.id, scene);
    interior.parent = this.chassis;

    const dark = new PBRMaterial("dashMat_" + spec.id, scene);
    dark.albedoColor = new Color3(0.05, 0.05, 0.055);
    dark.roughness = 0.85;
    dark.metallic = 0.05;

    const dash = MeshBuilder.CreateBox("dash", { width: spec.width * 0.9, height: 0.24, depth: 0.46 }, scene);
    dash.material = dark;
    dash.parent = interior;
    dash.position.set(0, this._gy(0.82), spec.length * 0.19);

    const wheelMat = new PBRMaterial("swMat_" + spec.id, scene);
    wheelMat.albedoColor = new Color3(0.07, 0.07, 0.08);
    wheelMat.roughness = 0.6;
    const sw = MeshBuilder.CreateTorus("steering", { diameter: 0.36, thickness: 0.045, tessellation: 20 }, scene);
    sw.material = wheelMat;
    sw.parent = interior;
    sw.position.set(spec.driver.x, this._gy(0.97), spec.length * 0.13);
    sw.rotation.x = Math.PI / 2 - 0.6;
    const spoke = MeshBuilder.CreateBox("spoke", { width: 0.28, height: 0.03, depth: 0.03 }, scene);
    spoke.material = wheelMat;
    spoke.parent = sw;
    const spoke2 = MeshBuilder.CreateBox("spoke2", { width: 0.03, height: 0.28, depth: 0.03 }, scene);
    spoke2.material = wheelMat;
    spoke2.parent = sw;
    this.steerWheel = sw;

    for (const sx of [spec.driver.x, -spec.driver.x]) {
      const seat = MeshBuilder.CreateBox("seatback", { width: 0.44, height: 0.56, depth: 0.12 }, scene);
      seat.material = dark;
      seat.parent = interior;
      seat.position.set(sx, this._gy(0.62), spec.length * 0.01);
      const cushion = MeshBuilder.CreateBox("cushion", { width: 0.44, height: 0.14, depth: 0.44 }, scene);
      cushion.material = dark;
      cushion.parent = interior;
      cushion.position.set(sx, this._gy(0.38), spec.length * 0.01 - 0.26);
    }

    const mirrorMat = new PBRMaterial("mirrorMat_" + spec.id, scene);
    mirrorMat.albedoColor = new Color3(0.4, 0.43, 0.47);
    mirrorMat.metallic = 1;
    mirrorMat.roughness = 0.05;
    const mirror = MeshBuilder.CreateBox("mirror", { width: 0.3, height: 0.07, depth: 0.04 }, scene);
    mirror.material = mirrorMat;
    mirror.parent = interior;
    mirror.position.set(0, this._gy(1.3), spec.length * 0.185);

    this._interior = interior;
  }

  /** Anchors (chassis-local, center origin) */
  getCockpitAnchor() {
    const s = this.spec;
    return new Vector3(s.driver.x, this._gy(s.driver.y + 0.06), s.driver.z);
  }

  getHoodAnchor() {
    const s = this.spec;
    return new Vector3(0, this._gy(s.height * 0.82), s.length * 0.3);
  }

  getChaseAnchor() {
    const s = this.spec;
    return new Vector3(0, this._gy(s.height + 0.75), -s.length * 1.45);
  }

  setPaint(hex) {
    tintModel(this.carRoot, hex);
  }

  update(dt, input) {
    if (this._disposed || !this.body) return;
    dt = Math.min(Math.max(dt, 1e-4), 1 / 30);
    const spec = this.spec;
    this.input = input || this.input;
    const body = this.body;
    const chassis = this.chassis;

    const rot = chassis.rotationQuaternion || Quaternion.Identity();
    const pos = chassis.position;
    const chassisWorld = chassis.getWorldMatrix();

    const fwd = Vector3.TransformNormal(new Vector3(0, 0, 1), Matrix.Compose(Vector3.One(), rot, Vector3.Zero()));
    fwd.y = 0;
    if (fwd.lengthSquared() < 1e-6) fwd.set(0, 0, 1);
    fwd.normalize();
    const up = Vector3.TransformNormal(UP, Matrix.Compose(Vector3.One(), rot, Vector3.Zero()));
    const right = Vector3.Cross(up, fwd).normalize();

    const linVel = body.getLinearVelocity() || Vector3.Zero();
    const angVel = body.getAngularVelocity() || Vector3.Zero();
    const speedFwd = Vector3.Dot(linVel, fwd);
    this.speed = speedFwd;
    const kmh = Math.abs(speedFwd) * 3.6;

    // ---------- gearbox ----------
    this._shiftCd -= dt;
    if (input.brake > 0.4 && speedFwd < 0.6 && input.throttle < 0.1) this._reverseHold += dt;
    else this._reverseHold = Math.max(0, this._reverseHold - dt * 2);
    if (this._reverseHold > 0.35 && this.gear !== -1) {
      this.gear = -1;
      this._shiftCd = 0.5;
    }
    if (this.gear === -1 && input.throttle > 0.3 && speedFwd > -0.3) {
      this.gear = 1;
      this._reverseHold = 0;
      this._shiftCd = 0.4;
    }
    if (this.gear > 0 && this._shiftCd <= 0) {
      const thresholds = [0, 30, 55, 82, 110];
      let g = 1;
      for (let i = 0; i < thresholds.length; i++) if (kmh >= thresholds[i]) g = i + 1;
      if (g > this.gear) {
        this.gear = g;
        this._shiftCd = 0.35;
      } else if (g < this.gear - 1) {
        this.gear = Math.max(1, g);
        this._shiftCd = 0.3;
      }
    }

    // rpm
    const gearLo = [0, 30, 55, 82, 110, 140];
    let rpmTarget;
    if (this.gear === -1) rpmTarget = 1100 + Math.abs(speedFwd) * 2400;
    else if (this.gear === 0) rpmTarget = 900 + input.throttle * 4600;
    else {
      const lo = gearLo[this.gear - 1];
      const hi = gearLo[this.gear] || 175;
      const t = clamp((kmh - lo) / Math.max(1, hi - lo), 0, 1);
      rpmTarget = 1000 + t * 5400 + input.throttle * 300;
    }
    this.rpm = damp(this.rpm, clamp(rpmTarget, 850, 7100), 9, dt);

    // ---------- engine force ----------
    const speedFactor = clamp(1 - Math.pow(kmh / (spec.topSpeed + 30), 2.2), 0.04, 1);
    const rpmFactor = clamp(1.15 - Math.pow((this.rpm - 4700) / 3600, 2), 0.3, 1);
    let engineF = 0;
    if (this.gear === -1) engineF = -input.throttle * spec.maxEngineForce * 0.7 * speedFactor;
    else if (this.gear > 0) engineF = input.throttle * spec.maxEngineForce * speedFactor * rpmFactor;

    // steering (speed sensitive)
    const steerAngle = input.steer * spec.maxSteer * (1 / (1 + kmh * 0.035));

    // ---------- wheels ----------
    const g = 9.81;
    const massPerWheel = (spec.mass * Math.abs(GRAVITY_VAL)) / 4;
    let grounded = 0;
    let slipSum = 0;
    let slipN = 0;
    const rayFrom = new Vector3();
    const rayTo = new Vector3();

    for (const w of this.wheels) {
      const attachLocal = new Vector3(w.base.x, w.base.y + TRAVEL, w.base.z);
      Vector3.TransformCoordinatesToRef(attachLocal, chassisWorld, rayFrom);
      const down = up.scale(-1);
      const rayLen = TRAVEL + w.radius + 0.12;
      rayTo.copyFrom(rayFrom).addInPlace(down.scale(rayLen));

      this._ray.reset(rayFrom, rayTo);
      this.plugin.raycast(rayFrom, rayTo, this._ray, { ignoreBody: this.body });

      let wheelOffset = TRAVEL;
      let contactPoint = null;
      let normal = up.clone();
      if (this._ray.hasHit) {
        const d = this._ray.hitDistance - w.radius;
        wheelOffset = clamp(d, 0, TRAVEL);
        contactPoint = rayFrom.add(down.scale(this._ray.hitDistance));
        normal = (this._ray.hitNormal || UP).clone();
        grounded++;
        w.contact = true;
      } else {
        w.contact = false;
      }
      const comp = TRAVEL - wheelOffset;
      const compVel = (w.lastOffset - wheelOffset) / dt;
      w.lastOffset = wheelOffset;
      w.compression = comp;
      let suspF = 0;
      if (w.contact) {
        suspF = clamp(SUSP_K * comp + SUSP_C * compVel, 0, SUSP_K * TRAVEL * 2.2);
        const suspDir = Vector3.Lerp(up, normal, 0.4).normalize();
        body.applyForce(suspDir.scale(suspF), rayFrom);
        w._attach = rayFrom.clone();
      } else {
        w._attach = null;
      }

      if (w.contact && contactPoint) {
        const r = contactPoint.subtract(pos);
        const vAt = linVel.add(Vector3.Cross(angVel, r));
        const yaw = w.front ? steerAngle : 0;
        const wheelFwd = fwd.scale(Math.cos(yaw)).add(right.scale(Math.sin(yaw)));
        const wheelRight = Vector3.Cross(normal, wheelFwd).normalize();
        if (Vector3.Dot(wheelRight, right) < 0) wheelRight.scaleInPlace(-1);
        const vFwd = Vector3.Dot(vAt, wheelFwd);
        const vLat = Vector3.Dot(vAt, wheelRight);

        const load = Math.max(400, suspF + massPerWheel * 0.55);

        let latMu = spec.isTraffic ? 1.7 : 1.45;
        if (input.handbrake > 0.5 && !w.front) latMu = 0.32;
        let fLat = -vLat * load * latMu * 0.6;
        fLat = clamp(fLat, -latMu * load, latMu * load);

        let fFwd = 0;
        if (w.front) fFwd += engineF / 2; // FWD split across fronts
        fFwd += -vFwd * 16; // rolling resistance
        const brakeEach = (input.brake * spec.maxBrakeForce) / 4;
        if (Math.abs(vFwd) > 0.2) fFwd += -Math.sign(vFwd) * brakeEach;
        else if (input.brake > 0.1 && input.throttle < 0.1 && this.gear !== -1) fFwd += -vFwd * 3500;
        if (input.handbrake > 0.5 && !w.front) fFwd += -Math.sign(vFwd) * spec.maxBrakeForce * 0.45;
        const maxFwd = 1.35 * load;
        fFwd = clamp(fFwd, -maxFwd, maxFwd);

        body.applyForce(wheelFwd.scale(fFwd).add(wheelRight.scale(fLat)), contactPoint);

        const slipAngle = Math.abs(Math.atan2(vLat, Math.abs(vFwd) + 0.6));
        if (slipAngle > 0.2 && kmh > 22) {
          slipSum += slipAngle;
          slipN++;
        }
      }

      // visual: wheel center = attach - wheelOffset along up
      w.pivot.position.set(w.base.x, w.base.y + TRAVEL - wheelOffset, w.base.z);
      w.steer = w.front ? steerAngle : 0;
      w.spin += (speedFwd / Math.max(0.2, w.radius)) * dt;
      const yawQ = Quaternion.RotationAxis(UP, w.steer);
      const spinQ = Quaternion.RotationAxis(new Vector3(1, 0, 0), -w.spin);
      w.pivot.rotationQuaternion = yawQ.multiply(spinQ);
    }

    // ---------- anti-roll bars ----------
    const lefts = this.wheels.filter((w) => w.isLeft && w._attach);
    const rights = this.wheels.filter((w) => !w.isLeft && w._attach);
    const nPairs = Math.min(lefts.length, rights.length);
    for (let i = 0; i < nPairs; i++) {
      const diff = lefts[i].compression - rights[i].compression;
      const f = diff * 24000;
      body.applyForce(up.scale(-f), lefts[i]._attach);
      body.applyForce(up.scale(f), rights[i]._attach);
    }

    // ---------- downforce ----------
    const spd2 = linVel.lengthSquared();
    if (spd2 > 20) body.applyForce(up.scale(-spd2 * 2.4), pos);

    // ---------- upright assist (low speed) ----------
    if (spd2 < 10 && grounded >= 1) {
      const tilt = Vector3.Cross(up, UP);
      if (tilt.lengthSquared() > 0.002) body.applyTorque(tilt.scale(4200));
    }

    // angular velocity clamp
    if (angVel.length() > 4.5) body.setAngularVelocity(angVel.scale(4.5 / angVel.length()));

    // ---------- cosmetics ----------
    const braking = input.brake > 0.05 || input.handbrake > 0.5;
    if (this._brakeMat) {
      this._brakeMat.emissiveColor = braking ? new Color3(1.8, 0.05, 0.05) : new Color3(0.4, 0.015, 0.015);
    }
    if (this.steerWheel) this.steerWheel.rotation.z = -steerAngle * 1.7;

    // ---------- drift scoring ----------
    if (slipN > 0) {
      const avg = slipSum / slipN;
      const gain = avg * kmh * dt * 4;
      this.driftCombo = Math.min(5, this.driftCombo + dt * 0.45);
      this.driftScore += gain * this.driftCombo;
      this._drifting = true;
      this._driftGain = gain * this.driftCombo;
    } else {
      this._drifting = false;
      this.driftCombo = Math.max(1, this.driftCombo - dt * 1.1);
      this._driftGain = 0;
    }

    if (pos.y < -8) this.reset();
  }

  reset(pose) {
    if (!this.body) return;
    if (pose) {
      this.chassis.position.copyFrom(pose.pos);
      this.chassis.rotationQuaternion = Quaternion.RotationAxis(UP, pose.heading || 0);
      this.chassis.computeWorldMatrix(true);
    }
    this.body.setLinearVelocity(Vector3.Zero());
    this.body.setAngularVelocity(Vector3.Zero());
    for (const w of this.wheels) {
      w.lastOffset = TRAVEL * 0.4;
      w.spin = 0;
    }
    this.gear = 1;
    this._reverseHold = 0;
  }

  get speedKmh() {
    return Math.abs(this.speed) * 3.6;
  }

  get gearLabel() {
    if (this.gear === -1) return "R";
    if (this.gear === 0) return "N";
    return String(this.gear);
  }

  forwardWorld() {
    const rot = this.chassis.rotationQuaternion || Quaternion.Identity();
    const f = Vector3.TransformNormal(new Vector3(0, 0, 1), Matrix.Compose(Vector3.One(), rot, Vector3.Zero()));
    f.y = 0;
    if (f.lengthSquared() < 1e-6) f.set(0, 0, 1);
    return f.normalize();
  }

  dispose() {
    this._disposed = true;
    try {
      if (this.aggregate) this.aggregate.dispose();
    } catch (e) {
      /* already gone */
    }
    if (this.chassis && !this.chassis.isDisposed()) this.chassis.dispose(false, true);
  }
}

// gravity magnitude used for load estimate (kept in sync with config GRAVITY)
const GRAVITY_VAL = -12.5;
