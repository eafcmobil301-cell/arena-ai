// ===== AI: 11 nations with distinct personalities =====
import { UNITS, BUILDINGS, PERSONALITIES, BALANCE } from './config.js';
import { G } from './state.js';

const BUILD_ORDER = ['barracks', 'factory', 'powerplant', 'airbase', 'skyscraper', 'sam', 'tower', 'silo', 'radar', 'bunker', 'depot', 'shipyard'];

export class AIBrain {
  constructor(nation) {
    this.n = nation;
    this.p = PERSONALITIES[nation.personality] || PERSONALITIES.balanced;
    this.timer = Math.random() * 2;
    this.attackTimer = 20 + Math.random() * 30;
    this.targetNation = null;
    this.defendMode = false;
    this.buildQueue = [];
    this.upgradeQueue = [];
    this.difficulty = G.difficulty;
    this.ecoBonus = this.difficulty === 'hard' ? 1.5 : this.difficulty === 'easy' ? 0.7 : 1.0;
    this.react = this.difficulty === 'hard' ? 0.5 : this.difficulty === 'easy' ? 1.6 : 1.0;
  }

  update(dt) {
    const n = this.n;
    if (!n.alive || !n.hq || n.hq.dead) return;
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = BALANCE.aiTick * this.react * (0.7 + Math.random() * 0.6);
    this.think();
  }

  think() {
    const n = this.n, ents = G.entities, p = this.p;
    const hq = n.hq;
    if (!hq || hq.dead) return;

    // --- economy management ---
    const income = this.estimateIncome();
    n.treasury += income * BALANCE.aiTick * this.ecoBonus * 0.4; // small AI stipend so game progresses

    // --- build order ---
    if (this.buildQueue.length === 0) this.planBuilds();
    this.executeBuilds();

    // --- production ---
    this.produce();

    // --- upgrades ---
    this.maybeUpgrade();

    // --- missiles ---
    this.maybeMissiles();

    // --- army & attacks ---
    this.attackTimer -= BALANCE.aiTick;
    const army = n.armyValue();
    const threshold = 700 * p.army * (0.8 + p.aggro * 0.5);
    // defend if under attack
    const threat = this.detectThreat();
    if (threat) {
      this.defendMode = true;
      this.rallyDefense(threat);
    } else this.defendMode = false;

    if (!this.defendMode && army > threshold && this.attackTimer <= 0) {
      this.launchAttack();
      this.attackTimer = (26 - p.aggro * 14) * (0.8 + Math.random() * 0.7);
    }
    // expand to neutral cities
    if (Math.random() < 0.25) this.expand();
  }

  estimateIncome() {
    const n = this.n;
    let inc = BALANCE.baseIncome + n.population * BALANCE.popTax + n.cities * BALANCE.cityIncome;
    for (const b of G.entities.buildings) if (b.team === n.id && !b.dead && b.income) inc += b.income;
    return inc * n.ecoMul();
  }

  planBuilds() {
    const n = this.n, p = this.p;
    const q = [];
    const need = (t, c) => n.buildingCount(t) < c;
    if (need('barracks', 1)) q.push('barracks');
    if (need('factory', 1)) q.push('factory');
    if (n.powerUsed > n.powerGen * 0.8 && need('powerplant', 3)) q.push('powerplant');
    if (need('airbase', p.air > 0.4 ? 2 : 1)) q.push('airbase');
    const skyTarget = Math.round(2 + p.eco * 2);
    if (need('skyscraper', skyTarget)) q.push('skyscraper');
    if (need('sam', 2)) q.push('sam');
    if (need('tower', 1)) q.push('tower');
    if (p.missile > 0.5 && need('silo', 2)) q.push('silo');
    if (need('radar', 1)) q.push('radar');
    if (need('bunker', 2)) q.push('bunker');
    if (need('depot', 1)) q.push('depot');
    if (p.naval > 0.4 && need('shipyard', 1)) q.push('shipyard');
    if (need('factory', 2)) q.push('factory');
    if (need('barracks', 2)) q.push('barracks');
    this.buildQueue = q;
  }

  executeBuilds() {
    const n = this.n, ents = G.entities;
    while (this.buildQueue.length > 0) {
      const type = this.buildQueue[0];
      const def = BUILDINGS[type];
      if (n.buildingCount(type) >= 3 && type !== 'skyscraper') { this.buildQueue.shift(); continue; }
      if (n.treasury < def.cost) break;
      const spot = this.findBuildSpot(def.size);
      if (!spot) { this.buildQueue.shift(); continue; }
      n.treasury -= def.cost;
      ents.spawnBuilding(n.id, type, spot.x, spot.z);
      this.buildQueue.shift();
    }
  }

  findBuildSpot(size) {
    const hq = this.n.hq;
    for (let r = 14; r < 90; r += 6) {
      for (let a = 0; a < Math.PI * 2; a += 0.35) {
        const x = hq.pos.x + Math.cos(a) * r, z = hq.pos.z + Math.sin(a) * r;
        if (G.world.areaFree(x, z, size)) return { x, z };
      }
    }
    return null;
  }

  produce() {
    const n = this.n, ents = G.entities, p = this.p;
    for (const b of ents.buildings) {
      if (b.team !== n.id || b.dead || b.constructing || !b.def.trains) continue;
      if (b.queue.length >= 3) continue;
      const type = this.pickUnit(b.def.trains, p);
      if (!type) continue;
      const def = UNITS[type];
      if (n.treasury < def.cost) continue;
      if (n.popUsed() + def.pop > n.population) continue;
      if (ents.units.filter(u => u.team === n.id && !u.dead).length >= BALANCE.maxUnitsPerNation) continue;
      n.treasury -= def.cost;
      b.queue.push({ type, t: def.buildTime * (0.8 + Math.random() * 0.4) });
      // rally toward front
      const front = this.frontPoint();
      if (front) b.rally = front;
    }
  }

  pickUnit(options, p) {
    const weights = [];
    for (const t of options) {
      let w = 1;
      if (t === 'soldier') w = this.n.personality === 'swarm' ? 5 : 1.2;
      if (t === 'tank') w = 3;
      if (t === 'artillery') w = this.n.personality === 'siege' ? 3 : 1;
      if (t === 'aa') w = 1.2;
      if (t === 'fighter') w = 1 + p.air * 4;
      if (t === 'drone') w = 1 + p.air * 2;
      if (t === 'heli') w = 1.5;
      if (t === 'tanker') w = 0.4;
      if (t === 'carrier') w = 1 + p.naval * 3;
      weights.push(w);
    }
    let sum = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * sum;
    for (let i = 0; i < options.length; i++) { r -= weights[i]; if (r <= 0) return options[i]; }
    return options[0];
  }

  maybeUpgrade() {
    const n = this.n;
    const order = ['dmg', 'armor', 'eco', 'speed', 'vision'];
    for (const u of order) {
      if (n.upgrades[u] >= 3) continue;
      const cost = 350 + n.upgrades[u] * 150;
      if (n.treasury > cost * 2.2 && Math.random() < 0.3) {
        n.treasury -= cost;
        n.upgrades[u]++;
        return;
      }
    }
  }

  maybeMissiles() {
    const n = this.n, p = this.p;
    if (p.missile < 0.3) return;
    if (n.missileCd > 0) return;
    const silos = G.entities.buildings.filter(b => b.team === n.id && !b.dead && b.isSilo && b.canWork());
    if (silos.length === 0) return;
    if (n.treasury < BALANCE.missileCost) return;
    // target: enemy HQ or dense building cluster
    const target = this.pickMissileTarget();
    if (!target) return;
    n.treasury -= BALANCE.missileCost;
    n.missileCd = BALANCE.missileCooldown * (1.2 - p.missile * 0.5);
    G.combat.launchMissile(silos[0], target);
  }

  pickMissileTarget() {
    const n = this.n;
    let best = null, bestScore = -Infinity;
    for (const m of G.nations) {
      if (m.id === n.id || !m.alive || !m.hq || m.hq.dead) continue;
      const d = Math.hypot(m.hq.pos.x - n.hq.pos.x, m.hq.pos.z - n.hq.pos.z);
      const score = 1000 - d + Math.random() * 300 + (m.id === G.playerId ? 150 : 0);
      if (score > bestScore) { bestScore = score; best = m.hq.pos; }
    }
    return best;
  }

  detectThreat() {
    const n = this.n;
    for (const u of G.entities.units) {
      if (u.dead || u.team === n.id) continue;
      if (Math.hypot(u.pos.x - n.hq.pos.x, u.pos.z - n.hq.pos.z) < 130) return u;
    }
    return null;
  }

  rallyDefense(threat) {
    const n = this.n;
    for (const u of G.entities.units) {
      if (u.team !== n.id || u.dead) continue;
      if (Math.hypot(u.pos.x - n.hq.pos.x, u.pos.z - n.hq.pos.z) < 200) {
        u.giveOrder('attackmove', threat.pos.x, threat.pos.z);
      }
    }
  }

  frontPoint() {
    const n = this.n;
    if (this.targetNation && this.targetNation.hq && !this.targetNation.hq.dead) {
      const t = this.targetNation.hq.pos;
      return { x: n.hq.pos.x + (t.x - n.hq.pos.x) * 0.35, z: n.hq.pos.z + (t.z - n.hq.pos.z) * 0.35 };
    }
    return null;
  }

  launchAttack() {
    const n = this.n, ents = G.entities;
    // pick target: weakest alive nation (prefer player sometimes for drama)
    let best = null, bestScore = Infinity;
    for (const m of G.nations) {
      if (m.id === n.id || !m.alive || !m.hq || m.hq.dead) continue;
      const d = Math.hypot(m.hq.pos.x - n.hq.pos.x, m.hq.pos.z - n.hq.pos.z);
      const score = m.armyValue() + d * 0.4 - (m.id === G.playerId ? 250 : 0) + Math.random() * 400;
      if (score < bestScore) { bestScore = score; best = m; }
    }
    if (!best) return;
    this.targetNation = best;
    const tx = best.hq.pos.x, tz = best.hq.pos.z;
    let sent = 0;
    for (const u of ents.units) {
      if (u.team !== n.id || u.dead) continue;
      // keep some defenders at home
      if (Math.hypot(u.pos.x - n.hq.pos.x, u.pos.z - n.hq.pos.z) < 60 && Math.random() < 0.5) continue;
      u.giveOrder('attackmove', tx + (Math.random() - 0.5) * 40, tz + (Math.random() - 0.5) * 40);
      sent++;
    }
    if (sent > 0 && best.id === G.playerId) {
      G.ui?.alert(`⚠️ ${n.nameFa} به شما حمله کرد!`);
      G.audio?.alarm();
    }
  }

  expand() {
    const n = this.n, ents = G.entities;
    const city = ents.cities.find(c => c.owner !== n.id && !c.dead);
    if (!city) return;
    const squad = ents.units.filter(u => u.team === n.id && !u.dead && Math.hypot(u.pos.x - n.hq.pos.x, u.pos.z - n.hq.pos.z) < 150).slice(0, 4);
    for (const u of squad) u.giveOrder('move', city.pos.x, city.pos.z);
  }
}

export class AIManager {
  constructor() { this.brains = []; }
  init() {
    this.brains = [];
    for (const n of G.nations) {
      if (n.isAI) {
        const b = new AIBrain(n);
        n.ai = b;
        this.brains.push(b);
      }
    }
  }
  update(dt) {
    for (const b of this.brains) b.update(dt);
  }
}
