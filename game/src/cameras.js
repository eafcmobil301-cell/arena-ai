// Camera rig: chase / hood / cockpit / cinematic with smooth blending
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core";
import { damp, clamp } from "./utils.js";

export const CAMERA_MODES = [
  { id: "chase", label: "تعقیبی" },
  { id: "hood", label: "کاپوت" },
  { id: "cockpit", label: "کابین" },
  { id: "cinematic", label: "سینمایی" },
];

export class CameraRig {
  constructor(camera, scene) {
    this.camera = camera;
    this.scene = scene;
    this.mode = "chase";
    this._pos = new Vector3(0, 5, -10);
    this._look = new Vector3();
    this._cinT = 0;
    this._shake = 0;
    this._blend = 1; // 1 = snapping (first frame)
  }

  setMode(mode) {
    if (this.mode === mode) return;
    this.mode = mode;
    this._blend = 0;
  }

  cycle() {
    const i = CAMERA_MODES.findIndex((m) => m.id === this.mode);
    this.setMode(CAMERA_MODES[(i + 1) % CAMERA_MODES.length].id);
    return this.mode;
  }

  /** Called every frame with the player vehicle. */
  update(dt, vehicle, input) {
    const cam = this.camera;
    const chassis = vehicle.chassis;
    const rot = chassis.rotationQuaternion || Quaternion.Identity();
    const pos = chassis.position;
    const world = chassis.getWorldMatrix();

    const fwd = vehicle.forwardWorld();
    const up = Vector3.TransformNormal(new Vector3(0, 1, 0), Matrix.Compose(Vector3.One(), rot, Vector3.Zero()));
    const speedKmh = vehicle.speedKmh;

    let desiredPos;
    let desiredLook;
    let fovTarget = 0.92; // ~53°

    if (this.mode === "chase") {
      const anchor = vehicle.getChaseAnchor();
      desiredPos = Vector3.TransformCoordinates(anchor, world);
      // speed pulls the camera back and adds slight drift yaw lag
      const back = clamp(speedKmh / 190, 0, 1);
      desiredPos.addInPlace(fwd.scale(-back * 2.2));
      desiredPos.addInPlace(up.scale(back * 0.35));
      // lateral lag during drift
      const lat = Vector3.Dot(vehicle.chassis.getWorldMatrix().getTranslation ? Vector3.Zero() : Vector3.Zero(), Vector3.Zero());
      void lat;
      desiredLook = pos.add(fwd.scale(6)).add(new Vector3(0, 0.9, 0));
      fovTarget = 0.9 + back * 0.18;
      this._pos = Vector3.Lerp(this._pos, desiredPos, 1 - Math.exp(-6.5 * dt));
      this._look = Vector3.Lerp(this._look, desiredLook, 1 - Math.exp(-9 * dt));
    } else if (this.mode === "hood") {
      const anchor = vehicle.getHoodAnchor();
      desiredPos = Vector3.TransformCoordinates(anchor, world);
      desiredLook = pos.add(fwd.scale(30)).add(new Vector3(0, 0.4, 0));
      this._pos = Vector3.Lerp(this._pos, desiredPos, 1 - Math.exp(-30 * dt));
      this._look = Vector3.Lerp(this._look, desiredLook, 1 - Math.exp(-22 * dt));
      fovTarget = 1.0;
    } else if (this.mode === "cockpit") {
      const anchor = vehicle.getCockpitAnchor();
      desiredPos = Vector3.TransformCoordinates(anchor, world);
      // look far ahead, slightly toward apex of steering
      const steer = input ? input.steer : 0;
      const lookDir = fwd.scale(1).add(up.scale(-0.06));
      const rightV = Vector3.Cross(up, fwd).normalize();
      lookDir.addInPlace(rightV.scale(steer * 0.35));
      desiredLook = desiredPos.add(lookDir.scale(28));
      this._pos = Vector3.Lerp(this._pos, desiredPos, 1 - Math.exp(-40 * dt));
      this._look = Vector3.Lerp(this._look, desiredLook, 1 - Math.exp(-30 * dt));
      fovTarget = 1.12;
    } else {
      // cinematic: slow orbit around the car
      this._cinT += dt * 0.35;
      const r = 7.5 + Math.sin(this._cinT * 0.6) * 1.5;
      desiredPos = new Vector3(
        pos.x + Math.cos(this._cinT) * r,
        pos.y + 2.6 + Math.sin(this._cinT * 0.8) * 0.8,
        pos.z + Math.sin(this._cinT) * r
      );
      desiredLook = pos.add(new Vector3(0, 0.6, 0));
      this._pos = Vector3.Lerp(this._pos, desiredPos, 1 - Math.exp(-4 * dt));
      this._look = Vector3.Lerp(this._look, desiredLook, 1 - Math.exp(-6 * dt));
      fovTarget = 0.85;
    }

    // speed shake (cockpit/hood only, subtle)
    let shake = new Vector3(0, 0, 0);
    if ((this.mode === "cockpit" || this.mode === "hood") && speedKmh > 60) {
      const a = (speedKmh - 60) / 220;
      const t = performance.now() / 1000;
      shake = new Vector3(
        Math.sin(t * 47.3) * 0.012 * a,
        Math.cos(t * 39.7) * 0.012 * a,
        0
      );
    }

    cam.position.copyFrom(this._pos).addInPlace(shake);
    cam.setTarget(this._look);
    cam.fov = damp(cam.fov || fovTarget, fovTarget, 4, dt);

    // keep the camera above ground
    if (cam.position.y < 0.6) cam.position.y = 0.6;
    void this._blend;
    void this._shake;
  }
}
