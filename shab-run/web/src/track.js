// Procedural night circuit: road, walls, buildings, neon, landmark
import * as THREE from 'three';
import { TRACK_POINTS, TRACK } from './config.js';

const UP = new THREE.Vector3(0, 1, 0);

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function ribbonGeometry(samples, off0, off1, y, tiles) {
  const N = samples.length;
  const pos = new Float32Array((N + 1) * 2 * 3);
  const uv = new Float32Array((N + 1) * 2 * 2);
  const idx = [];
  let dist = 0;
  for (let i = 0; i <= N; i++) {
    const s = samples[i % N];
    if (i > 0) dist += s.segLen;
    const v = (dist / samples.totalLen) * tiles;
    for (let k = 0; k < 2; k++) {
      const off = k === 0 ? off0 : off1;
      const j = (i * 2 + k) * 3;
      pos[j] = s.pos.x + s.side.x * off;
      pos[j + 1] = y;
      pos[j + 2] = s.pos.z + s.side.z * off;
      const u = (i * 2 + k) * 2;
      uv[u] = k; uv[u + 1] = v;
    }
    if (i < N) {
      const a = i * 2, b = i * 2 + 1, c = i * 2 + 2, d = i * 2 + 3;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function wallGeometry(samples, off, sign, tiles) {
  // vertical ribbon: bottom y=0 → top y=1.05, facing inward
  const N = samples.length;
  const H = 1.05;
  const pos = new Float32Array((N + 1) * 2 * 3);
  const uv = new Float32Array((N + 1) * 2 * 2);
  const idx = [];
  let dist = 0;
  for (let i = 0; i <= N; i++) {
    const s = samples[i % N];
    if (i > 0) dist += s.segLen;
    const v = (dist / samples.totalLen) * tiles;
    const cx = s.pos.x + s.side.x * off * sign;
    const cz = s.pos.z + s.side.z * off * sign;
    // bottom
    pos[(i * 2) * 3] = cx; pos[(i * 2) * 3 + 1] = 0; pos[(i * 2) * 3 + 2] = cz;
    uv[(i * 2) * 2] = v; uv[(i * 2) * 2 + 1] = 0;
    // top
    pos[(i * 2 + 1) * 3] = cx; pos[(i * 2 + 1) * 3 + 1] = H; pos[(i * 2 + 1) * 3 + 2] = cz;
    uv[(i * 2 + 1) * 2] = v; uv[(i * 2 + 1) * 2 + 1] = 1;
    if (i < N) {
      const a = i * 2, b = i * 2 + 1, c = i * 2 + 2, d = i * 2 + 3;
      if (sign > 0) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function buildTrack(T) {
  const rnd = mulberry32(1234);
  const group = new THREE.Group();

  const pts = TRACK_POINTS.map(p => new THREE.Vector3(p.x, 0, p.z));
  const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.5);
  const N = TRACK.samples;
  const samples = [];
  for (let i = 0; i < N; i++) {
    const t = i / N;
    const pos = curve.getPointAt(t);
    const tan = curve.getTangentAt(t); tan.y = 0; tan.normalize();
    const side = new THREE.Vector3(-tan.z, 0, tan.x);
    samples.push({
      pos, tan, side,
      heading: Math.atan2(tan.x, tan.z),
      segLen: 1, dist: 0, curv: 0
    });
  }
  let totalLen = 0;
  for (let i = 0; i < N; i++) {
    const d = samples[i].pos.distanceTo(samples[(i + 1) % N].pos);
    samples[i].segLen = d; samples[i].dist = totalLen; totalLen += d;
  }
  samples.totalLen = totalLen;
  for (let i = 0; i < N; i++) {
    const t0 = samples[(i - 1 + N) % N].tan, t1 = samples[i].tan;
    const ang = Math.acos(THREE.MathUtils.clamp(t0.dot(t1), -1, 1));
    samples[i].curv = ang / Math.max(0.4, samples[i].segLen);
  }

  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (const s of samples) {
    minX = Math.min(minX, s.pos.x); maxX = Math.max(maxX, s.pos.x);
    minZ = Math.min(minZ, s.pos.z); maxZ = Math.max(maxZ, s.pos.z);
  }
  const center = new THREE.Vector3((minX + maxX) / 2, 0, (minZ + maxZ) / 2);

  const hw = TRACK.halfWidth;
  const roadTiles = Math.max(8, Math.round(totalLen / TRACK.roadRepeat));
  const wallTiles = Math.max(10, Math.round(totalLen / 6));

  // ground
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(650, 48),
    new THREE.MeshStandardMaterial({ color: 0x060a14, roughness: 1 })
  );
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02;
  group.add(ground);

  // road
  const road = new THREE.Mesh(
    ribbonGeometry(samples, -hw, hw, 0.03, roadTiles),
    new THREE.MeshPhysicalMaterial({
      map: T.asphalt(), color: 0xb9bec8, roughness: 0.62, metalness: 0.0,
      clearcoat: 0.55, clearcoatRoughness: 0.32, envMapIntensity: 0.85
    })
  );
  group.add(road);

  // sidewalks
  const swMat = new THREE.MeshStandardMaterial({ map: T.sidewalk(), color: 0x9aa0aa, roughness: 0.9 });
  group.add(new THREE.Mesh(ribbonGeometry(samples, hw, hw + 1.0, 0.10, roadTiles), swMat));
  group.add(new THREE.Mesh(ribbonGeometry(samples, -hw - 1.0, -hw, 0.10, roadTiles), swMat));

  // barriers
  const barMat = new THREE.MeshStandardMaterial({ map: T.barrier(), color: 0xcfd3da, roughness: 0.55, metalness: 0.25, side: THREE.DoubleSide });
  group.add(new THREE.Mesh(wallGeometry(samples, hw + 1.0, +1, wallTiles), barMat));
  group.add(new THREE.Mesh(wallGeometry(samples, hw + 1.0, -1, wallTiles), barMat));

  // start line + gantry
  const s0 = samples[0];
  const startG = new THREE.Group();
  startG.position.copy(s0.pos); startG.rotation.y = s0.heading;
  const line = new THREE.Mesh(
    new THREE.PlaneGeometry(hw * 2, 1.8),
    new THREE.MeshBasicMaterial({ map: T.checker(), toneMapped: false })
  );
  line.rotation.x = -Math.PI / 2; line.position.y = 0.05;
  startG.add(line);
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x2a2e38, roughness: 0.5, metalness: 0.6 });
  for (const sx of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.55, 6.4, 0.55), pillarMat);
    p.position.set(sx * (hw + 0.7), 3.2, 0);
    startG.add(p);
  }
  const bannerBack = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 2.4, 2.5, 0.3), new THREE.MeshStandardMaterial({ color: 0x0c1226, roughness: 0.7 }));
  bannerBack.position.y = 5.6; startG.add(bannerBack);
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2 + 1.6, 2.1),
    new THREE.MeshBasicMaterial({ map: T.neon('شب‌ران', '#f0c96a'), transparent: true, toneMapped: false }));
  banner.position.set(0, 5.6, 0.18); startG.add(banner);
  const banner2 = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2 + 1.6, 1.1),
    new THREE.MeshBasicMaterial({ map: T.neon('SHAB-RUN · SIMORGH STUDIO', '#1fe0d4', true), transparent: true, toneMapped: false }));
  banner2.position.set(0, 4.15, 0.18); startG.add(banner2);
  group.add(startG);

  // buildings + neon signs + streetlights
  const facades = [];
  for (let i = 0; i < 6; i++) facades.push(T.facade(i + 1));
  const neonWords = [
    ['پیتزا', '#ff5ab5'], ['کافه', '#1fe0d4'], ['بازار', '#f0c96a'], ['هتل', '#7aa2ff'],
    ['رستوران', '#ff8a3c'], ['سینما', '#ff5a6a'], ['پمپ بنزین', '#ffd94a'], ['آرایشگاه', '#ff5ab5'],
    ['بیمه', '#1fe0d4'], ['کفش', '#f0c96a'], ['قهوه', '#c98a5a'], ['شب‌ران', '#ff5ab5']
  ];
  const signs = [];
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x1c2028, roughness: 0.5, metalness: 0.7 });
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffe2a8, toneMapped: false });
  const glowTexW = T.glowRGBA(255, 190, 110);

  for (let i = 0; i < N; i += 14) {
    const s = samples[i];
    // buildings only on the OUTER side — keeps the infield open for camera & landmark
    const outSign = ((s.pos.x - center.x) * s.side.x + (s.pos.z - center.z) * s.side.z) >= 0 ? 1 : -1;
    for (const sign of [outSign]) {
      if (rnd() < 0.28) continue;
      const off = 11 + rnd() * 9;
      const lat = off * sign;
      const h = 8 + rnd() * 46;
      const wLat = 8 + rnd() * 10;    // extent along road (local z)
      const dLat = 8 + rnd() * 9;     // extent lateral (local x)
      const fi = Math.floor(rnd() * facades.length);
      const f = facades[fi];
      const map = f.map.clone(), em = f.emissive.clone();
      map.needsUpdate = em.needsUpdate = true;
      map.repeat.set(Math.max(1, Math.round(wLat / 7)), Math.max(1, Math.round(h / 12)));
      em.repeat.copy(map.repeat);
      const mat = new THREE.MeshStandardMaterial({
        map, emissiveMap: em, emissive: 0xffffff, emissiveIntensity: 1.15,
        color: 0xffffff, roughness: 0.85, metalness: 0.1
      });
      const b = new THREE.Mesh(new THREE.BoxGeometry(dLat, h, wLat), mat);
      b.position.set(s.pos.x + s.side.x * lat, h / 2, s.pos.z + s.side.z * lat);
      b.rotation.y = s.heading;
      group.add(b);

      // neon sign facing the road
      if (rnd() < 0.5) {
        const [word, col] = neonWords[Math.floor(rnd() * neonWords.length)];
        const sw = 5 + rnd() * 4;
        const nMat = new THREE.MeshBasicMaterial({ map: T.neon(word, col), transparent: true, toneMapped: false, depthWrite: false });
        const signM = new THREE.Mesh(new THREE.PlaneGeometry(sw, sw / 4), nMat);
        const inward = s.side.clone().multiplyScalar(-sign);
        signM.position.set(
          s.pos.x + s.side.x * (lat - sign * (dLat / 2 + 0.3)),
          4.5 + rnd() * (h - 8),
          s.pos.z + s.side.z * (lat - sign * (dLat / 2 + 0.3))
        );
        signM.rotation.y = Math.atan2(inward.x, inward.z);
        signM.userData.phase = rnd() * 10;
        signs.push(signM);
        group.add(signM);
      }
    }
  }

  // street lights + light pools
  for (let i = 0; i < N; i += 22) {
    const s = samples[i];
    const sign = (i / 22) % 2 < 1 ? 1 : -1;
    const base = new THREE.Vector3(s.pos.x + s.side.x * 8.7 * sign, 0, s.pos.z + s.side.z * 8.7 * sign);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 7, 8), poleMat);
    pole.position.copy(base); pole.position.y = 3.5;
    group.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.12, 0.12), poleMat);
    arm.position.copy(base); arm.position.y = 6.9;
    arm.position.x += s.side.x * -1.0 * sign; arm.position.z += s.side.z * -1.0 * sign;
    arm.rotation.y = s.heading;
    group.add(arm);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.16, 0.3), lampMat);
    head.position.copy(arm.position); head.position.y = 6.8;
    group.add(head);
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(7, 7),
      new THREE.MeshBasicMaterial({ map: glowTexW, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(base.x - s.side.x * 2.4 * sign, 0.06, base.z - s.side.z * 2.4 * sign);
    group.add(pool);
  }

  // landmark: Simorgh tower at the center of the loop
  const tower = new THREE.Group();
  tower.position.set(center.x, 0, center.z);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 4.2, 30, 20),
    new THREE.MeshStandardMaterial({ color: 0x12161f, roughness: 0.6, metalness: 0.5 }));
  shaft.position.y = 15; tower.add(shaft);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(5.2, 0.28, 10, 48),
    new THREE.MeshBasicMaterial({ color: 0xf0c96a, toneMapped: false }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 24; tower.add(ring);
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(6.4, 0.16, 10, 48),
    new THREE.MeshBasicMaterial({ color: 0x1fe0d4, toneMapped: false }));
  ring2.rotation.x = Math.PI / 2; ring2.position.y = 31; tower.add(ring2);
  if (T.logo) {
    const logo = new THREE.Mesh(new THREE.PlaneGeometry(16, 16),
      new THREE.MeshBasicMaterial({ map: T.logo, transparent: false, toneMapped: false, side: THREE.DoubleSide }));
    logo.position.y = 38; tower.add(logo);
    const toStart = new THREE.Vector3(s0.pos.x - center.x, 0, s0.pos.z - center.z).normalize();
    logo.rotation.y = Math.atan2(toStart.x, toStart.z);
    ring.rotation.z = 0; ring.userData.spin = true; ring2.userData.spin = true;
  }
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(1.1, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xffe9b0, toneMapped: false }));
  beacon.position.y = 47; tower.add(beacon);
  group.add(tower);

  // mountains backdrop
  const mMat = new THREE.MeshStandardMaterial({ color: 0x0d1530, roughness: 1, flatShading: true });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + rnd() * 0.3;
    const r = 320 + rnd() * 90;
    const m = new THREE.Mesh(new THREE.ConeGeometry(70 + rnd() * 90, 55 + rnd() * 80, 6), mMat);
    m.position.set(center.x + Math.cos(a) * r, 10, center.z + Math.sin(a) * r);
    m.rotation.y = rnd() * Math.PI;
    group.add(m);
  }

  // nearest-sample lookup with local window
  function nearestIndex(pos, hint = -1) {
    let best = 0, bestD = Infinity;
    if (hint >= 0) {
      const w = 70;
      for (let k = -w; k <= w; k++) {
        const i = (hint + k + N) % N;
        const d = samples[i].pos.distanceToSquared(pos);
        if (d < bestD) { bestD = d; best = i; }
      }
      if (bestD < 900) return best;
    }
    bestD = Infinity;
    for (let i = 0; i < N; i++) {
      const d = samples[i].pos.distanceToSquared(pos);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  // lateral offset relative to centerline (signed)
  function lateral(pos, idx) {
    const s = samples[idx];
    return (pos.x - s.pos.x) * s.side.x + (pos.z - s.pos.z) * s.side.z;
  }

  function update(dt, time) {
    for (const sgn of signs) {
      const p = sgn.userData.phase;
      const flick = Math.sin(time * 9 + p) > -0.92 ? 1 : 0.25;
      sgn.material.opacity = flick * (0.9 + 0.1 * Math.sin(time * 2 + p));
    }
    if (ring && ring.userData.spin) { ring.rotation.z += dt * 0.4; ring2.rotation.z -= dt * 0.3; }
    beacon.material.color.setHSL(0.11, 0.9, 0.6 + 0.3 * Math.sin(time * 3));
  }

  return {
    group, samples, length: totalLen, hw,
    wallDist: TRACK.wallDist,
    startPose: { pos: s0.pos.clone(), heading: s0.heading },
    bounds: { minX, maxX, minZ, maxZ, center },
    nearestIndex, lateral, update
  };
}
