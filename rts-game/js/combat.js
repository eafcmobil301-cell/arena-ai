// ===== Combat: projectiles, explosions, damage, effects =====
import * as THREE from 'three';
import { G } from './state.js';
import { BALANCE } from './config.js';

const tracerGeo = new THREE.BoxGeometry(0.5, 0.5, 3.2);
const shellGeo = new THREE.SphereGeometry(0.55, 6, 6);
const missileGeo = new THREE.CylinderGeometry(0.5, 0.5, 4.5, 6);
const sparkGeo = new THREE.BoxGeometry(0.7, 0.7, 0.7);

export class Combat {
  constructor(scene) {
    this.scene = scene;
    this.projectiles = [];
    this.effects = [];
    this.tracers = [];
    this.shake = 0;
    this._mats = {
      tracer: new THREE.MeshBasicMaterial({ color: 0xffd27a }),
      tracerRed: new THREE.MeshBasicMaterial({ color: 0xff6a5a }),
      shell: new THREE.MeshBasicMaterial({ color: 0xffe9a8 }),
      missile: new THREE.MeshStandardMaterial({ color: 0xd8d8d8, roughness: 0.4, metalness: 0.6 }),
      spark: new THREE.MeshBasicMaterial({ color: 0xffb347 }),
      smoke: new THREE.MeshBasicMaterial({ color: 0x555555, transparent: true, opacity: 0.55 }),
      fire: new THREE.MeshBasicMaterial({ color: 0xff7722, transparent: true, opacity: 0.9 }),
      ring: new THREE.MeshBasicMaterial({ color: 0xffcc88, transparent: true, opacity: 0.8, side: THREE.DoubleSide }),
    };
  }

  fire(from, target, opts = {}) {
    const dmg = opts.dmg ?? from.dmg ?? 10;
    const speed = opts.speed ?? 90;
    const aoe = opts.aoe ?? from.aoe ?? 0;
    const kind = opts.kind ?? 'tracer';
    const isMissile = kind === 'missile';
    const geo = isMissile ? missileGeo : (kind === 'shell' ? shellGeo : tracerGeo);
    const mat = isMissile ? this._mats.missile : (from.team === G.playerId ? this._mats.tracer : this._mats.tracerRed);
    const mesh = new THREE.Mesh(geo, mat);
    const start = from.muzzlePos ? from.muzzlePos() : new THREE.Vector3(from.pos.x, from.pos.y + 2, from.pos.z);
    mesh.position.copy(start);
    const targetPos = target && target.pos ? new THREE.Vector3(target.pos.x, (target.pos.y || 0) + (target.radius || 1), target.pos.z) : (opts.targetPos || start.clone());
    this.scene.add(mesh);
    const p = {
      mesh, from, target, targetPos, dmg, speed, aoe, kind, isMissile,
      t: 0, dur: isMissile ? 0 : Math.max(0.05, start.distanceTo(targetPos) / speed),
      fromPos: start.clone(), dead: false, trail: 0,
    };
    if (isMissile) {
      p.height = Math.max(26, start.distanceTo(targetPos) * 0.35);
      p.dur = Math.max(1.2, start.distanceTo(targetPos) / 55);
    }
    this.projectiles.push(p);
    if (from.team === G.playerId || (target && target.team === G.playerId)) G.audio?.shot(kind);
    return p;
  }

  launchMissile(from, targetPos) {
    const p = this.fire(from, null, { kind: 'missile', dmg: BALANCE.missileDamage, aoe: BALANCE.missileAoE, targetPos: new THREE.Vector3(targetPos.x, 0, targetPos.z) });
    p.isBallistic = true;
    if (from.team === G.playerId) G.stats.missiles++;
    if (from.team === G.playerId) G.ui?.log('🚀 موشک بالستیک شلیک شد!');
    // missile warning for target nation
    const victim = G.entities?.nationAt(targetPos.x, targetPos.z);
    if (victim >= 0 && victim !== from.team) {
      if (victim === G.playerId) { G.audio?.alarm(); G.ui?.alert('⚠️ هشدار: موشک بالستیک به سمت پایگاه شما در حرکت است!'); }
      G.ui?.missileWarning(targetPos.x, targetPos.z, victim);
    }
    return p;
  }

  explode(pos, radius, dmg, attackerTeam) {
    const y = pos.y ?? G.world.heightAt(pos.x, pos.z);
    const center = new THREE.Vector3(pos.x, y + 1.5, pos.z);
    // particles
    const n = Math.min(26, 8 + radius);
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(sparkGeo, Math.random() > 0.4 ? this._mats.fire : this._mats.spark);
      m.position.copy(center);
      const a = Math.random() * Math.PI * 2, sp = 6 + Math.random() * radius * 1.4;
      const vel = new THREE.Vector3(Math.cos(a) * sp, 5 + Math.random() * 12, Math.sin(a) * sp);
      this.scene.add(m);
      this.effects.push({ mesh: m, vel, life: 0.5 + Math.random() * 0.5, t: 0, kind: 'spark', grav: 22 });
    }
    // smoke
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(sparkGeo, this._mats.smoke);
      m.scale.setScalar(2 + Math.random() * 3);
      m.position.copy(center);
      this.scene.add(m);
      this.effects.push({ mesh: m, vel: new THREE.Vector3((Math.random() - 0.5) * 4, 3 + Math.random() * 3, (Math.random() - 0.5) * 4), life: 1.4, t: 0, kind: 'smoke', grav: -1, grow: 3 });
    }
    // shockwave ring
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.6, 1, 24), this._mats.ring);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos.x, y + 0.6, pos.z);
    this.scene.add(ring);
    this.effects.push({ mesh: ring, vel: new THREE.Vector3(), life: 0.45, t: 0, kind: 'ring', grow: radius * 2.2 });
    // light flash
    const light = new THREE.PointLight(0xff9944, 60, radius * 4, 1.8);
    light.position.copy(center);
    this.scene.add(light);
    this.effects.push({ mesh: light, vel: new THREE.Vector3(), life: 0.25, t: 0, kind: 'light' });
    // damage
    if (dmg > 0) this.applyAoE(center, radius, dmg, attackerTeam);
    if (attackerTeam === G.playerId || this._nearPlayer(pos)) this.shake = Math.min(1.2, this.shake + radius * 0.03);
    G.audio?.explosion(radius);
  }

  _nearPlayer(pos) {
    const c = G.camera.position;
    return Math.hypot(pos.x - c.x, pos.z - c.z) < 260;
  }

  applyAoE(center, radius, dmg, attackerTeam) {
    const ents = G.entities;
    if (!ents) return;
    for (const e of ents.all) {
      if (e.dead) continue;
      const d = Math.hypot(e.pos.x - center.x, e.pos.z - center.z);
      if (d <= radius + (e.radius || 1)) {
        const fall = 1 - (d / (radius + (e.radius || 1))) * 0.55;
        ents.damage(e, dmg * fall, attackerTeam);
      }
    }
  }

  update(dt) {
    // projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.t += dt;
      const k = Math.min(1, p.t / p.dur);
      if (p.isMissile) {
        const pos = p.fromPos.clone().lerp(p.targetPos, k);
        pos.y = THREE.MathUtils.lerp(p.fromPos.y, p.targetPos.y, k) + Math.sin(k * Math.PI) * p.height;
        p.mesh.position.copy(pos);
        p.mesh.lookAt(p.targetPos.x, pos.y - 4, p.targetPos.z);
        // contrail
        p.trail += dt;
        if (p.trail > 0.03) {
          p.trail = 0;
          const s = new THREE.Mesh(sparkGeo, this._mats.smoke);
          s.scale.setScalar(1.1);
          s.position.copy(pos);
          this.scene.add(s);
          this.effects.push({ mesh: s, vel: new THREE.Vector3(), life: 0.7, t: 0, kind: 'smoke', grav: 0, grow: 1.5 });
        }
        // SAM interception check
        if (p.isBallistic && G.entities.tryIntercept(p)) { this._killProjectile(i); continue; }
      } else {
        p.mesh.position.lerpVectors(p.fromPos, p.targetPos, k);
        p.mesh.lookAt(p.targetPos);
      }
      if (k >= 1) {
        if (p.aoe > 0) this.explode(p.targetPos, p.aoe, p.dmg, p.from.team);
        else if (p.target && !p.target.dead) G.entities.damage(p.target, p.dmg, p.from.team);
        else if (p.aoe === 0 && p.dmg > 0) this.explode(p.targetPos, 2.5, p.dmg * 0.4, p.from.team);
        this._killProjectile(i);
      }
    }
    // effects
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      e.t += dt;
      const k = e.t / e.life;
      if (k >= 1) { this.scene.remove(e.mesh); if (e.kind === 'ring') e.mesh.geometry?.dispose?.(); this.effects.splice(i, 1); continue; }
      if (e.kind === 'spark') {
        e.vel.y -= e.grav * dt;
        e.mesh.position.addScaledVector(e.vel, dt);
        e.mesh.scale.setScalar(Math.max(0.1, 1 - k));
      } else if (e.kind === 'smoke') {
        e.mesh.position.addScaledVector(e.vel, dt);
        e.mesh.scale.addScalar((e.grow || 2) * dt);
        e.mesh.material = this._mats.smoke;
      } else if (e.kind === 'ring') {
        e.mesh.scale.addScalar(e.grow * dt);
        e.mesh.material.opacity = 0.8 * (1 - k);
      } else if (e.kind === 'light') {
        e.mesh.intensity = 60 * (1 - k);
      }
    }
    this.shake = Math.max(0, this.shake - dt * 2.2);
  }

  _killProjectile(i) {
    const p = this.projectiles[i];
    this.scene.remove(p.mesh);
    this.projectiles.splice(i, 1);
  }

  clear() {
    for (const p of this.projectiles) this.scene.remove(p.mesh);
    for (const e of this.effects) this.scene.remove(e.mesh);
    this.projectiles = []; this.effects = [];
  }
}
