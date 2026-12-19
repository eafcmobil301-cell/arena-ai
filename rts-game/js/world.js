// ===== World: terrain, water, pathfinding, fog of war =====
import * as THREE from 'three';
import { MAP, NATIONS } from './config.js';
import { G } from './state.js';

function makeNoise(seed) {
  let s = seed;
  const rand = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  const perm = new Uint8Array(512);
  const p = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const fade = t => t * t * (3 - 2 * t);
  const grad = (h, x, y) => {
    switch (h & 7) {
      case 0: return x + y; case 1: return x - y; case 2: return y - x; case 3: return -x - y;
      case 4: return x; case 5: return -x; case 6: return y; default: return -y;
    }
  };
  function noise(x, y) {
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255;
    x -= Math.floor(x); y -= Math.floor(y);
    const u = fade(x), v = fade(y);
    const a = perm[X] + Y, b = perm[X + 1] + Y;
    return (1 - u) * (1 - v) * grad(perm[a], x, y) + u * (1 - v) * grad(perm[b], x - 1, y) +
           (1 - u) * v * grad(perm[a + 1], x, y - 1) + u * v * grad(perm[b + 1], x - 1, y - 1);
  }
  return (x, y, oct = 4) => {
    let v = 0, amp = 1, f = 1, tot = 0;
    for (let i = 0; i < oct; i++) { v += noise(x * f, y * f) * amp; tot += amp; amp *= 0.5; f *= 2.1; }
    return v / tot;
  };
}

export class World {
  constructor(scene) {
    this.scene = scene;
    this.size = MAP.size;
    this.half = MAP.size / 2;
    this.cell = MAP.cell;
    this.gw = Math.ceil(MAP.size / MAP.cell);
    this.gh = this.gw;
    this.heights = new Float32Array(this.gw * this.gh);
    this.walkGround = new Uint8Array(this.gw * this.gh);
    this.walkNaval = new Uint8Array(this.gw * this.gh);
    this.buildingGrid = new Int16Array(this.gw * this.gh).fill(-1);
    this._genTerrain();
    this._buildMeshes();
    this._genDecor();
    this._initFog();
  }

  idx(gx, gz) { return gz * this.gw + gx; }
  worldToGrid(x, z) {
    return { gx: Math.floor((x + this.half) / this.cell), gz: Math.floor((z + this.half) / this.cell) };
  }
  gridToWorld(gx, gz) {
    return { x: gx * this.cell - this.half + this.cell / 2, z: gz * this.cell - this.half + this.cell / 2 };
  }
  inBounds(gx, gz) { return gx >= 0 && gz >= 0 && gx < this.gw && gz < this.gh; }

  heightAt(x, z) {
    const { gx, gz } = this.worldToGrid(x, z);
    const cx = Math.max(0, Math.min(this.gw - 1, gx)), cz = Math.max(0, Math.min(this.gh - 1, gz));
    return this.heights[this.idx(cx, cz)];
  }
  isWater(x, z) { return this.heightAt(x, z) < MAP.waterLevel; }

  _genTerrain() {
    const noise = makeNoise(1337);
    const { gw, gh, half } = this;
    for (let gz = 0; gz < gh; gz++) {
      for (let gx = 0; gx < gw; gx++) {
        const { x, z } = this.gridToWorld(gx, gz);
        const d = Math.hypot(x, z) / half; // 0 center .. ~1.4 corners
        let h = noise(x * 0.0016 + 10, z * 0.0016 + 10, 4) * 7 + noise(x * 0.006, z * 0.006, 3) * 2.2;
        // central lake
        const lake = Math.max(0, 1 - Math.hypot(x, z) / (half * 0.34));
        h -= lake * lake * 9;
        // raise edges slightly (island feel)
        h += Math.max(0, d - 0.85) * 6;
        h += 2.2;
        this.heights[this.idx(gx, gz)] = h;
        this.walkGround[this.idx(gx, gz)] = h >= MAP.waterLevel ? 1 : 0;
        this.walkNaval[this.idx(gx, gz)] = h < MAP.waterLevel ? 1 : 0;
      }
    }
    // flatten nation start areas + neutral cities
    for (const n of NATIONS) {
      const sp = this.nationStart(n.id);
      this._flatten(sp.x, sp.z, 95, 2.6);
    }
    for (const c of this.neutralCities()) this._flatten(c.x, c.z, 55, 2.4);
    // recompute walkability after flatten
    for (let i = 0; i < this.heights.length; i++) {
      this.walkGround[i] = this.heights[i] >= MAP.waterLevel ? 1 : 0;
      this.walkNaval[i] = this.heights[i] < MAP.waterLevel ? 1 : 0;
    }
  }

  _flatten(cx, cz, r, targetH) {
    const rCells = Math.ceil(r / this.cell);
    const c = this.worldToGrid(cx, cz);
    for (let gz = c.gz - rCells; gz <= c.gz + rCells; gz++) {
      for (let gx = c.gx - rCells; gx <= c.gx + rCells; gx++) {
        if (!this.inBounds(gx, gz)) continue;
        const w = this.gridToWorld(gx, gz);
        const d = Math.hypot(w.x - cx, w.z - cz);
        if (d > r) continue;
        const t = Math.max(0, 1 - d / r);
        const i = this.idx(gx, gz);
        this.heights[i] = this.heights[i] * (1 - t) + targetH * t;
      }
    }
  }

  nationStart(id) {
    const angle = (id / 12) * Math.PI * 2 - Math.PI / 2;
    const r = this.half * 0.72;
    return { x: Math.cos(angle) * r, z: Math.sin(angle) * r };
  }
  neutralCities() {
    const cities = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.5;
      const r = this.half * 0.42;
      cities.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, name: 'شهر آزاد ' + (i + 1) });
    }
    return cities;
  }

  _buildMeshes() {
    const { size, gw, gh } = this;
    const seg = 220;
    const geo = new THREE.PlaneGeometry(size, size, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cGrass = new THREE.Color(0x4a7c3a), cGrass2 = new THREE.Color(0x5d8f43);
    const cSand = new THREE.Color(0xc2a35e), cRock = new THREE.Color(0x7a7568);
    const cDeep = new THREE.Color(0x3d5a3a), tmp = new THREE.Color();
    const noise = makeNoise(777);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const h = this.heightAt(x, z);
      pos.setY(i, h);
      const n = noise(x * 0.01, z * 0.01, 2) * 0.5 + 0.5;
      if (h < MAP.waterLevel + 0.35) tmp.copy(cSand);
      else if (h > 7.5) tmp.copy(cRock);
      else tmp.copy(cGrass).lerp(cGrass2, n);
      if (h < 2.0 && h >= MAP.waterLevel) tmp.lerp(cDeep, 0.4);
      colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0.0 });
    const terrain = new THREE.Mesh(geo, mat);
    terrain.receiveShadow = true;
    terrain.name = 'terrain';
    this.scene.add(terrain);

    // water
    const wgeo = new THREE.PlaneGeometry(size, size, 1, 1);
    wgeo.rotateX(-Math.PI / 2);
    const wmat = new THREE.MeshStandardMaterial({ color: 0x1a5f8a, transparent: true, opacity: 0.82, roughness: 0.25, metalness: 0.1 });
    this.water = new THREE.Mesh(wgeo, wmat);
    this.water.position.y = MAP.waterLevel;
    this.scene.add(this.water);
  }

  _genDecor() {
    // trees & rocks (instanced)
    const treeGeo = new THREE.ConeGeometry(2.2, 6, 6);
    const treeMat = new THREE.MeshStandardMaterial({ color: 0x2d5a27, roughness: 0.9 });
    const rockGeo = new THREE.DodecahedronGeometry(1.6, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x6e6a60, roughness: 1 });
    const N = 900;
    const trees = new THREE.InstancedMesh(treeGeo, treeMat, N);
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 220);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    let ti = 0, ri = 0, guard = 0;
    const rnd = makeNoise(42);
    while ((ti < N || ri < 220) && guard++ < 20000) {
      const x = (rnd(guard * 0.37, guard * 0.11, 1) * 2 - 1) * this.half * 0.98;
      const z = (rnd(guard * 0.53, guard * 0.29, 1) * 2 - 1) * this.half * 0.98;
      const h = this.heightAt(x, z);
      if (h < MAP.waterLevel + 0.4 || h > 8) continue;
      let nearBase = false;
      for (const n of NATIONS) { const s = this.nationStart(n.id); if (Math.hypot(x - s.x, z - s.z) < 110) { nearBase = true; break; } }
      if (nearBase) continue;
      e.set(0, rnd(guard, guard + 1, 1) * Math.PI * 2, 0); q.setFromEuler(e);
      const s = 0.7 + rnd(guard + 2, guard + 3, 1) * 0.9;
      sc.set(s, s, s); v.set(x, h + 2.4 * s, z);
      m.compose(v, q, sc);
      if (ti < N && rnd(guard + 4, guard + 5, 1) > 0.25) trees.setMatrixAt(ti++, m);
      else if (ri < 220) { v.y = h + 0.5; rocks.setMatrixAt(ri++, m); }
    }
    trees.count = ti; rocks.count = ri;
    trees.castShadow = true; rocks.castShadow = true;
    this.scene.add(trees, rocks);
  }

  // ---------- pathfinding (A*) ----------
  findPath(sx, sz, tx, tz, naval = false) {
    const grid = naval ? this.walkNaval : this.walkGround;
    const s = this.worldToGrid(sx, sz), t = this.worldToGrid(tx, tz);
    if (!this.inBounds(s.gx, s.gz) || !this.inBounds(t.gx, t.gz)) return null;
    const start = this.idx(s.gx, s.gz), goal = this.idx(t.gx, t.gz);
    if (grid[goal] === 0) {
      const alt = this._nearestWalkable(t.gx, t.gz, grid);
      if (alt < 0) return null;
      return this._astar(start, alt, grid);
    }
    return this._astar(start, goal, grid);
  }
  _nearestWalkable(gx, gz, grid) {
    for (let r = 1; r < 24; r++) {
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        const x = gx + dx, z = gz + dz;
        if (this.inBounds(x, z) && grid[this.idx(x, z)] === 1) return this.idx(x, z);
      }
    }
    return -1;
  }
  _astar(start, goal, grid) {
    const { gw, gh } = this;
    const open = new MinHeap();
    const came = new Int32Array(gw * gh).fill(-1);
    const gScore = new Float32Array(gw * gh).fill(Infinity);
    const closed = new Uint8Array(gw * gh);
    const h = i => {
      const gx = i % gw, gz = (i / gw) | 0, tx = goal % gw, tz = (goal / gw) | 0;
      const dx = Math.abs(gx - tx), dz = Math.abs(gz - tz);
      return Math.max(dx, dz) + 0.41 * Math.min(dx, dz);
    };
    gScore[start] = 0; open.push(start, h(start));
    const DIRS = [[1,0,1],[-1,0,1],[0,1,1],[0,-1,1],[1,1,1.41],[1,-1,1.41],[-1,1,1.41],[-1,-1,1.41]];
    let iter = 0;
    while (open.size > 0 && iter++ < 20000) {
      const cur = open.pop();
      if (cur === goal) {
        const path = [];
        let n = cur;
        while (n !== -1) { path.push(n); n = came[n]; }
        path.reverse();
        return path.map(i => this.gridToWorld(i % gw, (i / gw) | 0));
      }
      if (closed[cur]) continue;
      closed[cur] = 1;
      const cx = cur % gw, cz = (cur / gw) | 0;
      for (const [dx, dz, cost] of DIRS) {
        const nx = cx + dx, nz = cz + dz;
        if (!this.inBounds(nx, nz)) continue;
        const ni = this.idx(nx, nz);
        if (grid[ni] === 0 || closed[ni]) continue;
        const ng = gScore[cur] + cost;
        if (ng < gScore[ni]) { gScore[ni] = ng; came[ni] = cur; open.push(ni, ng + h(ni)); }
      }
    }
    return null;
  }

  // ---------- buildings occupancy ----------
  reserveArea(x, z, size, id) {
    const r = Math.ceil(size / 2 / this.cell) + 1;
    const c = this.worldToGrid(x, z);
    for (let gz = c.gz - r; gz <= c.gz + r; gz++) for (let gx = c.gx - r; gx <= c.gx + r; gx++) {
      if (this.inBounds(gx, gz)) this.buildingGrid[this.idx(gx, gz)] = id;
    }
  }
  freeArea(x, z, size) {
    const r = Math.ceil(size / 2 / this.cell) + 1;
    const c = this.worldToGrid(x, z);
    for (let gz = c.gz - r; gz <= c.gz + r; gz++) for (let gx = c.gx - r; gx <= c.gx + r; gx++) {
      if (this.inBounds(gx, gz)) this.buildingGrid[this.idx(gx, gz)] = -1;
    }
  }
  areaFree(x, z, size) {
    const r = Math.ceil(size / 2 / this.cell);
    const c = this.worldToGrid(x, z);
    for (let gz = c.gz - r; gz <= c.gz + r; gz++) for (let gx = c.gx - r; gx <= c.gx + r; gx++) {
      if (!this.inBounds(gx, gz)) return false;
      const i = this.idx(gx, gz);
      if (this.buildingGrid[i] !== -1 || this.walkGround[i] === 0) return false;
    }
    return true;
  }

  // ---------- fog of war ----------
  _initFog() {
    this.fogCell = MAP.fogCell;
    this.fogW = Math.ceil(MAP.size / this.fogCell);
    this.fogH = this.fogW;
    this.fogState = new Uint8Array(this.fogW * this.fogH); // 0 unexplored, 1 explored, 2 visible
    this.fogCanvas = document.createElement('canvas');
    this.fogCanvas.width = this.fogW; this.fogCanvas.height = this.fogH;
    this.fogCtx = this.fogCanvas.getContext('2d');
    this.fogCtx.fillStyle = 'rgba(0,0,0,1)'; this.fogCtx.fillRect(0, 0, this.fogW, this.fogH);
    this.fogTex = new THREE.CanvasTexture(this.fogCanvas);
    const geo = new THREE.PlaneGeometry(MAP.size, MAP.size);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ map: this.fogTex, transparent: true, depthWrite: false });
    this.fogMesh = new THREE.Mesh(geo, mat);
    this.fogMesh.position.y = 14;
    this.fogMesh.renderOrder = 5;
    this.scene.add(this.fogMesh);
    G.fogGrid = this.fogState; G.fogW = this.fogW; G.fogH = this.fogH;
  }
  fogIndex(x, z) {
    const gx = Math.floor((x + this.half) / this.fogCell), gz = Math.floor((z + this.half) / this.fogCell);
    if (gx < 0 || gz < 0 || gx >= this.fogW || gz >= this.fogH) return -1;
    return gz * this.fogW + gx;
  }
  isVisible(x, z) {
    const i = this.fogIndex(x, z);
    return i >= 0 && this.fogState[i] === 2;
  }
  updateFog(playerEntities) {
    // decay visible -> explored
    for (let i = 0; i < this.fogState.length; i++) if (this.fogState[i] === 2) this.fogState[i] = 1;
    for (const e of playerEntities) {
      if (e.dead) continue;
      const r = e.vision || 40;
      const rc = Math.ceil(r / this.fogCell);
      const c = { gx: Math.floor((e.pos.x + this.half) / this.fogCell), gz: Math.floor((e.pos.z + this.half) / this.fogCell) };
      for (let gz = c.gz - rc; gz <= c.gz + rc; gz++) for (let gx = c.gx - rc; gx <= c.gx + rc; gx++) {
        if (gx < 0 || gz < 0 || gx >= this.fogW || gz >= this.fogH) continue;
        const w = { x: gx * this.fogCell - this.half, z: gz * this.fogCell - this.half };
        if (Math.hypot(w.x - e.pos.x, w.z - e.pos.z) <= r) this.fogState[gz * this.fogW + gx] = 2;
      }
    }
    const img = this.fogCtx.createImageData(this.fogW, this.fogH);
    for (let i = 0; i < this.fogState.length; i++) {
      const s = this.fogState[i], o = i * 4;
      if (s === 0) { img.data[o] = 0; img.data[o + 1] = 0; img.data[o + 2] = 0; img.data[o + 3] = 255; }
      else if (s === 1) { img.data[o] = 0; img.data[o + 1] = 0; img.data[o + 2] = 0; img.data[o + 3] = 110; }
      else { img.data[o + 3] = 0; }
    }
    this.fogCtx.putImageData(img, 0, 0);
    this.fogTex.needsUpdate = true;
  }

  update(dt, t) {
    // animate water
    this.water.position.y = MAP.waterLevel + Math.sin(t * 0.8) * 0.15;
    this.water.material.opacity = 0.78 + Math.sin(t * 1.3) * 0.05;
  }
}

class MinHeap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    this.k.push(key); this.v.push(val);
    let i = this.k.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (this.v[p] <= this.v[i]) break; this._swap(i, p); i = p; }
  }
  pop() {
    const top = this.k[0], last = this.k.pop(), lv = this.v.pop();
    if (this.k.length > 0) {
      this.k[0] = last; this.v[0] = lv;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1; let m = i;
        if (l < this.k.length && this.v[l] < this.v[m]) m = l;
        if (r < this.k.length && this.v[r] < this.v[m]) m = r;
        if (m === i) break; this._swap(i, m); i = m;
      }
    }
    return top;
  }
  _swap(a, b) { [this.k[a], this.k[b]] = [this.k[b], this.k[a]]; [this.v[a], this.v[b]] = [this.v[b], this.v[a]]; }
}
