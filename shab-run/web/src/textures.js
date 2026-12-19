// Procedural canvas textures — night city look (no external assets)
import * as THREE from 'three';

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function cv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function tex(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

export function createTextures() {
  return {
    asphalt() {
      const c = cv(256, 512), g = c.getContext('2d'), rnd = mulberry32(7);
      g.fillStyle = '#15161a'; g.fillRect(0, 0, 256, 512);
      for (let i = 0; i < 5200; i++) {
        const v = 14 + rnd() * 26;
        g.fillStyle = `rgba(${v},${v},${v + 3},${0.25 + rnd() * 0.4})`;
        g.fillRect(rnd() * 256, rnd() * 512, 1 + rnd() * 2, 1 + rnd() * 2);
      }
      // subtle wet streaks
      for (let i = 0; i < 26; i++) {
        g.fillStyle = `rgba(40,52,70,${0.05 + rnd() * 0.08})`;
        g.fillRect(rnd() * 256, rnd() * 512, 2 + rnd() * 5, 30 + rnd() * 120);
      }
      // edge lines
      g.fillStyle = 'rgba(225,228,235,0.85)';
      g.fillRect(7, 0, 6, 512); g.fillRect(243, 0, 6, 512);
      // dashed center (4 dashes per tile)
      g.fillStyle = 'rgba(235,238,245,0.9)';
      for (let i = 0; i < 4; i++) g.fillRect(124, i * 128 + 14, 8, 62);
      // faint lane guides
      g.fillStyle = 'rgba(180,190,210,0.16)';
      g.fillRect(63, 0, 3, 512); g.fillRect(190, 0, 3, 512);
      const t = tex(c); t.wrapS = THREE.ClampToEdgeWrapping; return t;
    },
    sidewalk() {
      const c = cv(128, 128), g = c.getContext('2d'), rnd = mulberry32(21);
      g.fillStyle = '#262a31'; g.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 900; i++) {
        const v = 30 + rnd() * 26;
        g.fillStyle = `rgba(${v},${v},${v + 4},.5)`;
        g.fillRect(rnd() * 128, rnd() * 128, 2, 2);
      }
      g.strokeStyle = 'rgba(12,14,18,.8)'; g.lineWidth = 3;
      g.strokeRect(0, 0, 128, 128);
      return tex(c);
    },
    barrier() {
      const c = cv(128, 64), g = c.getContext('2d');
      g.fillStyle = '#33363d'; g.fillRect(0, 0, 128, 64);
      g.fillStyle = '#1b1d22'; g.fillRect(0, 44, 128, 20);
      g.fillStyle = '#e8b93a'; g.fillRect(0, 4, 128, 6);          // reflector rail
      for (let i = 0; i < 4; i++) {                               // reflector blocks
        g.fillStyle = i % 2 ? '#d8d8d8' : '#c23b3b';
        g.fillRect(6 + i * 32, 18, 18, 14);
      }
      return tex(c);
    },
    facade(seed) {
      const rnd = mulberry32(seed * 1013 + 7);
      const W = 128, H = 256;
      const cm = cv(W, H), gm = cm.getContext('2d');
      const ce = cv(W, H), ge = ce.getContext('2d');
      const base = 16 + Math.floor(rnd() * 14);
      gm.fillStyle = `rgb(${base},${base + 2},${base + 8})`; gm.fillRect(0, 0, W, H);
      ge.fillStyle = '#000'; ge.fillRect(0, 0, W, H);
      const cols = 4 + Math.floor(rnd() * 3), rows = 8 + Math.floor(rnd() * 5);
      const cw = W / cols, ch = H / rows;
      const warm = ['255,214,140', '255,236,190', '255,196,120'];
      const cool = ['170,225,255', '200,240,255', '140,255,235'];
      for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) {
        const px = x * cw + cw * 0.22, py = y * ch + ch * 0.24, w = cw * 0.56, h = ch * 0.5;
        const lit = rnd() < 0.55;
        const arr = rnd() < 0.7 ? warm : cool;
        const cc = arr[Math.floor(rnd() * 3)];
        gm.fillStyle = lit ? `rgba(${cc},.9)` : 'rgba(8,10,16,.95)';
        gm.fillRect(px, py, w, h);
        if (lit) {
          ge.fillStyle = `rgba(${cc},${0.65 + rnd() * 0.35})`;
          ge.fillRect(px, py, w, h);
        }
        gm.strokeStyle = 'rgba(0,0,0,.6)'; gm.lineWidth = 2; gm.strokeRect(px, py, w, h);
      }
      // floor bands
      gm.fillStyle = 'rgba(0,0,0,.35)';
      for (let y = 0; y < rows; y++) gm.fillRect(0, y * ch + ch - 3, W, 3);
      const map = tex(cm), emissive = tex(ce);
      return { map, emissive };
    },
    neon(text, color, latin = false) {
      const c = cv(512, 128), g = c.getContext('2d');
      g.clearRect(0, 0, 512, 128);
      g.font = latin ? 'bold 58px Arial' : 'bold 74px Tahoma';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.shadowColor = color; g.shadowBlur = 34;
      g.fillStyle = color; g.fillText(text, 256, 66);
      g.shadowBlur = 14; g.fillStyle = '#ffffff'; g.fillText(text, 256, 64);
      const t = tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
    },
    glow(color = '#ffffff') {
      const c = cv(128, 128), g = c.getContext('2d');
      const gr = g.createRadialGradient(64, 64, 2, 64, 64, 62);
      gr.addColorStop(0, color); gr.addColorStop(0.35, color.replace(')', ',.45)').replace('rgb', 'rgba'));
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      const t = tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
    },
    glowRGBA(r, g2, b) {
      const c = cv(128, 128), g = c.getContext('2d');
      const gr = g.createRadialGradient(64, 64, 2, 64, 64, 62);
      gr.addColorStop(0, `rgba(${r},${g2},${b},1)`);
      gr.addColorStop(0.4, `rgba(${r},${g2},${b},.4)`);
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      const t = tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
    },
    checker() {
      const c = cv(256, 64), g = c.getContext('2d');
      for (let x = 0; x < 8; x++) for (let y = 0; y < 2; y++) {
        g.fillStyle = (x + y) % 2 ? '#101116' : '#e8e8ea';
        g.fillRect(x * 32, y * 32, 32, 32);
      }
      const t = tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
    },
    plate() {
      const c = cv(192, 64), g = c.getContext('2d');
      g.fillStyle = '#f2f2ef'; g.fillRect(0, 0, 192, 64);
      g.strokeStyle = '#16161a'; g.lineWidth = 5; g.strokeRect(3, 3, 186, 58);
      g.fillStyle = '#16161a'; g.font = 'bold 30px Tahoma'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('ایران ۲۲', 140, 34);
      g.font = 'bold 34px Tahoma';
      g.fillText('۱۲۳۴۵', 58, 34);
      const t = tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
    },
    sky() {
      const c = cv(1024, 512), g = c.getContext('2d'), rnd = mulberry32(99);
      const gr = g.createLinearGradient(0, 0, 0, 512);
      gr.addColorStop(0, '#04060d');
      gr.addColorStop(0.35, '#081020');
      gr.addColorStop(0.5, '#0c1734');
      gr.addColorStop(0.545, '#1b2a54');
      gr.addColorStop(0.575, '#3a3158');
      gr.addColorStop(0.6, '#141a30');
      gr.addColorStop(1, '#05070e');
      g.fillStyle = gr; g.fillRect(0, 0, 1024, 512);
      // stars
      for (let i = 0; i < 420; i++) {
        const y = rnd() * 260, a = 0.25 + rnd() * 0.75, s = rnd() < 0.9 ? 1 : 2;
        g.fillStyle = `rgba(${210 + rnd() * 45},${225 + rnd() * 30},255,${a})`;
        g.fillRect(rnd() * 1024, y, s, s);
      }
      // moon
      const mg = g.createRadialGradient(790, 96, 6, 790, 96, 60);
      mg.addColorStop(0, 'rgba(235,242,255,.95)'); mg.addColorStop(0.18, 'rgba(210,225,255,.5)'); mg.addColorStop(1, 'rgba(180,200,255,0)');
      g.fillStyle = mg; g.fillRect(700, 6, 190, 190);
      g.fillStyle = '#eef3ff'; g.beginPath(); g.arc(790, 96, 15, 0, 7); g.fill();
      // horizon city glow
      const hg = g.createLinearGradient(0, 268, 0, 320);
      hg.addColorStop(0, 'rgba(255,150,80,0)'); hg.addColorStop(0.5, 'rgba(255,160,90,.34)'); hg.addColorStop(1, 'rgba(255,150,80,0)');
      g.fillStyle = hg; g.fillRect(0, 262, 1024, 64);
      // neon accents on horizon
      const cols = ['rgba(31,224,212,', 'rgba(255,80,180,', 'rgba(240,201,106,'];
      for (let i = 0; i < 14; i++) {
        const x = rnd() * 1024, w = 30 + rnd() * 90, col = cols[Math.floor(rnd() * 3)];
        const ng = g.createLinearGradient(0, 276, 0, 312);
        ng.addColorStop(0, col + '0)'); ng.addColorStop(0.5, col + '.3)'); ng.addColorStop(1, col + '0)');
        g.fillStyle = ng; g.fillRect(x, 274, w, 40);
      }
      const t = tex(c); t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; return t;
    },
    env() {
      const c = cv(512, 256), g = c.getContext('2d'), rnd = mulberry32(5);
      g.fillStyle = '#0a1226'; g.fillRect(0, 0, 512, 256);
      const top = g.createLinearGradient(0, 0, 0, 256);
      top.addColorStop(0, '#05070f'); top.addColorStop(0.5, '#0d1836'); top.addColorStop(0.62, '#2a2448'); top.addColorStop(1, '#05070e');
      g.fillStyle = top; g.fillRect(0, 0, 512, 256);
      const cols = [[255, 190, 100], [31, 224, 212], [255, 90, 180], [240, 201, 106], [120, 170, 255]];
      for (let i = 0; i < 16; i++) {
        const [r, gg, b] = cols[Math.floor(rnd() * cols.length)];
        const x = rnd() * 512, y = 110 + rnd() * 60, rad = 24 + rnd() * 54;
        const gr2 = g.createRadialGradient(x, y, 2, x, y, rad);
        gr2.addColorStop(0, `rgba(${r},${gg},${b},.85)`); gr2.addColorStop(1, `rgba(${r},${gg},${b},0)`);
        g.fillStyle = gr2; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      }
      const t = tex(c); t.mapping = THREE.EquirectangularReflectionMapping; return t;
    }
  };
}
