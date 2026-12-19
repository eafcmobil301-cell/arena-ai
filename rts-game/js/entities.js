// ===== Entities: nations, units, buildings, models, economy =====
import * as THREE from 'three';
import { UNITS, BUILDINGS, UPGRADES, BALANCE, MAP } from './config.js';
import { G } from './state.js';

let nextId = 1;
const _v = new THREE.Vector3();

export class Nation {
  constructor(def, id) {
    this.id = id; this.def = def;
    this.name = def.name; this.nameFa = def.nameFa;
    this.color = def.color; this.css = def.css;
    this.personality = def.personality;
    this.treasury = BALANCE.startTreasury;
    this.population = BALANCE.startPopulation;
    this.popCap = BALANCE.popCap;
    this.powerUsed = 0; this.powerGen = 50;
    this.upgrades = { dmg: 0, armor: 0, speed: 0, eco: 0, vision: 0 };
    this.hq = null; this.alive = true;
    this.ai = null; this.isAI = id !== G.playerId;
    this.cities = 0;
    this.income = 0;
    this.missileCd = 0;
    this.defeatedAt = 0;
  }
  dmgMul() { return 1 + this.upgrades.dmg * 0.2; }
  hpMul() { return 1 + this.upgrades.armor * 0.25; }
  speedMul() { return 1 + this.upgrades.speed * 0.15; }
  ecoMul() { return 1 + this.upgrades.eco * 0.25; }
  visionMul() { return 1 + this.upgrades.vision * 0.2; }
  popUsed() {
    let u = 0;
    for (const e of G.entities.units) if (e.team === this.id && !e.dead) u += e.popCost || 0;
    return u;
  }
  armyValue() {
    let v = 0;
    for (const e of G.entities.units) if (e.team === this.id && !e.dead) v += e.cost || 50;
    return v;
  }
  buildingCount(type) {
    let n = 0;
    for (const b of G.entities.buildings) if (b.team === this.id && !b.dead && b.type === type) n++;
    return n;
  }
  recalcPower() {
    let used = 0, gen = 50;
    for (const b of G.entities.buildings) {
      if (b.team !== this.id || b.dead || b.constructing) continue;
      if (b.power > 0) used += b.power; else gen -= b.power;
    }
    this.powerUsed = used; this.powerGen = gen;
  }
  hasPower() { return this.powerUsed <= this.powerGen; }
}

class Entity {
  constructor(team, type, kind, x, z) {
    this.id = nextId++;
    this.team = team; this.type = type; this.kind = kind;
    this.pos = new THREE.Vector3(x, 0, z);
    this.hp = 1; this.maxHp = 1; this.radius = 1;
    this.vision = 40; this.dead = false;
    this.mesh = null; this.barBg = null; this.barFg = null;
    this.target = null; this.lastAttacker = null;
    this.selected = false;
    this.spawnT = 0;
  }
  get nation() { return G.nations[this.team]; }
  muzzlePos() { return new THREE.Vector3(this.pos.x, this.pos.y + 2.2, this.pos.z); }
  makeBar(w = 4) {
    const bg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x111111, depthTest: false }));
    bg.scale.set(w, 0.5, 1); bg.renderOrder = 20;
    const fg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x39d353, depthTest: false }));
    fg.center.set(0, 0.5); fg.scale.set(w, 0.34, 1); fg.renderOrder = 21;
    this.barBg = bg; this.barFg = fg;
    this.barW = w;
    bg.visible = fg.visible = false;
  }
  updateBar() {
    if (!this.barBg) return;
    const frac = Math.max(0, this.hp / this.maxHp);
    const show = this.selected || frac < 0.999;
    this.barBg.visible = this.barFg.visible = show;
    if (show) {
      const y = this.pos.y + (this.barH || 5);
      this.barBg.position.set(this.pos.x, y, this.pos.z);
      this.barFg.position.set(this.pos.x - this.barW / 2, y, this.pos.z);
      this.barFg.scale.x = Math.max(0.001, this.barW * frac);
      this.barFg.material.color.setHex(frac > 0.55 ? 0x39d353 : frac > 0.28 ? 0xf5b301 : 0xff3b30);
    }
  }
  disposeBar() {
    if (this.barBg) { G.scene.remove(this.barBg, this.barFg); this.barBg = this.barFg = null; }
  }
}

export class Unit extends Entity {
  constructor(team, type, x, z) {
    const def = UNITS[type];
    super(team, type, def.kind, x, z);
    const n = this.nation;
    this.def = def;
    this.cost = def.cost; this.popCost = def.pop;
    this.maxHp = this.hp = Math.round(def.hp * n.hpMul());
    this.dmg = def.dmg * n.dmgMul();
    this.range = def.range; this.rate = def.rate;
    this.speed = def.speed * n.speedMul();
    this.radius = def.size * 0.55;
    this.vision = def.vision * n.visionMul();
    this.aoe = def.aoe || 0;
    this.vsAir = !!def.vsAir;
    this.aura = def.aura || null;
    this.spawns = def.spawns || null;
    this.cooldown = Math.random() * 0.5;
    this.path = null; this.pathI = 0;
    this.order = 'idle'; this.orderPos = null; this.orderTarget = null;
    this.patrolA = null; this.patrolB = null;
    this.xp = 0; this.level = 1;
    this.altitude = def.kind === 'air' ? 26 + Math.random() * 10 : 0;
    this.spawnCd = 6;
    this.wobble = Math.random() * 10;
    this.mesh = buildUnitMesh(type, n.color);
    this.barH = def.kind === 'air' ? 6 : 4.5;
    this.makeBar(def.kind === 'naval' ? 9 : 4);
    this.syncMesh();
  }
  syncMesh() {
    const w = G.world;
    if (this.kind === 'air') this.pos.y = w.heightAt(this.pos.x, this.pos.z) + this.altitude;
    else if (this.kind === 'naval') this.pos.y = MAP.waterLevel + 0.4;
    else this.pos.y = w.heightAt(this.pos.x, this.pos.z);
    this.mesh.position.copy(this.pos);
  }
  giveOrder(order, x, z, target = null) {
    this.order = order; this.orderTarget = target;
    this.orderPos = (x !== undefined) ? new THREE.Vector3(x, 0, z) : (target ? target.pos.clone() : null);
    this.path = null; this.pathI = 0; this.target = null;
    if (order === 'patrol') { this.patrolA = new THREE.Vector3(x, 0, z); }
  }
  canHit(other) {
    if (this.kind === 'ground') return other.kind === 'building' || other.kind === 'ground' || other.kind === 'naval' || (other.kind === 'air' && this.vsAir);
    if (this.kind === 'air') return true;
    if (this.kind === 'naval') return other.kind !== 'air' || this.vsAir;
    return true;
  }
  acquireTarget() {
    const ents = G.entities;
    let best = null, bestD = Infinity;
    const aggroRange = this.order === 'attackmove' || this.order === 'patrol' ? this.range * 2.2 : this.range;
    for (const e of ents.all) {
      if (e.dead || e.team < 0 || e.team === this.team) continue;
      if (!this.canHit(e)) continue;
      const d = Math.hypot(e.pos.x - this.pos.x, e.pos.z - this.pos.z);
      const r = aggroRange + (e.radius || 1);
      if (d < r && d < bestD) { best = e; bestD = d; }
    }
    return best;
  }
  update(dt) {
    if (this.dead) return;
    this.cooldown -= dt;
    const ents = G.entities;
    // aura (tanker)
    if (this.aura) {
      for (const u of ents.units) {
        if (u.dead || u.team !== this.team || u.kind !== 'air' || u === this) continue;
        if (Math.hypot(u.pos.x - this.pos.x, u.pos.z - this.pos.z) < this.aura.range) u.auraMul = this.aura.dmgMul;
        else if (u.auraMul) u.auraMul = 1;
      }
    }
    // carrier spawns fighters
    if (this.spawns) {
      this.spawnCd -= dt;
      if (this.spawnCd <= 0) {
        this.spawnCd = 14;
        const n = this.nation;
        const fighters = ents.units.filter(u => u.team === this.team && u.type === 'fighter' && !u.dead).length;
        if (fighters < 6 && n.popUsed() < n.population) {
          const f = ents.spawnUnit(this.team, 'fighter', this.pos.x + (Math.random() - 0.5) * 10, this.pos.z + (Math.random() - 0.5) * 10);
          f.giveOrder('attackmove', this.pos.x, this.pos.z);
        }
      }
    }
    // targeting
    if (!this.target || this.target.dead) this.target = this.acquireTarget();
    let moving = false;
    if (this.target && !this.target.dead) {
      const d = Math.hypot(this.target.pos.x - this.pos.x, this.target.pos.z - this.pos.z);
      const reach = this.range + (this.target.radius || 1);
      if (d <= reach) {
        this.faceToward(this.target.pos, dt);
        if (this.cooldown <= 0 && this.dmg > 0) {
          this.cooldown = this.rate;
          const dmg = this.dmg * (this.auraMul || 1) * (1 + (this.level - 1) * BALANCE.veterancyDmg);
          G.combat.fire(this, this.target, { dmg, aoe: this.aoe, kind: this.aoe ? 'shell' : 'tracer' });
          this.recoil = 1;
        }
      } else {
        moving = this.moveToward(this.target.pos.x, this.target.pos.z, dt);
      }
    } else if (this.orderPos) {
      const d = Math.hypot(this.orderPos.x - this.pos.x, this.orderPos.z - this.pos.z);
      if (d < this.radius + 2) {
        if (this.order === 'patrol') {
          const tmp = this.patrolA; this.patrolA = this.orderPos; this.orderPos = tmp;
          this.path = null;
        } else { this.orderPos = null; this.order = 'idle'; }
      } else {
        moving = this.moveToward(this.orderPos.x, this.orderPos.z, dt);
      }
    }
    if (moving) this.faceToward(this._moveTarget, dt);
    // separation
    ents.separate(this, dt);
    this.syncMesh();
    // rotor / wobble animation
    if (this.mesh.userData.rotor) this.mesh.userData.rotor.rotation.y += dt * 30;
    if (this.kind === 'air') this.mesh.position.y += Math.sin(G.time * 3 + this.wobble) * 0.15;
    if (this.recoil > 0) { this.recoil -= dt * 6; }
    this.updateBar();
  }
  faceToward(p, dt) {
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
    if (Math.abs(dx) < 0.01 && Math.abs(dz) < 0.01) return;
    const target = Math.atan2(dx, dz);
    let cur = this.mesh.rotation.y;
    let diff = target - cur;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.mesh.rotation.y = cur + diff * Math.min(1, dt * 8);
  }
  moveToward(tx, tz, dt) {
    this._moveTarget = { x: tx, z: tz };
    if (this.kind === 'air') {
      const dx = tx - this.pos.x, dz = tz - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 1) return false;
      const sp = this.speed * dt;
      this.pos.x += (dx / d) * Math.min(sp, d);
      this.pos.z += (dz / d) * Math.min(sp, d);
      return true;
    }
    if (!this.path || this.pathI >= this.path.length) {
      const naval = this.kind === 'naval';
      this.path = G.world.findPath(this.pos.x, this.pos.z, tx, tz, naval) || [{ x: tx, z: tz }];
      this.pathI = 0;
    }
    const wp = this.path[this.pathI];
    const dx = wp.x - this.pos.x, dz = wp.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 2.5) { this.pathI++; return true; }
    const sp = this.speed * dt;
    this.pos.x += (dx / d) * Math.min(sp, d);
    this.pos.z += (dz / d) * Math.min(sp, d);
    return true;
  }
  gainXp(amount) {
    this.xp += amount;
    if (this.level < 3 && this.xp >= BALANCE.xpLevel * this.level) {
      this.level++;
      this.maxHp = Math.round(this.maxHp * (1 + BALANCE.veterancyHp));
      this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.25);
      if (this.team === G.playerId) G.ui?.log(`⭐ واحد ارتقا یافت (سطح ${this.level})`);
    }
  }
}

export class Building extends Entity {
  constructor(team, type, x, z) {
    const def = BUILDINGS[type];
    super(team, type, 'building', x, z);
    const n = this.nation;
    this.def = def;
    this.maxHp = this.hp = Math.round(def.hp * n.hpMul());
    this.radius = def.size * 0.55;
    this.vision = (def.vision || 40) * n.visionMul();
    this.power = def.power || 0;
    this.income = def.income || 0;
    this.weapon = def.weapon || null;
    this.cooldown = 0;
    this.queue = []; this.rally = null;
    this.constructing = true; this.buildProgress = 0;
    this.buildTime = def.buildTime || 1;
    this.isSilo = type === 'silo';
    this.isSam = type === 'sam';
    this.isDepot = !!def.repair;
    this.mesh = buildBuildingMesh(type, n.color);
    this.barH = def.size + 4;
    this.makeBar(def.size + 2);
    this.pos.y = G.world.heightAt(x, z);
    this.mesh.position.copy(this.pos);
    this.mesh.scale.setScalar(0.05);
    G.world.reserveArea(x, z, def.size, this.id);
    n.recalcPower();
  }
  muzzlePos() { return new THREE.Vector3(this.pos.x, this.pos.y + this.def.size + 2, this.pos.z); }
  canWork() { return !this.constructing && this.nation.hasPower(); }
  update(dt) {
    if (this.dead) return;
    if (this.constructing) {
      this.buildProgress += dt / this.buildTime;
      const s = 0.05 + Math.min(1, this.buildProgress) * 0.95;
      this.mesh.scale.setScalar(s);
      if (this.buildProgress >= 1) {
        this.constructing = false;
        this.mesh.scale.setScalar(1);
        if (this.team === G.playerId) { G.audio?.buildDone(); G.ui?.log(`✅ ${this.def.name} ساخته شد`); }
        this.nation.recalcPower();
      }
    }
    this.cooldown -= dt;
    // weapon (SAM / bunker)
    if (this.weapon && this.canWork()) {
      if (!this.target || this.target.dead) {
        let best = null, bestD = Infinity;
        for (const e of G.entities.all) {
          if (e.dead || e.team < 0 || e.team === this.team) continue;
          if (this.weapon.vsAir && e.kind !== 'air' && e.kind !== 'missile') continue;
          if (!this.weapon.vsAir && e.kind === 'air') continue;
          const d = Math.hypot(e.pos.x - this.pos.x, e.pos.z - this.pos.z);
          if (d < this.weapon.range && d < bestD) { best = e; bestD = d; }
        }
        this.target = best;
      }
      if (this.target && !this.target.dead && this.cooldown <= 0) {
        this.cooldown = this.weapon.rate;
        G.combat.fire(this, this.target, { dmg: this.weapon.dmg * this.nation.dmgMul(), kind: 'tracer' });
      }
    }
    // production
    if (this.canWork() && this.queue.length > 0) {
      const q = this.queue[0];
      q.t -= dt;
      if (q.t <= 0) {
        this.queue.shift();
        const n = this.nation;
        let spot = G.entities.findSpawnSpot(this.pos.x, this.pos.z, this.def.size);
        if (UNITS[q.type].kind === 'naval') spot = G.entities.findWaterSpot(this.pos.x, this.pos.z);
        const u = G.entities.spawnUnit(this.team, q.type, spot.x, spot.z);
        if (this.rally) u.giveOrder('move', this.rally.x, this.rally.z);
        if (this.team === G.playerId) G.audio?.unitReady();
      }
    }
    // depot repair aura
    if (this.isDepot && this.canWork()) {
      for (const e of G.entities.all) {
        if (e.dead || e.team !== this.team || e === this) continue;
        if (Math.hypot(e.pos.x - this.pos.x, e.pos.z - this.pos.z) < 55 && e.hp < e.maxHp) {
          e.hp = Math.min(e.maxHp, e.hp + BALANCE.repairRate * dt);
        }
      }
    }
    this.updateBar();
  }
}

export class NeutralCity extends Entity {
  constructor(x, z, name) {
    super(-1, 'city', 'building', x, z);
    this.name = name;
    this.maxHp = this.hp = 1200;
    this.radius = 4; this.vision = 50;
    this.owner = -1;
    this.mesh = buildBuildingMesh('skyscraper', 0xcccccc);
    this.pos.y = G.world.heightAt(x, z);
    this.mesh.position.copy(this.pos);
    this.makeBar(9); this.barH = 12;
  }
  update(dt) {
    if (this.dead) return;
    // capture: any nation unit nearby
    let present = null;
    for (const u of G.entities.units) {
      if (u.dead) continue;
      if (Math.hypot(u.pos.x - this.pos.x, u.pos.z - this.pos.z) < 44) { present = u.team; break; }
    }
    if (present !== null && present !== this.owner) {
      if (this.owner >= 0) G.nations[this.owner].cities--;
      this.owner = present;
      const n = G.nations[present];
      n.cities++;
      this.mesh.children.forEach(c => { if (c.material && c.material.color) c.material = c.material.clone(); });
      setTeamColor(this.mesh, n.color);
      if (present === G.playerId) { G.ui?.log(`🏙️ ${this.name} به تصرف شما درآمد (+درآمد)`); G.audio?.capture(); }
    }
    this.updateBar();
  }
}

function setTeamColor(group, color) {
  group.traverse(o => {
    if (o.isMesh && o.userData.teamColor) o.material.color.setHex(color);
  });
}

// ---------- mesh builders ----------
function mat(color, rough = 0.7, metal = 0.25) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
}
function box(w, h, d, color, x = 0, y = 0, z = 0, teamColor = false) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  if (teamColor) m.userData.teamColor = true;
  return m;
}
function cyl(rt, rb, h, color, x = 0, y = 0, z = 0, seg = 8, teamColor = false) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat(color));
  m.position.set(x, y, z);
  m.castShadow = true;
  if (teamColor) m.userData.teamColor = true;
  return m;
}

export function buildUnitMesh(type, teamColor) {
  const g = new THREE.Group();
  const tc = teamColor;
  switch (type) {
    case 'soldier': {
      g.add(box(0.9, 1.1, 0.9, 0x4a5d3a, 0, 0.9, 0));
      g.add(box(0.7, 0.5, 0.7, 0x3a4a2e, 0, 1.7, 0));
      g.add(box(0.16, 0.16, 1.4, 0x222222, 0.3, 1.1, 0.5));
      g.add(box(1.0, 0.25, 1.0, tc, 0, 1.35, 0, true));
      break;
    }
    case 'tank': {
      g.add(box(2.6, 0.9, 3.6, 0x556b2f, 0, 0.7, 0));
      g.add(box(1.7, 0.7, 1.9, 0x4a5d28, 0, 1.45, -0.2));
      g.add(cyl(0.16, 0.16, 2.2, 0x333333, 0, 1.5, 1.6));
      g.children[2].rotation.x = Math.PI / 2;
      g.add(box(2.7, 0.3, 0.8, tc, 0, 1.2, 1.4, true));
      g.add(box(0.5, 0.5, 3.7, 0x2e2e2e, -1.35, 0.5, 0));
      g.add(box(0.5, 0.5, 3.7, 0x2e2e2e, 1.35, 0.5, 0));
      break;
    }
    case 'artillery': {
      g.add(box(2.4, 0.8, 3.2, 0x6b5a2f, 0, 0.7, 0));
      g.add(cyl(0.5, 0.6, 1.4, 0x5a4a28, 0, 1.4, -0.6));
      const barrel = cyl(0.18, 0.22, 3.0, 0x333333, 0, 2.0, 0.9);
      barrel.rotation.x = Math.PI / 2.6;
      g.add(barrel);
      g.add(box(2.5, 0.25, 0.7, tc, 0, 1.1, 1.2, true));
      break;
    }
    case 'aa': {
      g.add(box(2.2, 0.8, 3.2, 0x4a5a6b, 0, 0.7, 0));
      g.add(box(1.4, 0.6, 1.4, 0x3d4c5c, 0, 1.4, 0));
      const gun = cyl(0.12, 0.12, 1.8, 0x222222, 0, 2.2, 0.3);
      gun.rotation.x = -Math.PI / 3;
      g.add(gun);
      g.add(box(2.3, 0.25, 0.7, tc, 0, 1.1, 1.3, true));
      break;
    }
    case 'fighter': {
      const body = cyl(0.35, 0.5, 4.2, 0x9aa5b1, 0, 0, 0);
      body.rotation.x = Math.PI / 2;
      g.add(body);
      g.add(box(3.4, 0.14, 1.1, 0x7d8894, 0, 0, -0.6));
      g.add(box(0.14, 0.9, 0.9, 0x7d8894, 0, 0.4, -1.8));
      g.add(box(0.7, 0.35, 1.2, tc, 0, 0.35, 0.4, true));
      g.add(box(2.6, 0.12, 0.5, 0x7d8894, 0, 0, 1.2));
      break;
    }
    case 'drone': {
      g.add(box(1.4, 0.4, 1.4, 0x3a3a3a, 0, 0, 0));
      const r1 = box(2.6, 0.08, 0.3, 0x555555, 0, 0.25, 0);
      const r2 = box(0.3, 0.08, 2.6, 0x555555, 0, 0.25, 0);
      g.add(r1, r2);
      g.userData.rotor = r1;
      g.add(box(0.5, 0.2, 0.5, tc, 0, -0.25, 0, true));
      break;
    }
    case 'heli': {
      g.add(box(1.4, 1.0, 3.4, 0x5a6b4a, 0, 0, 0));
      g.add(box(1.1, 0.7, 1.0, 0x8aa5c5, 0, 0.1, 1.6));
      const rotor = box(5.2, 0.08, 0.4, 0x333333, 0, 0.8, 0);
      g.add(rotor);
      g.userData.rotor = rotor;
      g.add(box(0.3, 0.3, 2.2, 0x4a5a3a, 0, 0.2, -2.4));
      g.add(box(1.5, 0.2, 0.6, tc, 0, -0.4, 0.8, true));
      break;
    }
    case 'tanker': {
      const body = cyl(0.6, 0.8, 5.0, 0xc5ccd4, 0, 0, 0);
      body.rotation.x = Math.PI / 2;
      g.add(body);
      g.add(box(4.2, 0.16, 1.4, 0xaab2bc, 0, 0, -0.8));
      g.add(box(0.16, 1.1, 1.0, 0xaab2bc, 0, 0.5, -2.2));
      g.add(box(1.0, 0.5, 1.6, tc, 0, 0.45, 0.6, true));
      break;
    }
    case 'carrier': {
      g.add(box(9, 2.2, 22, 0x5a6672, 0, 1.2, 0));
      g.add(box(10.5, 0.5, 23, 0x6e7a86, 0, 2.5, 0));
      g.add(box(2.2, 2.4, 3.0, 0x4a545e, 3.4, 3.8, -4));
      g.add(box(0.4, 3.2, 0.4, 0x333333, 3.4, 5.2, -4));
      g.add(box(3.0, 0.3, 1.0, tc, 0, 2.9, 8, true));
      g.add(box(2.0, 0.8, 1.2, 0x8a95a0, -2, 3.0, 2));
      g.add(box(2.0, 0.8, 1.2, 0x8a95a0, 2, 3.0, -1));
      break;
    }
  }
  return g;
}

export function buildBuildingMesh(type, teamColor) {
  const g = new THREE.Group();
  const tc = teamColor;
  const wall = 0xb8b0a0, wall2 = 0x9a9284, dark = 0x5a5548;
  switch (type) {
    case 'hq': {
      g.add(box(9, 5, 9, wall, 0, 2.5, 0));
      g.add(box(6, 3.5, 6, wall2, 0, 6.7, 0));
      g.add(box(3, 2.5, 3, dark, 0, 9.7, 0));
      g.add(cyl(0.12, 0.12, 4, 0x888888, 0, 12, 0));
      g.add(box(2.2, 1.3, 0.1, tc, 1.1, 13.2, 0, true));
      g.add(box(9.4, 0.5, 9.4, tc, 0, 5.2, 0, true));
      break;
    }
    case 'barracks': {
      g.add(box(7, 3, 6, wall, 0, 1.5, 0));
      g.add(box(7.4, 0.4, 6.4, dark, 0, 3.2, 0));
      g.add(box(2, 1.6, 0.3, tc, 0, 1.2, 3.1, true));
      break;
    }
    case 'factory': {
      g.add(box(8, 4, 7, 0xa89a80, 0, 2, 0));
      g.add(cyl(0.8, 0.8, 5, 0x777777, -2.5, 6.5, 0));
      g.add(cyl(0.8, 0.8, 4, 0x777777, 0.5, 6, 0));
      g.add(box(8.4, 0.4, 7.4, tc, 0, 4.2, 0, true));
      break;
    }
    case 'airbase': {
      g.add(box(8, 3, 7, wall2, 0, 1.5, 0));
      g.add(box(9, 0.3, 9, 0x8a8a8a, 0, 0.2, 0));
      g.add(box(3, 2, 0.3, tc, 0, 1.4, 3.6, true));
      g.add(cyl(0.1, 0.1, 5, 0xaaaaaa, 3, 5.5, 0));
      break;
    }
    case 'shipyard': {
      g.add(box(9, 4, 8, 0x9a8a70, 0, 2, 0));
      g.add(box(10, 0.4, 9, dark, 0, 4.2, 0));
      g.add(cyl(1.0, 1.0, 6, 0x666666, -3, 7, 0));
      g.add(box(9.4, 0.4, 8.4, tc, 0, 4.4, 0, true));
      break;
    }
    case 'silo': {
      g.add(box(5, 2.5, 5, 0x8a8578, 0, 1.25, 0));
      g.add(cyl(1.6, 1.8, 2.2, 0x6a6558, 0, 3.6, 0));
      g.add(cyl(1.7, 1.7, 0.4, 0x444444, 0, 4.8, 0));
      g.add(box(5.4, 0.4, 5.4, tc, 0, 2.7, 0, true));
      break;
    }
    case 'sam': {
      g.add(box(4, 1.6, 4, 0x7a7568, 0, 0.8, 0));
      const launcher = box(2.6, 0.8, 3.4, 0x5a5548, 0, 2.2, 0);
      launcher.rotation.x = -0.5;
      g.add(launcher);
      g.add(box(4.4, 0.3, 4.4, tc, 0, 1.7, 0, true));
      break;
    }
    case 'tower': {
      g.add(cyl(1.2, 1.6, 9, 0x9a9284, 0, 4.5, 0));
      g.add(box(3.4, 1.6, 3.4, wall, 0, 9.8, 0));
      g.add(box(3.8, 0.3, 3.8, tc, 0, 10.7, 0, true));
      break;
    }
    case 'skyscraper': {
      g.add(box(4.5, 11, 4.5, 0x7d8a99, 0, 5.5, 0));
      g.add(box(3.5, 7, 3.5, 0x6d7a89, 1, 3.5, 1));
      g.add(box(4.7, 0.4, 4.7, tc, 0, 11.2, 0, true));
      break;
    }
    case 'powerplant': {
      g.add(box(6, 3.5, 6, 0x8a8078, 0, 1.75, 0));
      g.add(cyl(0.9, 1.1, 7, 0xaa4444, -1.8, 7, 0));
      g.add(cyl(0.9, 1.1, 5.5, 0xaa4444, 1.8, 6.25, 0));
      g.add(box(6.4, 0.4, 6.4, tc, 0, 3.7, 0, true));
      break;
    }
    case 'radar': {
      g.add(box(4, 2.5, 4, 0x8a8578, 0, 1.25, 0));
      g.add(cyl(0.2, 0.2, 4, 0x666666, 0, 4.5, 0));
      const dish = new THREE.Mesh(new THREE.SphereGeometry(1.6, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2.4), mat(0xcccccc));
      dish.position.set(0, 6.5, 0);
      dish.castShadow = true;
      g.add(dish);
      g.userData.dish = dish;
      break;
    }
    case 'depot': {
      g.add(box(5, 2.5, 5, 0xa89880, 0, 1.25, 0));
      g.add(box(5.4, 0.4, 5.4, 0xffaa33, 0, 2.7, 0));
      g.add(box(2, 1.4, 0.3, tc, 0, 1.1, 2.6, true));
      break;
    }
    case 'bunker': {
      g.add(box(4, 2, 4, 0x7a7568, 0, 1, 0));
      g.add(cyl(0.9, 1.1, 1.6, 0x5a5548, 0, 2.8, 0));
      g.add(cyl(0.12, 0.12, 2.4, 0x333333, 0, 3.8, 0.4));
      g.children[2].rotation.x = Math.PI / 2.4;
      break;
    }
  }
  return g;
}

// ---------- entity manager ----------
export class EntityManager {
  constructor(scene) {
    this.scene = scene;
    this.units = []; this.buildings = []; this.cities = [];
    this.all = [];
    this.spatial = new Map();
    this.cellSize = 10;
  }
  add(e) {
    this.all.push(e);
    if (e instanceof Unit) this.units.push(e);
    else if (e instanceof Building) this.buildings.push(e);
    else if (e instanceof NeutralCity) this.cities.push(e);
    e.mesh.userData.entityId = e.id;
    this.scene.add(e.mesh);
    if (e.barBg) { this.scene.add(e.barBg, e.barFg); }
  }
  spawnUnit(team, type, x, z) {
    const u = new Unit(team, type, x, z);
    this.add(u);
    return u;
  }
  spawnBuilding(team, type, x, z) {
    const b = new Building(team, type, x, z);
    this.add(b);
    return b;
  }
  findWaterSpot(x, z) {
    for (let r = 10; r < MAP.size; r += 10) {
      for (let a = 0; a < Math.PI * 2; a += 0.3) {
        const nx = x + Math.cos(a) * r, nz = z + Math.sin(a) * r;
        if (Math.abs(nx) < MAP.size / 2 && Math.abs(nz) < MAP.size / 2 && G.world.isWater(nx, nz)) return { x: nx, z: nz };
      }
    }
    return { x, z };
  }
  findSpawnSpot(x, z, size) {
    for (let r = size; r < size + 30; r += 3) {
      for (let a = 0; a < Math.PI * 2; a += 0.5) {
        const nx = x + Math.cos(a) * r, nz = z + Math.sin(a) * r;
        if (G.world.areaFree(nx, nz, 2)) return { x: nx, z: nz };
      }
    }
    return { x: x + size + 4, z };
  }
  damage(e, dmg, attackerTeam) {
    if (e.dead || dmg <= 0) return;
    e.hp -= dmg;
    e.lastAttacker = attackerTeam;
    if (e.hp <= 0) this.kill(e, attackerTeam);
  }
  kill(e, attackerTeam) {
    e.dead = true;
    e.hp = 0;
    const n = G.nations[e.team];
    // explosion + wreck
    const big = e instanceof Building || e.type === 'carrier';
    G.combat.explode(e.pos, big ? 12 : 5, 0, attackerTeam);
    if (e instanceof Building) {
      G.world.freeArea(e.pos.x, e.pos.z, e.def.size);
      // rubble
      const rubble = new THREE.Mesh(new THREE.BoxGeometry(e.def.size * 0.8, 1, e.def.size * 0.8), mat(0x3a3630, 1, 0));
      rubble.position.set(e.pos.x, G.world.heightAt(e.pos.x, e.pos.z) + 0.4, e.pos.z);
      rubble.rotation.y = Math.random();
      this.scene.add(rubble);
      if (e.type === 'hq' && n) {
        n.alive = false; n.defeatedAt = G.time;
        G.ui?.log(`💀 ${n.nameFa} نابود شد!`);
        G.ui?.checkVictory();
      }
      n?.recalcPower();
    } else if (e instanceof Unit) {
      // wreck for vehicles
      if (e.kind === 'ground' || e.kind === 'naval') {
        const wreck = new THREE.Mesh(new THREE.BoxGeometry(e.def.size, 0.8, e.def.size), mat(0x2a2a2a, 1, 0));
        wreck.position.set(e.pos.x, e.pos.y + 0.3, e.pos.z);
        wreck.rotation.set(Math.random() * 0.4, Math.random() * 3, Math.random() * 0.4);
        this.scene.add(wreck);
      }
      // xp to killer
      if (attackerTeam !== null && attackerTeam !== undefined && G.nations[attackerTeam]) {
        for (const u of this.units) {
          if (u.team === attackerTeam && !u.dead && Math.hypot(u.pos.x - e.pos.x, u.pos.z - e.pos.z) < 90) u.gainXp(BALANCE.xpPerKill);
        }
      }
      if (e.team === G.playerId) { G.stats.losses++; G.audio?.unitLost(); }
      else if (attackerTeam === G.playerId) { G.stats.kills++; }
    }
    this.scene.remove(e.mesh);
    e.disposeBar();
    if (G.selected.includes(e)) G.selected = G.selected.filter(s => s !== e);
  }
  tryIntercept(missile) {
    // SAM / AA / carrier AA can shoot down ballistic missiles
    for (const e of this.all) {
      if (e.dead || e.team === missile.from.team) continue;
      const isAA = (e instanceof Building && e.isSam) || (e instanceof Unit && (e.vsAir || e.type === 'aa'));
      if (!isAA) continue;
      const range = e instanceof Building ? e.weapon.range : e.range;
      const d = Math.hypot(e.pos.x - missile.mesh.position.x, e.pos.z - missile.mesh.position.z);
      if (d < range && Math.random() < 0.5) {
        G.combat.explode(missile.mesh.position, 4, 0, e.team);
        if (e.team === G.playerId) G.ui?.log('🛡️ پدافند موشک را سرنگون کرد!');
        return true;
      }
    }
    return false;
  }
  nationAt(x, z) {
    let best = -1, bestD = Infinity;
    for (const n of G.nations) {
      if (!n.hq || n.hq.dead) continue;
      const d = Math.hypot(n.hq.pos.x - x, n.hq.pos.z - z);
      if (d < bestD) { bestD = d; best = n.id; }
    }
    return best;
  }
  rebuildSpatial() {
    this.spatial.clear();
    for (const u of this.units) {
      if (u.dead) continue;
      const key = Math.floor(u.pos.x / this.cellSize) + ':' + Math.floor(u.pos.z / this.cellSize);
      if (!this.spatial.has(key)) this.spatial.set(key, []);
      this.spatial.get(key).push(u);
    }
  }
  separate(u, dt) {
    const cx = Math.floor(u.pos.x / this.cellSize), cz = Math.floor(u.pos.z / this.cellSize);
    let px = 0, pz = 0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const arr = this.spatial.get((cx + dx) + ':' + (cz + dz));
      if (!arr) continue;
      for (const o of arr) {
        if (o === u || o.dead) continue;
        const ddx = u.pos.x - o.pos.x, ddz = u.pos.z - o.pos.z;
        const d = Math.hypot(ddx, ddz);
        const min = u.radius + o.radius + 0.4;
        if (d > 0.001 && d < min) { px += (ddx / d) * (min - d); pz += (ddz / d) * (min - d); }
      }
    }
    const push = Math.min(1, dt * 6);
    u.pos.x += px * push; u.pos.z += pz * push;
  }
  cleanup() {
    this.units = this.units.filter(u => !u.dead);
    this.buildings = this.buildings.filter(b => !b.dead);
    this.all = this.all.filter(e => !e.dead);
  }
  update(dt) {
    this.rebuildSpatial();
    for (const u of this.units) u.update(dt);
    for (const b of this.buildings) b.update(dt);
    for (const c of this.cities) c.update(dt);
    // radar dish spin
    for (const b of this.buildings) {
      if (b.mesh.userData.dish) b.mesh.userData.dish.rotation.y += dt * 1.5;
    }
    if (Math.random() < dt * 2) this.cleanup();
  }
  clear() {
    for (const e of this.all) { this.scene.remove(e.mesh); e.disposeBar(); }
    this.units = []; this.buildings = []; this.cities = []; this.all = [];
  }
}
