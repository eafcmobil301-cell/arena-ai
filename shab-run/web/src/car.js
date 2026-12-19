// Parametric procedural car models — Iranian cars (sedan / hatch / pickup / SUV)
import * as THREE from 'three';

// ---- geometry helpers -------------------------------------------------
const P = 0.34; // squircle exponent (higher = boxier)

function ringPoints(hwBot, hwTop, y0, y1, K, p = P) {
  const cy = (y0 + y1) / 2, hh = (y1 - y0) / 2;
  const pts = [];
  for (let j = 0; j < K; j++) {
    const a = (j / K) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const sgnX = ca >= 0 ? 1 : -1, sgnY = sa >= 0 ? 1 : -1;
    const hw = hwBot + (hwTop - hwBot) * (sa + 1) / 2;
    pts.push([sgnX * hw * Math.pow(Math.abs(ca), p), cy + sgnY * hh * Math.pow(Math.abs(sa), p)]);
  }
  return pts;
}

function loft(sections, K = 14) {
  // sections: [{z, hwBot, hwTop, y0, y1, p?}]
  const S = sections.length;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i < S; i++) {
    const sec = sections[i];
    const pts = ringPoints(sec.hwBot, sec.hwTop, sec.y0, sec.y1, K, sec.p);
    for (let j = 0; j < K; j++) {
      pos.push(pts[j][0], pts[j][1], sec.z);
      uv.push(j / K, i / (S - 1));
    }
  }
  for (let i = 0; i < S - 1; i++) {
    for (let j = 0; j < K; j++) {
      const j2 = (j + 1) % K;
      const a = i * K + j, b = i * K + j2, c = (i + 1) * K + j, d = (i + 1) * K + j2;
      idx.push(a, c, b, b, c, d);
    }
  }
  // caps (triangle fan to section centers)
  const firstCenter = pos.length / 3;
  const s0 = sections[0];
  pos.push(0, (s0.y0 + s0.y1) / 2, s0.z); uv.push(0.5, 0);
  for (let j = 0; j < K; j++) idx.push(firstCenter, (j + 1) % K, j);
  const lastCenter = pos.length / 3;
  const sL = sections[S - 1];
  pos.push(0, (sL.y0 + sL.y1) / 2, sL.z); uv.push(0.5, 1);
  const base = (S - 1) * K;
  for (let j = 0; j < K; j++) idx.push(lastCenter, base + j, base + ((j + 1) % K));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function bodySections(m) {
  const top = m.rideH + m.bodyH;
  const secs = [];
  const n = 13;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const z = -m.L / 2 + t * m.L;
    let wm = 1;
    const e = 0.13;
    if (t < e) wm = 0.70 + 0.30 * Math.pow(t / e, 0.55);
    else if (t > 1 - e) wm = 0.70 + 0.30 * Math.pow((1 - t) / e, 0.55);
    let y1 = top;
    if (t > 0.74) y1 = top - m.nose * Math.pow((t - 0.74) / 0.26, 1.35);
    if (t < 0.22) y1 = Math.min(y1, top - m.tail * Math.pow((0.22 - t) / 0.22, 1.35));
    const y0 = m.rideH + ((t < 0.05 || t > 0.95) ? 0.11 : 0);
    const hw = (m.W / 2) * wm;
    secs.push({ z, hwBot: hw * 0.90, hwTop: hw, y0, y1 });
  }
  return secs;
}

function cabinSections(m) {
  const c = m.cab;
  const top = m.rideH + m.bodyH;
  const baseHw = (m.W / 2) * c.wB;
  const roofHw = (m.W / 2) * c.wR;
  const zA = c.z0, zD = c.z1;
  const zB = c.z0 + c.rear * 0.88;
  const zC = c.z1 - c.front * 0.88;
  const lerpY = (a, b, t) => a + (b - a) * t;
  const secs = [
    { z: zA, hwBot: baseHw * 0.97, hwTop: baseHw * 0.94, y0: top - 0.08, y1: top + 0.05, p: 0.5 },
    { z: lerpZ(zA, zB, 0.5), hwBot: baseHw * 0.99, hwTop: lerpY(roofHw * 1.04, roofHw, 0.5), y0: top - 0.08, y1: lerpY(top + 0.05, c.roofY, 0.62), p: 0.45 },
    { z: zB, hwBot: baseHw, hwTop: roofHw, y0: top - 0.08, y1: c.roofY, p: 0.42 },
    { z: zC, hwBot: baseHw, hwTop: roofHw, y0: top - 0.08, y1: c.roofY, p: 0.42 },
    { z: lerpZ(zC, zD, 0.55), hwBot: baseHw, hwTop: lerpY(roofHw, baseHw * 0.97, 0.5), y0: top - 0.08, y1: lerpY(c.roofY, top + 0.05, 0.55), p: 0.45 },
    { z: zD, hwBot: baseHw * 0.99, hwTop: baseHw * 0.95, y0: top - 0.08, y1: top + 0.05, p: 0.5 }
  ];
  return secs.filter((s, i, arr) => i === 0 || s.z > arr[i - 1].z + 0.05);
}
function lerpZ(a, b, t) { return a + (b - a) * t; }

function makeWheel(R, mats) {
  const spin = new THREE.Group();
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.22, 26), mats.tire);
  tire.rotation.z = Math.PI / 2;
  spin.add(tire);
  // sidewall shoulders
  for (const sx of [-0.105, 0.105]) {
    const sw = new THREE.Mesh(new THREE.TorusGeometry(R * 0.86, 0.045, 8, 26), mats.tire);
    sw.rotation.y = Math.PI / 2; sw.position.x = sx;
    spin.add(sw);
  }
  // rim lips
  for (const sx of [-0.09, 0.09]) {
    const lip = new THREE.Mesh(new THREE.TorusGeometry(R * 0.62, 0.04, 8, 24), mats.rim);
    lip.rotation.y = Math.PI / 2; lip.position.x = sx;
    spin.add(lip);
  }
  // spokes
  for (let k = 0; k < 5; k++) {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.15, R * 1.18, 0.085), mats.rim);
    sp.rotation.x = (k / 5) * Math.PI * 2;
    spin.add(sp);
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.2, R * 0.2, 0.17, 14), mats.rim);
  hub.rotation.z = Math.PI / 2; spin.add(hub);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.5, R * 0.5, 0.035, 18), mats.disc);
  disc.rotation.z = Math.PI / 2; spin.add(disc);
  return spin;
}

// ---- main builder -----------------------------------------------------
export function buildCar(cfg, color) {
  const m = cfg.model;
  const L = m.L, W = m.W;
  const top = m.rideH + m.bodyH;
  const zF = L / 2, zR = -L / 2;
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);

  const mats = {
    paint: new THREE.MeshPhysicalMaterial({
      color, metalness: 0.6, roughness: 0.3,
      clearcoat: 1, clearcoatRoughness: 0.14, envMapIntensity: 1.3
    }),
    black: new THREE.MeshStandardMaterial({ color: 0x14151a, roughness: 0.72, metalness: 0.3 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x0b0c10, roughness: 0.9, metalness: 0.1 }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x0e131b, metalness: 0.35, roughness: 0.05,
      transparent: true, opacity: 0.74, envMapIntensity: 1.9
    }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xd9dde3, metalness: 1, roughness: 0.16, envMapIntensity: 1.5 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x0d0d0f, roughness: 0.95 }),
    rim: new THREE.MeshStandardMaterial({ color: 0xcfd4da, metalness: 0.95, roughness: 0.22, envMapIntensity: 1.6 }),
    disc: new THREE.MeshStandardMaterial({ color: 0x4a4d52, metalness: 0.8, roughness: 0.5 }),
    head: new THREE.MeshBasicMaterial({ color: 0xfff3d6, toneMapped: false }),
    drl: new THREE.MeshBasicMaterial({ color: 0xcfe9ff, toneMapped: false }),
    tail: new THREE.MeshBasicMaterial({ color: 0x7a1218, toneMapped: false }),
    beam: new THREE.MeshBasicMaterial({
      color: 0xffe8bc, transparent: true, opacity: 0.05,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false
    })
  };

  // body + cabin
  chassis.add(new THREE.Mesh(loft(bodySections(m)), mats.paint));
  const cab = new THREE.Mesh(loft(cabinSections(m), 14), mats.paint);
  chassis.add(cab);
  // glass: slightly narrower copy of cabin upper (simple: scaled box windows)
  const c = m.cab;
  const glassH = c.roofY - top;
  const wind = new THREE.Mesh(new THREE.BoxGeometry((W / 2) * c.wB * 1.7, glassH * 0.9, 0.04), mats.glass);
  wind.position.set(0, top + glassH * 0.48, c.z1 - c.front * 0.35);
  wind.rotation.x = -Math.atan2((c.front * 0.7), glassH) * 0.9;
  chassis.add(wind);
  const rearG = new THREE.Mesh(new THREE.BoxGeometry((W / 2) * c.wB * 1.6, glassH * 0.8, 0.04), mats.glass);
  rearG.position.set(0, top + glassH * 0.45, c.z0 + c.rear * 0.3);
  rearG.rotation.x = Math.atan2((c.rear * 0.7), glassH) * 0.85;
  chassis.add(rearG);
  for (const sx of [-1, 1]) {
    const sideG = new THREE.Mesh(new THREE.BoxGeometry(0.04, glassH * 0.72, (c.z1 - c.z0) * 0.62), mats.glass);
    sideG.position.set(sx * (W / 2) * (c.wB + c.wR) / 2 * 0.97, top + glassH * 0.45, (c.z0 + c.z1) / 2);
    chassis.add(sideG);
  }

  // pickup bed
  if (m.bed) {
    const bedZ0 = zR + 0.12, bedZ1 = bedZ0 + m.bed;
    const wallH = 0.36, t = 0.05;
    const floor = new THREE.Mesh(new THREE.BoxGeometry(W * 0.86, 0.04, m.bed), mats.dark);
    floor.position.set(0, top + 0.02, (bedZ0 + bedZ1) / 2); chassis.add(floor);
    for (const sx of [-1, 1]) {
      const sw2 = new THREE.Mesh(new THREE.BoxGeometry(t, wallH, m.bed), mats.paint);
      sw2.position.set(sx * (W / 2) * 0.94, top + wallH / 2, (bedZ0 + bedZ1) / 2); chassis.add(sw2);
    }
    const fw2 = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, wallH, t), mats.paint);
    fw2.position.set(0, top + wallH / 2, bedZ1); chassis.add(fw2);
    const tg = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, wallH, t), mats.paint);
    tg.position.set(0, top + wallH / 2, bedZ0); chassis.add(tg);
  }

  // SUV roof rails
  if (m.suv) {
    for (const sx of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.06, (c.z1 - c.z0) * 0.7), mats.dark);
      rail.position.set(sx * (W / 2) * c.wR * 0.8, c.roofY + 0.04, (c.z0 + c.z1) / 2);
      chassis.add(rail);
    }
  }

  // front details
  const grille = new THREE.Mesh(new THREE.BoxGeometry(W * 0.52, 0.15, 0.06), mats.black);
  grille.position.set(0, m.rideH + m.bodyH * 0.45, zF - 0.03); chassis.add(grille);
  const chromeBar = new THREE.Mesh(new THREE.BoxGeometry(W * 0.56, 0.045, 0.05), mats.chrome);
  chromeBar.position.set(0, m.rideH + m.bodyH * 0.45 + 0.12, zF - 0.025); chassis.add(chromeBar);
  const bumperF = new THREE.Mesh(new THREE.BoxGeometry(W * 0.88, 0.17, 0.09), mats.black);
  bumperF.position.set(0, m.rideH + 0.06, zF - 0.02); chassis.add(bumperF);

  // headlights
  const headL = [], tailMats = [];
  for (const sx of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.07), mats.head);
    hl.position.set(sx * W * 0.35, top - 0.16 - m.nose * 0.4, zF - 0.10);
    chassis.add(hl); headL.push(hl);
    const drl = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.035, 0.05), mats.drl);
    drl.position.set(sx * W * 0.35, top - 0.26 - m.nose * 0.4, zF - 0.09);
    chassis.add(drl);
    const beam = new THREE.Mesh(new THREE.ConeGeometry(0.55, 14, 14, 1, true), mats.beam);
    beam.rotation.x = -Math.PI / 2;
    beam.position.set(sx * W * 0.33, top - 0.18 - m.nose * 0.4, zF + 7);
    beam.rotation.z = 0;
    const beamG = new THREE.Group();
    beamG.position.set(0, 0, 0);
    chassis.add(beam);
    beam.position.z = zF + 7 - zF; // relative fix below
  }
  // reposition beams properly (local to chassis)
  chassis.children.forEach(ch => {
    if (ch.geometry && ch.geometry.type === 'ConeGeometry') {
      // already placed at x from loop; z set relative below
    }
  });

  // taillights
  const tailMat = mats.tail;
  for (const sx of [-1, 1]) {
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.13, 0.06), tailMat);
    tl.position.set(sx * W * 0.33, top - 0.14 - m.tail * 0.4, zR + 0.10);
    chassis.add(tl);
  }
  // high mount brake light
  const hm = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.05), tailMat);
  hm.position.set(0, c.roofY - 0.06, c.z0 + 0.06);
  chassis.add(hm);

  // mirrors
  for (const sx of [-1, 1]) {
    const mir = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.09, 0.11), mats.paint);
    mir.position.set(sx * (W / 2 + 0.10), top + (c.roofY - top) * 0.55, c.z1 - c.front * 0.75);
    chassis.add(mir);
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.04, 0.05), mats.black);
    stalk.position.set(sx * (W / 2 + 0.03), top + (c.roofY - top) * 0.5, c.z1 - c.front * 0.75);
    chassis.add(stalk);
  }

  // plates
  const plateGeo = new THREE.PlaneGeometry(0.46, 0.14);
  const plateMat = new THREE.MeshBasicMaterial({ map: null, toneMapped: false });
  // (real plate texture attached by caller if available — fallback white)
  const plateB = new THREE.Mesh(plateGeo, new THREE.MeshBasicMaterial({ color: 0xf0f0ec, toneMapped: false }));
  plateB.position.set(0, m.rideH + 0.14, zR + 0.055);
  plateB.rotation.y = Math.PI;
  chassis.add(plateB);
  const plateF = plateB.clone();
  plateF.position.set(0, m.rideH + 0.10, zF - 0.055);
  plateF.rotation.y = 0;
  chassis.add(plateF);

  // exhaust
  const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.2, 10), mats.chrome);
  ex.rotation.x = Math.PI / 2;
  ex.position.set(W * 0.24, m.rideH - 0.02, zR - 0.04);
  chassis.add(ex);

  // wheels
  const wheels = [];
  const trackX = W / 2 - 0.04;
  const fz = L * 0.30, rz = -L * 0.30;
  const R = m.wheelR;
  for (const [z, front] of [[fz, true], [rz, false]]) {
    for (const sx of [-1, 1]) {
      const steerG = new THREE.Group();
      steerG.position.set(sx * trackX, R, z);
      const spinG = makeWheel(R, mats);
      steerG.add(spinG);
      // dark wheel well behind tire
      const well = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.05, R + 0.05, 0.16, 14), mats.dark);
      well.rotation.z = Math.PI / 2;
      well.position.set(sx * -0.10, 0, 0);
      steerG.add(well);
      root.add(steerG);
      wheels.push({ steerG, spinG, front, sign: sx });
    }
  }

  root.userData = {
    chassis, wheels, paint: mats.paint, tailMat, headMat: mats.head,
    type: cfg.type, L, W, wheelR: R, beams: chassis.children.filter(o => o.geometry && o.geometry.type === 'ConeGeometry')
  };
  return root;
}
