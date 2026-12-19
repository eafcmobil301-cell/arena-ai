// Post-processing (bloom + FXAA), rain, particle sprites, speed lines
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

export class FX {
  constructor(renderer, scene, camera, glowTex) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.useComposer = true;

    const size = renderer.getSize(new THREE.Vector2());
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.55, 0.7, 0.8);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.fxaa = new ShaderPass(FXAAShader);
    this.composer.addPass(this.fxaa);

    // ---- rain (line streaks) ----
    this.rainOn = true;
    this.rainCount = 650;
    this.rainPos = new Float32Array(this.rainCount * 6);
    this.drops = [];
    for (let i = 0; i < this.rainCount; i++) {
      this.drops.push({
        x: (Math.random() - 0.5) * 90, y: Math.random() * 24, z: (Math.random() - 0.5) * 90,
        s: 26 + Math.random() * 16
      });
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({
      color: 0x9fd0ff, transparent: true, opacity: 0.32,
      blending: THREE.AdditiveBlending, depthWrite: false
    }));
    this.rain.frustumCulled = false;
    scene.add(this.rain);

    // ---- sprite pool (smoke / dust / sparks) ----
    this.pool = [];
    for (let i = 0; i < 64; i++) {
      const m = new THREE.SpriteMaterial({
        map: glowTex, transparent: true, opacity: 0,
        depthWrite: false, color: 0xffffff
      });
      const sp = new THREE.Sprite(m);
      sp.visible = false;
      scene.add(sp);
      this.pool.push({ sp, life: 0, max: 1, vx: 0, vy: 0, vz: 0, s0: 1, s1: 2, base: 0.4, grav: 0, drag: 0.94 });
    }
    this.poolIdx = 0;

    // ---- speed lines overlay ----
    this.vfx = document.getElementById('vfx');
    this.vfxCtx = this.vfx.getContext('2d');
    this.streaks = [];
    for (let i = 0; i < 46; i++) this.streaks.push({ a: Math.random() * Math.PI * 2, r: Math.random(), len: 0.5 + Math.random() });
  }

  spawn(kind, x, y, z, dirX = 0, dirZ = 0) {
    const p = this.pool[this.poolIdx];
    this.poolIdx = (this.poolIdx + 1) % this.pool.length;
    p.sp.visible = true;
    p.sp.position.set(x, y, z);
    p.life = p.max = kind === 'spark' ? 0.35 : (kind === 'dust' ? 0.9 : 0.75);
    const rnd = (Math.random() - 0.5);
    p.vx = dirX * 1.4 + rnd * 1.6;
    p.vy = kind === 'spark' ? 1.5 + Math.random() * 3 : 0.6 + Math.random() * 1.2;
    p.vz = dirZ * 1.4 + rnd * 1.6;
    p.grav = kind === 'spark' ? -7 : -0.4;
    p.drag = 0.93;
    if (kind === 'spark') {
      p.s0 = 0.35; p.s1 = 0.1; p.base = 0.95;
      p.sp.material.color.setHex(0xffd27a);
    } else if (kind === 'dust') {
      p.s0 = 0.8; p.s1 = 2.6; p.base = 0.30;
      p.sp.material.color.setHex(0xb9a583);
    } else {
      p.s0 = 1.0; p.s1 = 3.4; p.base = 0.34;
      p.sp.material.color.setHex(0xd8dde6);
    }
    p.sp.scale.setScalar(p.s0);
    p.sp.material.opacity = p.base;
  }

  update(dt, time) {
    // rain follows camera
    if (this.rainOn) {
      const c = this.camera.position;
      const wind = 3.2;
      for (let i = 0; i < this.rainCount; i++) {
        const d = this.drops[i];
        d.y -= d.s * dt;
        d.x += wind * dt;
        if (d.y < c.y - 8 || Math.abs(d.x - c.x) > 48 || Math.abs(d.z - c.z) > 48) {
          d.x = c.x + (Math.random() - 0.5) * 90;
          d.z = c.z + (Math.random() - 0.5) * 90;
          d.y = c.y + 10 + Math.random() * 16;
        }
        const o = i * 6;
        this.rainPos[o] = d.x; this.rainPos[o + 1] = d.y; this.rainPos[o + 2] = d.z;
        this.rainPos[o + 3] = d.x - 0.14; this.rainPos[o + 4] = d.y + 0.62; this.rainPos[o + 5] = d.z;
      }
      this.rain.geometry.attributes.position.needsUpdate = true;
      this.rain.visible = true;
    } else {
      this.rain.visible = false;
    }
    // sprites
    for (const p of this.pool) {
      if (p.life <= 0) { if (p.sp.visible) p.sp.visible = false; continue; }
      p.life -= dt;
      if (p.life <= 0) { p.sp.visible = false; p.sp.material.opacity = 0; continue; }
      p.vx *= p.drag; p.vz *= p.drag;
      p.vy += p.grav * dt;
      p.sp.position.x += p.vx * dt;
      p.sp.position.y += p.vy * dt;
      p.sp.position.z += p.vz * dt;
      const t = 1 - p.life / p.max;
      p.sp.scale.setScalar(p.s0 + (p.s1 - p.s0) * t);
      p.sp.material.opacity = p.base * (1 - t) * Math.min(1, p.life * 4);
    }
  }

  drawSpeedLines(speedKmh) {
    const ctx = this.vfxCtx;
    const w = this.vfx.width, h = this.vfx.height;
    ctx.clearRect(0, 0, w, h);
    const f = (speedKmh - 95) / 140;
    if (f <= 0.02) return;
    const alpha = Math.min(0.5, f * 0.55);
    const cx = w / 2, cy = h / 2, diag = Math.hypot(w, h) / 2;
    ctx.lineCap = 'round';
    for (const s of this.streaks) {
      const r0 = diag * (0.34 + s.r * 0.3);
      const r1 = r0 + diag * 0.22 * s.len * Math.min(1, f + 0.25);
      ctx.strokeStyle = `rgba(255,240,210,${alpha * (0.25 + s.r * 0.5)})`;
      ctx.lineWidth = 1 + s.len * 1.6;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(s.a) * r0, cy + Math.sin(s.a) * r0);
      ctx.lineTo(cx + Math.cos(s.a) * r1, cy + Math.sin(s.a) * r1);
      ctx.stroke();
    }
  }

  render(dt) {
    if (this.useComposer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
  }

  setQuality(q) {
    this.useComposer = q === 'high';
  }

  resize(w, h, pr) {
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.bloom.resolution.set(w, h);
    this.fxaa.material.uniforms.resolution.value.set(1 / (w * pr), 1 / (h * pr));
    this.vfx.width = Math.floor(w * pr);
    this.vfx.height = Math.floor(h * pr);
    this.vfx.style.width = w + 'px';
    this.vfx.style.height = h + 'px';
  }

  setRain(on) {
    this.rainOn = on;
    this.rain.visible = on;
  }
}
