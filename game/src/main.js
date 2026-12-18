// VANGAR Night Racing — main bootstrap, state machine, game sessions
import {
  Color3,
  Color4,
  DefaultRenderingPipeline,
  DirectionalLight,
  Engine,
  FreeCamera,
  GlowLayer,
  HavokPlugin,
  ImageProcessingConfiguration,
  Scene,
  ShadowGenerator,
  Vector3,
} from "@babylonjs/core";
import HavokPhysics from "@babylonjs/havok";
import { GameAudio } from "./audio.js";
import { buildCity } from "./city.js";
import { CARS, GRAVITY, QUALITY } from "./config.js";
import { HUD } from "./hud.js";
import { CameraRig, CAMERA_MODES } from "./cameras.js";
import { Menu } from "./menu.js";
import { RaceManager } from "./race.js";
import { Vehicle } from "./vehicle.js";
import { formatTimePersian, toPersianDigits } from "./utils.js";

const canvas = document.getElementById("renderCanvas");
const engine = new Engine(canvas, true, { stencil: false, powerPreference: "high-performance" }, true);

let activeScene = null;
let havokInstance = null;
let game = null;
let menu = null;
let state = "boot"; // boot | menu | countdown | playing | paused | results
const audio = new GameAudio();

// portrait-orientation hint for touch devices (APK is locked landscape in the manifest)
const rotateHint = document.getElementById("rotateHint");
function updateRotateHint() {
  if (!rotateHint) return;
  const touch = document.body.classList.contains("touch");
  const portrait = matchMedia("(orientation: portrait)").matches;
  rotateHint.classList.toggle("hidden", !(touch && portrait));
}
try {
  matchMedia("(orientation: portrait)").addEventListener("change", updateRotateHint);
  setInterval(updateRotateHint, 1000);
  updateRotateHint();
} catch (e) {
  /* older browsers: no hint */
}

// touch detection for on-screen controls
if (matchMedia("(pointer: coarse)").matches || "ontouchstart" in window) {
  document.body.classList.add("touch");
}

engine.runRenderLoop(() => {
  if (activeScene) activeScene.render();
});
window.addEventListener("resize", () => engine.resize());

function showError(err) {
  const el = document.getElementById("errorOverlay");
  if (!el) return;
  el.classList.remove("hidden");
  el.textContent =
    "VANGAR — unexpected error\n\n" +
    ((err && (err.stack || err.message)) || String(err)) +
    "\n\nIf you see this, please restart the game.";
  console.error(err);
}
window.addEventListener("error", (e) => showError(e.error || e.message));
window.addEventListener("unhandledrejection", (e) => showError(e.reason));

const $ = (id) => document.getElementById(id);

function camLabel() {
  if (!game) return "";
  const m = CAMERA_MODES.find((x) => x.id === game.rig.mode);
  return m ? m.label : "";
}

function spawnPose() {
  const sp = game.city.spawnPoints[0];
  return { pos: new Vector3(sp.pos.x, 0.6, sp.pos.z), heading: sp.heading };
}

// ---------- boot ----------
boot();

async function boot() {
  try {
    const loadText = $("loadText");
    if (loadText) loadText.textContent = "در حال راه‌اندازی موتور فیزیک…";
    havokInstance = await HavokPhysics();
    menu = new Menu(engine, canvas, onStart);
    state = "menu";
    await menu.start();
  } catch (e) {
    showError(e);
  }
}

async function onStart(sel) {
  try {
    audio.ensure(); // user gesture — unlock WebAudio
  } catch (e) {
    /* silent game is still playable */
  }
  if (menu) {
    menu.dispose();
    menu = null;
  }
  activeScene = null;
  await buildGame(sel);
}

// ---------- build a game session ----------
async function buildGame(sel) {
  const qualityKey = sel.quality in QUALITY ? sel.quality : "high";
  const quality = QUALITY[qualityKey];
  const spec = CARS.find((c) => c.id === sel.carId) || CARS[0];

  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.01, 0.012, 0.02, 1);
  scene.autoClear = true;

  const plugin = new HavokPlugin(false, havokInstance);
  scene.enablePhysics(new Vector3(0, GRAVITY, 0), plugin);

  const city = buildCity(scene, qualityKey);

  // shadows (high/ultra)
  let shadowGen = null;
  let shadowLight = null;
  if (quality.shadows) {
    shadowLight = new DirectionalLight("shadowSun", new Vector3(0.32, -1, -0.24), scene);
    shadowLight.intensity = 0.5;
    shadowLight.diffuse = new Color3(0.55, 0.62, 0.88);
    shadowLight.position = new Vector3(50, 110, 45);
    shadowGen = new ShadowGenerator(quality.shadowSize, shadowLight);
    shadowGen.usePercentageCloserFiltering = true;
    shadowGen.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
    for (const b of city.buildingColliders) shadowGen.addShadowCaster(b);
  }

  // player car
  const player = await Vehicle.loadGLB(scene, spec, sel.color);
  player.isPlayer = true;
  player.reset({ pos: new Vector3(city.spawnPoints[0].pos.x, 0.6, city.spawnPoints[0].pos.z), heading: city.spawnPoints[0].heading });
  if (shadowGen) {
    for (const m of player.chassis.getChildMeshes()) {
      if (m.getTotalVertices && m.getTotalVertices() > 0) shadowGen.addShadowCaster(m);
    }
  }

  // camera rig
  const cam = new FreeCamera("cam", city.spawnPoints[0].pos.clone(), scene);
  cam.minZ = 0.12;
  cam.maxZ = 1200;
  cam.fov = 0.95;
  const rig = new CameraRig(cam, scene);
  // snap to position on first frame
  rig._pos.copyFrom(Vector3.TransformCoordinates(player.getChaseAnchor(), player.chassis.getWorldMatrix()));
  rig._look.copyFrom(player.chassis.position);
  rig.update(0.016, player, { steer: 0, throttle: 0, brake: 0, handbrake: 0 });

  // HUD
  const hud = new HUD();
  hud.setCity(city);
  hud.show();

  // race manager
  const race = new RaceManager({
    scene,
    mode: sel.mode,
    route: city.route,
    spawnPoints: city.spawnPoints,
    quality,
    playerSpec: spec,
    city,
    onFinish: (res) => showResults(res),
  });
  race.playerProxy = player;

  // post-processing
  const pipeline = new DefaultRenderingPipeline("pp", true, scene, [cam]);
  pipeline.bloomEnabled = quality.bloom;
  pipeline.bloomWeight = 0.45;
  pipeline.bloomThreshold = 0.5;
  pipeline.fxaaEnabled = quality.fxaa;
  pipeline.grainEnabled = quality.grain;
  pipeline.grain.intensity = 6;
  pipeline.imageProcessing.vignetteEnabled = quality.vignette;
  pipeline.imageProcessing.vignetteWeight = 2.4;
  pipeline.imageProcessingEnabled = true;
  pipeline.imageProcessing.contrast = 1.28;
  pipeline.imageProcessing.exposure = 1.12;
  pipeline.imageProcessing.toneMappingEnabled = true;
  pipeline.imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  if (quality.glow) {
    const glow = new GlowLayer("glow", scene, { blurKernelSize: 48 });
    glow.intensity = 0.75;
  }

  // device pixel ratio cap per quality
  engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, quality.dpr));

  game = { sel, scene, city, player, rig, hud, race, cam, pipeline, shadowLight, spec, quality };
  state = "countdown";
  activeScene = scene;

  // ---------- countdown ----------
  const cd = $("countdown");
  cd.classList.remove("hidden");
  cd.textContent = "";
  game.timers = [];
  const seq = ["۳", "۲", "۱", "برو!"];
  let i = 0;
  const step = () => {
    if (!game || game.scene !== scene) return;
    cd.textContent = seq[i];
    cd.classList.remove("pop");
    void cd.offsetWidth;
    cd.classList.add("pop");
    audio.beep(i < seq.length - 1 ? 660 : 1100, i < seq.length - 1 ? 0.1 : 0.28);
    i++;
    if (i < seq.length) {
      game.timers.push(setTimeout(step, 800));
    } else {
      game.timers.push(
        setTimeout(() => {
          if (!game || game.scene !== scene) return;
          cd.classList.add("hidden");
        }, 750)
      );
      game.race.started = true;
      game._lastCp = game.race.cpIndex;
      state = "playing";
      audio.playMusic();
    }
  };
  game.timers.push(setTimeout(step, 400));

  // ---------- per-frame tick ----------
  scene.onBeforeRenderObservable.add(() => {
    if (!game || game.scene !== scene) return;
    const dt = Math.min(engine.getDeltaTime() / 1000, 0.05);
    const input = game.hud.readInput();

    if (state === "playing") {
      game.race.preUpdate(dt);
      game.player.update(dt, input);
      game.race.updateAI(dt, game.player);
      game.race.checkPlayer(game.player);
      // checkpoint chime
      if (game.race.cpIndex !== game._lastCp) {
        game._lastCp = game.race.cpIndex;
        audio.beep(1000, 0.09, 0.15);
      }
      audio.update(game.player.rpm, input.throttle, game.player.speedKmh, game.player._drifting);
      if (game.shadowLight) {
        // DirectionalLight has no setTarget() in Babylon 9 — follow the car by
        // moving its position; the direction (set at construction) stays fixed,
        // which keeps the shadow frustum centered near the player.
        const p = game.player.chassis.position;
        game.shadowLight.position.set(p.x + 50, p.y + 110, p.z + 45);
      }
    }

    if (state === "playing" || state === "countdown" || state === "paused" || state === "results") {
      game.rig.update(dt, game.player, input);
      game.hud.update(dt, {
        vehicle: game.player,
        race: game.race,
        cameraMode: camLabel(),
      });
    }
  });
}

// ---------- results ----------
function showResults(res) {
  if (!game || state === "results") return;
  state = "results";
  const mode = game.sel.mode;
  const rows = [];
  let title = "پایان مسابقه 🏁";

  if (mode === "sprint") {
    title = res.place === 1 ? "🥇 قهرمان شدی!" : `مقام ${toPersianDigits(res.place)}`;
    rows.push(["زمان", formatTimePersian(res.time)]);
    rows.push(["امتیاز دریفت", toPersianDigits(Math.round(res.drift))]);
    const key = "vangar_sprint_best";
    const prev = parseFloat(localStorage.getItem(key) || "0");
    if (res.place === 1 && (!prev || res.time < prev)) {
      localStorage.setItem(key, String(res.time));
      rows.push(["رکورد جدید مسیر", "🏆"]);
    } else if (prev) {
      rows.push(["بهترین رکورد", formatTimePersian(prev)]);
    }
  } else if (mode === "timetrial") {
    const key = "vangar_best_" + game.sel.carId;
    const prev = parseFloat(localStorage.getItem(key) || "0");
    const isRec = !prev || res.time < prev;
    if (isRec) localStorage.setItem(key, String(res.time));
    title = isRec ? "🏆 رکورد جدید!" : "پایان مسابقه";
    rows.push(["زمان", formatTimePersian(res.time)]);
    if (prev && !isRec) rows.push(["رکورد قبلی", formatTimePersian(prev)]);
    rows.push(["امتیاز دریفت", toPersianDigits(Math.round(res.drift))]);
  }

  $("resTitle").textContent = title;
  $("resBody").innerHTML = rows
    .map(([k, v]) => `<div class="row"><span>${k}</span><b>${v}</b></div>`)
    .join("");
  $("results").classList.remove("hidden");
  audio.beep(880, 0.12, 0.2);
  setTimeout(() => audio.beep(1100, 0.14, 0.2), 160);
  setTimeout(() => audio.beep(1320, 0.3, 0.22), 330);
}

// ---------- session control ----------
function teardown() {
  if (!game) return;
  if (game.timers) game.timers.forEach(clearTimeout);
  try {
    game.race.dispose();
    game.player.dispose();
    game.city.dispose();
  } catch (e) {
    /* partial teardown is fine */
  }
  game.hud.hide();
  game.scene.dispose();
  game = null;
  activeScene = null;
  audio.stopMusic();
  $("pause").classList.add("hidden");
  $("results").classList.add("hidden");
  $("countdown").classList.add("hidden");
  engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 1.5));
}

async function restartSame() {
  if (!game) return;
  const sel = { ...game.sel };
  teardown();
  state = "menu";
  await buildGame(sel);
}

async function backToMenu() {
  teardown();
  state = "menu";
  menu = new Menu(engine, canvas, onStart);
  try {
    await menu.start();
  } catch (e) {
    showError(e);
  }
}

function togglePause() {
  if (!game) return;
  if (state === "playing") {
    state = "paused";
    $("pause").classList.remove("hidden");
    audio.muteAll(true);
  } else if (state === "paused") {
    state = "playing";
    $("pause").classList.add("hidden");
    audio.muteAll(false);
  }
}

function cycleCamera() {
  if (!game) return;
  game.rig.cycle();
}

function resetPlayer() {
  if (!game) return;
  game.player.reset(spawnPose());
}

// ---------- global keys + buttons (wired once) ----------
window.addEventListener("keydown", (e) => {
  if (e.code === "Escape") {
    e.preventDefault();
    togglePause();
  } else if (e.code === "KeyC" && state === "playing") {
    cycleCamera();
  } else if (e.code === "KeyR" && (state === "playing" || state === "paused")) {
    resetPlayer();
  }
});

$("btnCam")?.addEventListener("click", cycleCamera);
$("btnPause")?.addEventListener("click", togglePause);
$("btnReset")?.addEventListener("click", resetPlayer);
$("btnResume")?.addEventListener("click", togglePause);
$("btnRestart")?.addEventListener("click", () => restartSame());
$("btnQuit")?.addEventListener("click", () => backToMenu());
$("btnAgain")?.addEventListener("click", () => restartSame());
$("btnMenu")?.addEventListener("click", () => backToMenu());
