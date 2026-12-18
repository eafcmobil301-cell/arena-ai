// HUD: Persian speedometer, gear, timer, minimap, drift score, touch controls
import { toPersianDigits, formatTimePersian, clamp } from "./utils.js";

// shared input state — listeners bound exactly once for the whole page lifetime
const sharedKeys = {};
const sharedInput = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
let keysBound = false;
let touchBound = false;

export class HUD {
  constructor() {
    this.el = {
      hud: document.getElementById("hud"),
      speedVal: document.getElementById("speedVal"),
      gearVal: document.getElementById("gearVal"),
      rpmFill: document.getElementById("rpmFill"),
      timer: document.getElementById("timer"),
      posInfo: document.getElementById("posInfo"),
      cpInfo: document.getElementById("cpInfo"),
      driftBox: document.getElementById("driftBox"),
      driftScore: document.getElementById("driftScore"),
      driftCombo: document.getElementById("driftCombo"),
      camLabel: document.getElementById("camLabel"),
      speedo: document.getElementById("speedo"),
      minimap: document.getElementById("minimap"),
    };
    this.speedoCtx = this.el.speedo ? this.el.speedo.getContext("2d") : null;
    this.miniCtx = this.el.minimap ? this.el.minimap.getContext("2d") : null;
    this.input = sharedInput;
    this.keys = sharedKeys;
    this._steerHold = 0;
    this._cityData = null;
    this._bindTouch();
    this._bindKeys();
    this._fpsAcc = 0;
    this._fpsN = 0;
    this.fps = 60;
  }

  show() {
    this.el.hud.classList.remove("hidden");
  }

  hide() {
    this.el.hud.classList.add("hidden");
  }

  setCity(data) {
    this._cityData = data;
  }

  _bindTouch() {
    if (touchBound) return;
    touchBound = true;
    const i = sharedInput;
    const bind = (id, on, off) => {
      const el = document.getElementById(id);
      if (!el) return;
      const down = (e) => {
        e.preventDefault();
        el.classList.add("active");
        on();
      };
      const up = (e) => {
        e.preventDefault();
        el.classList.remove("active");
        off();
      };
      el.addEventListener("pointerdown", down);
      el.addEventListener("pointerup", up);
      el.addEventListener("pointercancel", up);
      el.addEventListener("pointerleave", up);
      el.addEventListener("contextmenu", (e) => e.preventDefault());
    };
    let steerTouch = 0;
    bind("ctlSteerL", () => (steerTouch = -1), () => (steerTouch = 0));
    bind("ctlSteerR", () => (steerTouch = 1), () => (steerTouch = 0));
    bind("ctlGas", () => (i.throttle = 1), () => (i.throttle = 0));
    bind("ctlBrake", () => (i.brake = 1), () => (i.brake = 0));
    bind("ctlHB", () => (i.handbrake = 1), () => (i.handbrake = 0));
    this._steerTouchRef = () => steerTouch;
    // expose the touch steer via shared input as well
    setInterval(() => {
      if (steerTouch !== 0) i.steer = steerTouch;
      else if (i.steer === 1 || i.steer === -1) {
        // only clear if it came from touch (keyboard re-asserts every frame anyway)
        i.steer = 0;
      }
    }, 50);
  }

  _bindKeys() {
    if (keysBound) return;
    keysBound = true;
    const k = sharedKeys;
    window.addEventListener("keydown", (e) => {
      k[e.code] = true;
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) e.preventDefault();
    });
    window.addEventListener("keyup", (e) => {
      k[e.code] = false;
    });
    window.addEventListener("blur", () => {
      for (const key of Object.keys(k)) k[key] = false;
    });
  }

  /** Merge keyboard + touch into a per-frame input object. */
  readInput() {
    const k = sharedKeys;
    const i = sharedInput;
    const throttle = Math.max(i.throttle, k.KeyW || k.ArrowUp ? 1 : 0);
    const brake = Math.max(i.brake, k.KeyS || k.ArrowDown ? 1 : 0);
    const handbrake = Math.max(i.handbrake, k.Space ? 1 : 0);
    let steer = i.steer;
    if (k.KeyA || k.ArrowLeft) steer = -1;
    if (k.KeyD || k.ArrowRight) steer = 1;
    return { throttle, brake, steer, handbrake };
  }

  /** Per-frame update. */
  update(dt, ctx) {
    const { vehicle, race, mode, cameraMode } = ctx;
    // fps
    this._fpsAcc += dt;
    this._fpsN++;
    if (this._fpsAcc >= 0.5) {
      this.fps = Math.round(this._fpsN / this._fpsAcc);
      this._fpsAcc = 0;
      this._fpsN = 0;
    }
    if (!vehicle) return;

    const kmh = Math.round(vehicle.speedKmh);
    this.el.speedVal.textContent = toPersianDigits(kmh);
    this.el.gearVal.textContent = vehicle.gearLabel === "R" ? "ع" : vehicle.gearLabel === "N" ? "خ" : toPersianDigits(vehicle.gearLabel);
    const rpmT = clamp((vehicle.rpm - 850) / 6300, 0, 1);
    if (this.el.rpmFill) this.el.rpmFill.style.width = `${(rpmT * 100).toFixed(1)}%`;

    if (race) {
      this.el.timer.textContent = formatTimePersian(race.time);
      this.el.posInfo.textContent = race.positionText || "";
      this.el.cpInfo.textContent = race.cpText || "";
    }

    // drift
    if (vehicle._drifting) {
      this.el.driftBox.classList.add("show");
      this.el.driftScore.textContent = toPersianDigits(Math.round(vehicle.driftScore));
      if (this.el.driftCombo) this.el.driftCombo.textContent = "×" + toPersianDigits(vehicle.driftCombo.toFixed(1));
    } else {
      this.el.driftBox.classList.remove("show");
    }

    if (cameraMode && this.el.camLabel) this.el.camLabel.textContent = "دوربین: " + cameraMode;

    this._drawSpeedo(kmh, rpmT);
    this._drawMinimap(vehicle, race, mode);
  }

  _drawSpeedo(kmh, rpmT) {
    const ctx = this.speedoCtx;
    if (!ctx) return;
    const W = 220;
    const H = 220;
    const cx = W / 2;
    const cy = H / 2;
    const r = 92;
    ctx.clearRect(0, 0, W, H);

    // background arc
    const a0 = Math.PI * 0.75;
    const a1 = Math.PI * 2.25;
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a1);
    ctx.lineWidth = 10;
    ctx.strokeStyle = "rgba(20,26,40,0.85)";
    ctx.stroke();

    // rpm redline zone
    const redFrom = a0 + (a1 - a0) * 0.82;
    ctx.beginPath();
    ctx.arc(cx, cy, r, redFrom, a1);
    ctx.lineWidth = 10;
    ctx.strokeStyle = "rgba(180,30,40,0.75)";
    ctx.stroke();

    // rpm value arc (blue->cyan)
    const rv = a0 + (a1 - a0) * clamp(rpmT, 0, 1);
    const grad = ctx.createLinearGradient(0, H, W, 0);
    grad.addColorStop(0, "#2f8fff");
    grad.addColorStop(1, rpmT > 0.82 ? "#ff3b4e" : "#38e1ff");
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, rv);
    ctx.lineWidth = 10;
    ctx.strokeStyle = grad;
    ctx.lineCap = "round";
    ctx.stroke();

    // needle
    const speedT = clamp(kmh / 240, 0, 1);
    const na = a0 + (a1 - a0) * speedT;
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(na) * 12, cy - Math.sin(na) * 12);
    ctx.lineTo(cx + Math.cos(na) * (r - 16), cy + Math.sin(na) * (r - 16));
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#eaf2ff";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 7, 0, Math.PI * 2);
    ctx.fillStyle = "#0b0f18";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#38e1ff";
    ctx.stroke();

    // ticks
    ctx.fillStyle = "rgba(220,232,255,0.75)";
    ctx.font = "13px Vazirmatn, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let s = 0; s <= 240; s += 40) {
      const ta = a0 + (a1 - a0) * (s / 240);
      const tx = cx + Math.cos(ta) * (r - 24);
      const ty = cy + Math.sin(ta) * (r - 24);
      ctx.fillText(toPersianDigits(s), tx, ty);
    }
  }

  _drawMinimap(vehicle, race, mode) {
    const ctx = this.miniCtx;
    if (!ctx || !this._cityData) return;
    const S = 180;
    const half = this._cityData.extent / 2;
    const scale = (S / 2 - 8) / half;
    const toMap = (x, z) => [S / 2 + x * scale, S / 2 + z * scale];

    ctx.clearRect(0, 0, S, S);
    ctx.save();
    // backdrop
    ctx.fillStyle = "rgba(8,11,20,0.82)";
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.clip();

    // roads
    ctx.strokeStyle = "rgba(90,105,135,0.85)";
    ctx.lineWidth = 3;
    for (const rd of this._cityData.roads) {
      ctx.beginPath();
      if (rd.axis === "v") {
        const [mx] = toMap(rd.offset, 0);
        const [, my0] = toMap(0, rd.from);
        const [, my1] = toMap(0, rd.to);
        ctx.moveTo(mx, my0);
        ctx.lineTo(mx, my1);
      } else {
        const [mx0] = toMap(rd.from, 0);
        const [mx1] = toMap(rd.to, 0);
        const [, my] = toMap(0, rd.offset);
        ctx.moveTo(mx0, my);
        ctx.lineTo(mx1, my);
      }
      ctx.stroke();
    }

    // route
    if (race && race.route) {
      ctx.strokeStyle = "rgba(56,225,255,0.9)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      race.route.forEach((p, i) => {
        const [mx, my] = toMap(p.x, p.z);
        if (i === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      });
      ctx.stroke();
      // next checkpoint
      if (race.nextCp) {
        const [cxp, cyp] = toMap(race.nextCp.x, race.nextCp.z);
        ctx.beginPath();
        ctx.arc(cxp, cyp, 5, 0, Math.PI * 2);
        ctx.fillStyle = "#38e1ff";
        ctx.fill();
      }
      // rivals
      if (race.rivals) {
        for (const r of race.rivals) {
          const [rx, ry] = toMap(r.chassis.position.x, r.chassis.position.z);
          ctx.beginPath();
          ctx.arc(rx, ry, 3.4, 0, Math.PI * 2);
          ctx.fillStyle = "#ff5a6a";
          ctx.fill();
        }
      }
    }

    // player arrow (rotates with heading)
    const [px, py] = toMap(vehicle.chassis.position.x, vehicle.chassis.position.z);
    const f = vehicle.forwardWorld();
    const ang = Math.atan2(f.z, f.x);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-ang + Math.PI / 2);
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-5, 6);
    ctx.closePath();
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.strokeStyle = "#2f8fff";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    ctx.restore();
    void mode;
  }
}
