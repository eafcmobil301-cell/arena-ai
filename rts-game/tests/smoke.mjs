import assert from 'node:assert/strict';
import * as THREE from 'three';
import { NATIONS, UNITS, BUILDINGS } from '../js/config.js';
import { G } from '../js/state.js';
import { World } from '../js/world.js';
import { Nation, EntityManager, NeutralCity } from '../js/entities.js';
import { Combat } from '../js/combat.js';
import { AIManager } from '../js/ai.js';

globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ fillRect() {}, createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} }) }) };
G.scene = new THREE.Scene();
G.camera = new THREE.PerspectiveCamera();
G.world = new World(G.scene);
G.entities = new EntityManager(G.scene);
G.combat = new Combat(G.scene);
G.ui = { log() {}, alert() {}, missileWarning() {}, checkVictory() {} };
G.audio = { shot() {}, unitReady() {}, buildDone() {}, capture() {}, unitLost() {}, alarm() {}, explosion() {} };
G.nations = NATIONS.map((n, i) => new Nation(n, i));
G.player = G.nations[0];
for (const n of G.nations) {
  const p = G.world.nationStart(n.id);
  n.hq = G.entities.spawnBuilding(n.id, 'hq', p.x, p.z);
  n.hq.constructing = false; n.hq.mesh.scale.setScalar(1);
  G.entities.spawnUnit(n.id, 'soldier', p.x + 15, p.z + 15);
}
const city = new NeutralCity(0, 200, 'Test');
G.entities.add(city);
assert.equal(G.entities.units[0].mesh.userData.entityId, G.entities.units[0].id);
assert.equal(G.entities.units[0].canHit(G.nations[1].hq), true);
const w = G.entities.findWaterSpot(0, 200);
assert.equal(G.world.isWater(w.x, w.z), true);
const p = G.world.nationStart(0);
const shipyard = G.entities.spawnBuilding(0, 'shipyard', p.x + 40, p.z);
shipyard.constructing = false;
shipyard.queue.push({ type: 'carrier', t: 0 });
shipyard.nation.powerUsed = 0;
shipyard.update(0.1);
assert.ok(G.entities.units.some(u => u.type === 'carrier'));
const capturer = G.entities.spawnUnit(0, 'soldier', city.pos.x, city.pos.z);
city.update(0.1);
assert.equal(city.owner, 0);
assert.equal(G.nations[0].cities, 1);
capturer.pos.set(500, 0, 500);
G.entities.spawnUnit(1, 'soldier', city.pos.x, city.pos.z);
city.update(0.1);
assert.equal(city.owner, 1);
assert.equal(G.nations[0].cities, 0);
const target = G.nations[1].hq;
const hp = target.hp;
G.combat.fire(G.entities.units[0], target, { dmg: 10, speed: 100000 });
G.combat.update(1);
assert.equal(target.hp, hp - 10);
const ai = new AIManager(); ai.init();
assert.equal(ai.brains.length, 11);
for (let i = 0; i < 80; i++) {
  G.time += 0.1;
  G.entities.update(0.1); G.combat.update(0.1); ai.update(0.1);
}
G.world.updateFog(G.entities.all.filter(e => e.team === 0));
assert.ok(G.nations.every(n => Number.isFinite(n.treasury)));
for (const type of Object.keys(UNITS)) {
  const unit = G.entities.spawnUnit(0, type, p.x + 70, p.z + 70);
  assert.ok(unit.mesh, `unit model: ${type}`);
}
for (const type of Object.keys(BUILDINGS)) {
  const building = G.entities.spawnBuilding(0, type, p.x + 85, p.z + 85);
  assert.ok(building.mesh, `building model: ${type}`);
}
console.log('Smoke test passed: 12 nations, 11 AI controllers, production, combat loop and fog.');
