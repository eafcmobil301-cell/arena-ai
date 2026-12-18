// Pre-game menu: 3D showroom with car selection, colors, mode, quality, credits
import {
  ArcRotateCamera,
  Color3,
  Color4,
  Matrix,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  Scene,
  SceneLoader,
  SpotLight,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import "@babylonjs/loaders";
import { CARS, MODES, QUALITY } from "./config.js";
import { reparentPreserve, subtreeBounds, tintModel, toPersianDigits } from "./utils.js";

export class Menu {
  constructor(engine, canvas, onStart) {
    this.engine = engine;
    this.canvas = canvas;
    this.onStart = onStart;
    this.scene = null;
    this.cars = {}; // id -> {root, meshes}
    this.selectedCar = CARS[0].id;
    this.selectedColor = CARS[0].colors[0].hex;
    this.selectedMode = "sprint";
    this.selectedQuality = detectQuality();
    this._alpha = -Math.PI / 2;
    this._disposed = false;
  }

  async start() {
    const scene = new Scene(this.engine);
    this.scene = scene;
    scene.clearColor = new Color4(0.008, 0.01, 0.02, 1);

    // ---- lights ----
    const key = new SpotLight("key", new Vector3(5.5, 7.5, -5.5), new Vector3(-0.5, -0.7, 0.5).normalize(), 1.15, 10, scene);
    key.intensity = 2.6;
    key.diffuse = new Color3(1, 0.96, 0.9);
    const rim = new SpotLight("rim", new Vector3(-6, 5, 6.5), new Vector3(0.5, -0.55, -0.5).normalize(), 1.2, 10, scene);
    rim.intensity = 1.9;
    rim.diffuse = new Color3(0.35, 0.75, 1);
    const fill = new SpotLight("fill", new Vector3(0, 9, 3), new Vector3(0, -1, -0.2).normalize(), 1.4, 12, scene);
    fill.intensity = 1.1;
    fill.diffuse = new Color3(0.8, 0.85, 1);

    // ---- floor ----
    const floor = MeshBuilder.CreateDisc("floor", { radius: 26, tessellation: 64 }, scene);
    floor.rotation.x = Math.PI / 2;
    const floorMat = new PBRMaterial("floorMat", scene);
    floorMat.albedoColor = new Color3(0.02, 0.023, 0.032);
    floorMat.metallic = 0.75;
    floorMat.roughness = 0.22;
    floor.material = floorMat;
    floor.receiveShadows = false;

    const ring = MeshBuilder.CreateTorus("ring", { diameter: 6.4, thickness: 0.07, tessellation: 64 }, scene);
    ring.position.y = 0.02;
    const ringMat = new PBRMaterial("ringMat", scene);
    ringMat.emissiveColor = new Color3(0.1, 0.85, 1);
    ringMat.albedoColor = new Color3(0.02, 0.05, 0.07);
    ring.material = ringMat;

    const pad = MeshBuilder.CreateCylinder("pad", { diameter: 6.0, height: 0.1, tessellation: 64 }, scene);
    pad.position.y = 0.05;
    const padMat = new PBRMaterial("padMat", scene);
    padMat.albedoColor = new Color3(0.04, 0.045, 0.06);
    padMat.metallic = 0.6;
    padMat.roughness = 0.3;
    pad.material = padMat;

    // ---- camera (auto orbit) ----
    const cam = new ArcRotateCamera("cam", this._alpha, 1.22, 8.2, new Vector3(0, 0.9, 0), scene);
    cam.lowerRadiusLimit = 6.4;
    cam.upperRadiusLimit = 11;
    cam.lowerBetaLimit = 0.9;
    cam.upperBetaLimit = 1.45;
    this.cam = cam;

    // ---- load both cars ----
    const loadFill = document.getElementById("loadFill");
    const loadText = document.getElementById("loadText");
    let done = 0;
    for (const spec of CARS) {
      try {
        const car = await loadCarVisual(scene, spec);
        car.root.setEnabled(false);
        this.cars[spec.id] = car;
      } catch (e) {
        console.error("failed to load", spec.id, e);
      }
      done++;
      if (loadFill) loadFill.style.width = `${Math.round((done / CARS.length) * 100)}%`;
      if (loadText) loadText.textContent = `بارگذاری ماشین ${toPersianDigits(done)} از ${toPersianDigits(CARS.length)}…`;
    }

    this._applyCarVisibility();
    this._wireDOM();

    // turntable camera orbit
    scene.onBeforeRenderObservable.add(() => {
      if (this._disposed) return;
      const dt = this.engine.getDeltaTime() / 1000;
      this._alpha += dt * 0.22;
      cam.alpha = this._alpha;
      ringMat.emissiveColor = new Color3(
        0.1 + Math.sin(performance.now() / 700) * 0.05,
        0.85,
        1
      );
    });

    // loading done -> show menu
    const loading = document.getElementById("loading");
    if (loading) loading.classList.add("hidden");
    const menu = document.getElementById("menu");
    if (menu) menu.classList.remove("hidden");
  }

  _applyCarVisibility() {
    for (const id of Object.keys(this.cars)) {
      this.cars[id].root.setEnabled(id === this.selectedCar);
    }
    const spec = CARS.find((c) => c.id === this.selectedCar);
    if (spec && this.cars[spec.id]) {
      tintModel(this.cars[spec.id].root, this.selectedColor);
    }
  }

  _wireDOM() {
    // car cards
    document.querySelectorAll(".carCard").forEach((card) => {
      card.addEventListener("click", () => {
        this.selectedCar = card.dataset.car;
        document.querySelectorAll(".carCard").forEach((c) => c.classList.toggle("sel", c === card));
        const spec = CARS.find((c) => c.id === this.selectedCar);
        this.selectedColor = spec.colors[0].hex;
        this._renderColors();
        this._applyCarVisibility();
      });
    });
    document.querySelector(`.carCard[data-car="${this.selectedCar}"]`)?.classList.add("sel");

    // colors
    this._renderColors();

    // modes
    const modeRow = document.getElementById("modeRow");
    if (modeRow) {
      modeRow.innerHTML = "";
      for (const m of MODES) {
        const b = document.createElement("button");
        b.className = "chip mode" + (m.id === this.selectedMode ? " sel" : "");
        b.innerHTML = `<strong>${m.name}</strong><small>${m.desc}</small>`;
        b.addEventListener("click", () => {
          this.selectedMode = m.id;
          modeRow.querySelectorAll(".mode").forEach((x) => x.classList.remove("sel"));
          b.classList.add("sel");
        });
        modeRow.appendChild(b);
      }
    }

    // quality
    const qSel = document.getElementById("qualitySel");
    if (qSel) {
      qSel.innerHTML = "";
      for (const [id, q] of Object.entries(QUALITY)) {
        const o = document.createElement("option");
        o.value = id;
        o.textContent = q.label + (id === this.selectedQuality ? " (پیش‌فرض)" : "");
        qSel.appendChild(o);
      }
      qSel.value = this.selectedQuality;
      qSel.addEventListener("change", () => (this.selectedQuality = qSel.value));
    }

    // start
    document.getElementById("btnStart")?.addEventListener("click", () => this._start());
    // credits
    document.getElementById("btnCredits")?.addEventListener("click", () =>
      document.getElementById("credits")?.classList.remove("hidden")
    );
    document.getElementById("btnCreditsClose")?.addEventListener("click", () =>
      document.getElementById("credits")?.classList.add("hidden")
    );
    // Enter to start
    this._onKey = (e) => {
      if (e.code === "Enter" && !document.getElementById("menu")?.classList.contains("hidden")) this._start();
    };
    window.addEventListener("keydown", this._onKey);
  }

  _renderColors() {
    const row = document.getElementById("colorRow");
    if (!row) return;
    const spec = CARS.find((c) => c.id === this.selectedCar);
    row.innerHTML = "";
    for (const col of spec.colors) {
      const b = document.createElement("button");
      b.className = "swatch" + (col.hex === this.selectedColor ? " sel" : "");
      b.style.background = col.hex;
      b.title = col.name;
      b.setAttribute("aria-label", col.name);
      b.addEventListener("click", () => {
        this.selectedColor = col.hex;
        row.querySelectorAll(".swatch").forEach((x) => x.classList.remove("sel"));
        b.classList.add("sel");
        this._applyCarVisibility();
      });
      row.appendChild(b);
    }
  }

  _start() {
    if (this._starting) return;
    this._starting = true;
    const menu = document.getElementById("menu");
    if (menu) menu.classList.add("hidden");
    this.onStart({
      carId: this.selectedCar,
      color: this.selectedColor,
      mode: this.selectedMode,
      quality: this.selectedQuality,
    });
  }

  dispose() {
    this._disposed = true;
    if (this._onKey) window.removeEventListener("keydown", this._onKey);
    if (this.scene) {
      this.scene.dispose();
      this.scene = null;
    }
    this.cars = {};
  }
}

/** Load + normalize a car model for display (no physics). */
async function loadCarVisual(scene, spec) {
  const res = await SceneLoader.ImportMeshAsync("", spec.model, "", scene);
  const uniq = [];
  const seen = new Set();
  for (const n of [...res.meshes, ...(res.transformNodes || [])]) {
    if (!seen.has(n)) {
      seen.add(n);
      uniq.push(n);
    }
  }
  const meshes = res.meshes.filter((m) => !m.getTotalVertices || m.getTotalVertices() > 0);

  let min = null;
  let max = null;
  for (const m of meshes) {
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
  if (!min) throw new Error("empty model");

  const wheelNodes = uniq.filter((n) => /wheel/i.test(n.name || "") && !/material/i.test(n.name || ""));
  const fronts = wheelNodes.filter((n) => spec.frontRe.test(n.name));
  const rears = wheelNodes.filter((n) => spec.rearRe.test(n.name));
  let frontVec = new Vector3(0, 0, 1);
  if (fronts.length && rears.length) {
    const fc = fronts.reduce((a, n) => a.add(subtreeBounds(n).center), new Vector3()).scale(1 / fronts.length);
    const rc = rears.reduce((a, n) => a.add(subtreeBounds(n).center), new Vector3()).scale(1 / rears.length);
    const f = fc.subtract(rc);
    f.y = 0;
    if (f.lengthSquared() > 0.02) frontVec = f.normalize();
  }

  const root = new TransformNode("show_" + spec.id, scene);
  for (const t of uniq.filter((n) => !n.parent)) reparentPreserve(t, root);

  const size = max.subtract(min);
  const alongFront = Math.abs(frontVec.x) > Math.abs(frontVec.z) ? size.x : size.z;
  const currentLen = alongFront > 0.5 ? alongFront : Math.max(size.x, size.z);
  root.scaling.setAll(spec.length / Math.max(0.5, currentLen));
  root.rotation = new Vector3(0, Math.atan2(-frontVec.x, frontVec.z), 0);

  // ground align
  let pmin = null;
  for (const m of meshes) {
    m.computeWorldMatrix(true);
    const bi = m.getBoundingInfo();
    if (!bi) continue;
    const bb = bi.boundingBox;
    if (!pmin) pmin = bb.minimumWorld.clone();
    else pmin = Vector3.Minimize(pmin, bb.minimumWorld);
  }
  root.position.y = -pmin.y;
  root.computeWorldMatrix(true);
  // rest on the pad (pad top ~0.1)
  root.position.y += 0.1;

  return { root, meshes, spec };
}

function detectQuality() {
  const touch = matchMedia("(pointer: coarse)").matches;
  const mem = navigator.deviceMemory || 4;
  if (touch && mem <= 4) return "medium";
  if (touch) return "high";
  return "high";
}

void Matrix;
void Quaternion;
