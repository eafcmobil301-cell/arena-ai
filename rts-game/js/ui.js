// ===== UI: HUD, minimap, menus (Persian RTL) =====
import { BUILDINGS, UNITS, UPGRADES, NATIONS, HOTKEYS, BALANCE, MAP } from './config.js';
import { G } from './state.js';

const $ = id => document.getElementById(id);
const BUILD_ICONS = { barracks: '🏠', factory: '🏭', airbase: '✈️', shipyard: '🚢', silo: '🚀', sam: '🛡️', tower: '🗼', skyscraper: '🏙️', powerplant: '⚡', radar: '📡', depot: '🔧', bunker: '🎯' };
const UNIT_ICONS = { soldier: '🪖', tank: '🛡️', artillery: '💣', aa: '🎯', fighter: '✈️', drone: '🛸', heli: '🚁', tanker: '⛽', carrier: '🚢' };

export class UI {
  constructor() {
    this.logEl = $('log');
    this.alertEl = $('alert');
    this.mm = $('minimap');
    this.mmCtx = this.mm.getContext('2d');
    this.mmTerrain = null;
    this.warnings = [];
    this.hudTimer = 0;
    this.panelTimer = 0;
  }

  init() {
    this.buildStartScreen();
    $('btn-start').onclick = () => this.startSelected();
    $('btn-help').onclick = () => $('help').classList.toggle('hidden');
    $('btn-close-help').onclick = () => $('help').classList.add('hidden');
    $('btn-pause').onclick = () => { G.paused = !G.paused; $('btn-pause').textContent = G.paused ? '▶️' : '⏸️'; };
    $('btn-speed').onclick = () => {
      G.speed = G.speed >= 3 ? 0.5 : G.speed + 0.5;
      $('btn-speed').textContent = G.speed + 'x';
    };
    $('btn-menu').onclick = () => location.reload();
    $('btn-restart').onclick = () => location.reload();
    $('btn-sound').onclick = () => {
      G.audio.enabled = !G.audio.enabled;
      $('btn-sound').textContent = G.audio.enabled ? '🔊' : '🔇';
    };
    this.buildBar();
    this.mm.addEventListener('mousedown', e => this.minimapClick(e));
  }

  buildStartScreen() {
    this.selNation = 0;
    const grid = $('nation-grid');
    grid.innerHTML = '';
    NATIONS.forEach((n, i) => {
      const d = document.createElement('div');
      d.className = 'nation-card' + (i === this.selNation ? ' sel' : '');
      d.style.borderColor = n.css;
      d.innerHTML = `<div class="nc-flag" style="background:${n.css}"></div>
        <div class="nc-name">${n.nameFa}</div>
        <div class="nc-sub">${n.name}</div>
        <div class="nc-pers">${({ balanced: 'متعادل', aggressive: 'تهاجمی', swarm: 'انبوه', economic: 'اقتصادی', air: 'هوایی', defensive: 'دفاعی', siege: 'محاصره‌گر', naval: 'دریایی', missile: 'موشکی', tech: 'فناوری‌محور', chaos: 'آشوب‌طلب' })[n.personality]}</div>`;
      d.onclick = () => {
        this.selNation = i;
        grid.querySelectorAll('.nation-card').forEach(c => c.classList.remove('sel'));
        d.classList.add('sel');
        G.audio?.init(); G.audio?.click();
      };
      grid.appendChild(d);
    });
    this.selNation = 0;
    document.querySelectorAll('.diff-btn').forEach(b => {
      b.onclick = () => {
        document.querySelectorAll('.diff-btn').forEach(x => x.classList.remove('sel'));
        b.classList.add('sel');
        this.selDiff = b.dataset.diff;
      };
    });
    this.selDiff = 'normal';
  }

  startSelected() {
    G.audio?.init();
    $('start-screen').classList.add('hidden');
    $('hud').classList.remove('hidden');
    G.difficulty = this.selDiff || 'normal';
    G.startGame(this.selNation ?? 0);
  }

  buildBar() {
    const bar = $('buildbar');
    bar.innerHTML = '';
    const title = document.createElement('div');
    title.className = 'build-title';
    title.textContent = 'ساختمان‌ها';
    bar.appendChild(title);
    const row = document.createElement('div');
    row.className = 'build-row';
    bar.appendChild(row);
    for (const [type, def] of Object.entries(BUILDINGS)) {
      if (type === 'hq') continue;
      const b = document.createElement('button');
      b.className = 'build-btn';
      b.dataset.type = type;
      const hk = ''; 
      b.innerHTML = `<span class="bb-icon">${BUILD_ICONS[type] || '🏗️'}</span><span class="bb-name">${def.name}</span><span class="bb-cost">💰${def.cost}</span><span class="bb-hk">${hk}</span>`;
      b.title = def.desc;
      b.onclick = () => { G.buildMode = G.buildMode === type ? null : type; G.audio?.click(); this.refreshBuildBar(); };
      row.appendChild(b);
    }
    const ctx = document.createElement('div');
    ctx.id = 'context-panel';
    bar.appendChild(ctx);
  }

  refreshBuildBar() {
    document.querySelectorAll('.build-btn').forEach(b => {
      b.classList.toggle('active', G.buildMode === b.dataset.type);
      const def = BUILDINGS[b.dataset.type];
      const afford = G.player && G.player.treasury >= def.cost;
      b.classList.toggle('cant', !afford);
    });
  }

  updateHUD(dt) {
    this.hudTimer -= dt;
    if (this.hudTimer > 0) return;
    this.hudTimer = 0.15;
    const p = G.player;
    if (!p) return;
    $('res-treasury').textContent = Math.floor(p.treasury);
    $('res-income').textContent = '+' + this.income().toFixed(1);
    $('res-pop').textContent = p.popUsed() + '/' + Math.floor(p.population);
    $('res-power').textContent = p.powerUsed + '/' + p.powerGen;
    $('res-power').style.color = p.hasPower() ? '#fff' : '#ff5a5a';
    $('res-army').textContent = p.armyValue();
    $('res-cities').textContent = p.cities;
    $('hud-nation').textContent = p.nameFa;
    $('hud-nation').style.color = p.css;
    $('hud-clock').textContent = this.fmtTime(G.time);
    // nations alive
    const alive = G.nations.filter(n => n.alive).length;
    $('hud-alive').textContent = alive + '/12';
    this.refreshBuildBar();
    this.renderContextPanel();
  }

  income() {
    const p = G.player;
    let inc = BALANCE.baseIncome + p.population * BALANCE.popTax + p.cities * BALANCE.cityIncome;
    for (const b of G.entities.buildings) if (b.team === p.id && !b.dead && b.income) inc += b.income;
    return inc * p.ecoMul();
  }

  fmtTime(t) {
    const m = Math.floor(t / 60), s = Math.floor(t % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  }

  renderContextPanel() {
    const ctx = $('context-panel');
    if (!ctx) return;
    const sel = G.selected.filter(e => !e.dead);
    let html = '';
    if (sel.length === 0) {
      html = '<div class="ctx-empty">واحدی انتخاب نشده — برای انتخاب، کلیک یا درگ کنید</div>';
    } else if (sel.length === 1) {
      const e = sel[0];
      const name = e.def?.name || e.name || e.type;
      const hpPct = Math.round(e.hp / e.maxHp * 100);
      html = `<div class="ctx-info"><b>${name}</b> — جان: ${Math.ceil(e.hp)}/${e.maxHp} (${hpPct}٪)`;
      if (e instanceof Object && e.queue) html += ` | صف تولید: ${e.queue.length}`;
      html += '</div>';
      // train buttons
      if (e.def?.trains && e.team === G.playerId) {
        html += '<div class="ctx-row">';
        for (const t of e.def.trains) {
          const ud = UNITS[t];
          html += `<button class="train-btn" data-unit="${t}" title="${ud.desc}">${UNIT_ICONS[t] || '❓'} ${ud.name} <span>💰${ud.cost} 👥${ud.pop}</span></button>`;
        }
        html += '</div>';
      }
      // upgrades at HQ
      if (e.type === 'hq' && e.team === G.playerId) {
        html += '<div class="ctx-row">';
        for (const [k, u] of Object.entries(UPGRADES)) {
          const lvl = G.player.upgrades[k];
          html += `<button class="train-btn upg" data-upg="${k}" ${lvl >= 3 ? 'disabled' : ''}>⬆️ ${u.name} ${lvl > 0 ? '(' + lvl + '/3)' : ''} <span>💰${u.cost}</span></button>`;
        }
        html += '</div>';
      }
      // missile button at silo
      if (e.isSilo && e.team === G.playerId) {
        html += `<div class="ctx-row"><button class="train-btn missile" id="btn-missile">🚀 شلیک موشک بالستیک (💰${BALANCE.missileCost}) — روی نقشه کلیک کنید</button></div>`;
      }
    } else {
      const units = sel.filter(e => e.kind !== 'building');
      html = `<div class="ctx-info">${units.length} واحد انتخاب شده</div>`;
    }
    if (ctx.innerHTML !== html) {
      ctx.innerHTML = html;
      ctx.querySelectorAll('.train-btn[data-unit]').forEach(b => {
        b.onclick = () => this.trainUnit(b.dataset.unit);
      });
      ctx.querySelectorAll('.train-btn[data-upg]').forEach(b => {
        b.onclick = () => this.buyUpgrade(b.dataset.upg);
      });
      const mb = $('btn-missile');
      if (mb) mb.onclick = () => { G.missileMode = true; this.log('🎯 نقطه هدف موشک را روی نقشه انتخاب کنید (کلیک راست = لغو)'); };
    }
  }

  trainUnit(type) {
    const b = G.selected.find(e => e.def?.trains && e.team === G.playerId && !e.dead);
    if (!b) return;
    const def = UNITS[type];
    const p = G.player;
    if (p.treasury < def.cost) { this.log('💰 خزانه کافی نیست!'); return; }
    if (p.popUsed() + def.pop > p.population) { this.log('👥 جمعیت کافی نیست!'); return; }
    if (b.queue.length >= 5) { this.log('صف تولید پر است'); return; }
    p.treasury -= def.cost;
    b.queue.push({ type, t: def.buildTime });
    G.audio?.click();
  }

  buyUpgrade(k) {
    const p = G.player;
    const cost = UPGRADES[k].cost + p.upgrades[k] * 150;
    if (p.upgrades[k] >= 3) return;
    if (p.treasury < cost) { this.log('💰 خزانه کافی نیست!'); return; }
    p.treasury -= cost;
    p.upgrades[k]++;
    // apply to existing units
    for (const u of G.entities.units) {
      if (u.team !== p.id || u.dead) continue;
      if (k === 'dmg') u.dmg *= 1.2;
      if (k === 'armor') { const add = Math.round(u.maxHp * 0.25); u.maxHp += add; u.hp += add; }
      if (k === 'speed') u.speed *= 1.15;
      if (k === 'vision') u.vision *= 1.2;
    }
    this.log(`⬆️ ${UPGRADES[k].name} ارتقا یافت!`);
    G.audio?.buildDone();
  }

  log(msg) {
    const el = this.logEl;
    if (!el) return;
    const d = document.createElement('div');
    d.className = 'log-line';
    d.textContent = msg;
    el.appendChild(d);
    while (el.children.length > 7) el.removeChild(el.firstChild);
    setTimeout(() => { d.style.opacity = '0.4'; }, 6000);
  }

  alert(msg) {
    const el = this.alertEl;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(this._alertT);
    this._alertT = setTimeout(() => el.classList.remove('show'), 3500);
  }

  missileWarning(x, z, nationId) {
    this.warnings.push({ x, z, t: 4, nationId });
  }

  minimapClick(e) {
    const rect = this.mm.getBoundingClientRect();
    const mx = (e.clientX - rect.left) / rect.width, mz = (e.clientY - rect.top) / rect.height;
    const x = mx * MAP.size - MAP.size / 2, z = mz * MAP.size - MAP.size / 2;
    if (G.camTarget) G.camTarget.set(x, 0, z);
  }

  prerenderMinimap() {
    const S = 220;
    this.mmTerrain = document.createElement('canvas');
    this.mmTerrain.width = S; this.mmTerrain.height = S;
    const c = this.mmTerrain.getContext('2d');
    const img = c.createImageData(S, S);
    for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
      const x = (px / S) * MAP.size - MAP.size / 2, z = (py / S) * MAP.size - MAP.size / 2;
      const h = G.world.heightAt(x, z);
      const o = (py * S + px) * 4;
      if (h < MAP.waterLevel) { img.data[o] = 26; img.data[o + 1] = 95; img.data[o + 2] = 138; }
      else if (h < MAP.waterLevel + 0.4) { img.data[o] = 194; img.data[o + 1] = 163; img.data[o + 2] = 94; }
      else if (h > 7.5) { img.data[o] = 122; img.data[o + 1] = 117; img.data[o + 2] = 104; }
      else { img.data[o] = 74; img.data[o + 1] = 124; img.data[o + 2] = 58; }
      img.data[o + 3] = 255;
    }
    c.putImageData(img, 0, 0);
  }

  drawMinimap() {
    if (!this.mmTerrain) this.prerenderMinimap();
    const c = this.mmCtx, S = 220;
    c.drawImage(this.mmTerrain, 0, 0);
    const toMap = (x, z) => [(x + MAP.size / 2) / MAP.size * S, (z + MAP.size / 2) / MAP.size * S];
    // cities
    for (const city of G.entities.cities) {
      const [x, y] = toMap(city.pos.x, city.pos.z);
      c.fillStyle = city.owner >= 0 ? G.nations[city.owner].css : '#ddd';
      c.fillRect(x - 2, y - 2, 4, 4);
    }
    // buildings
    for (const b of G.entities.buildings) {
      if (b.dead) continue;
      if (b.team !== G.playerId && !G.world.isVisible(b.pos.x, b.pos.z)) continue;
      const [x, y] = toMap(b.pos.x, b.pos.z);
      c.fillStyle = b.team === G.playerId ? '#fff' : G.nations[b.team].css;
      c.fillRect(x - 1.5, y - 1.5, 3, 3);
    }
    // units
    for (const u of G.entities.units) {
      if (u.dead) continue;
      if (u.team !== G.playerId && !G.world.isVisible(u.pos.x, u.pos.z)) continue;
      const [x, y] = toMap(u.pos.x, u.pos.z);
      c.fillStyle = u.team === G.playerId ? '#7dff8a' : '#ff5a5a';
      c.fillRect(x - 1, y - 1, 2, 2);
    }
    // missile warnings
    for (let i = this.warnings.length - 1; i >= 0; i--) {
      const w = this.warnings[i];
      w.t -= 0.016;
      if (w.t <= 0) { this.warnings.splice(i, 1); continue; }
      const [x, y] = toMap(w.x, w.z);
      c.strokeStyle = `rgba(255,60,60,${0.5 + Math.sin(G.time * 10) * 0.5})`;
      c.lineWidth = 2;
      c.beginPath(); c.arc(x, y, 6 + Math.sin(G.time * 10) * 2, 0, Math.PI * 2); c.stroke();
    }
    // camera rect
    if (G.camera) {
      const half = 90;
      const [x1, y1] = toMap(G.camera.position.x - half, G.camera.position.z - half);
      const [x2, y2] = toMap(G.camera.position.x + half, G.camera.position.z + half);
      c.strokeStyle = 'rgba(255,255,255,0.7)';
      c.lineWidth = 1;
      c.strokeRect(x1, y1, x2 - x1, y2 - y1);
    }
  }

  checkVictory() {
    const aliveEnemies = G.nations.filter(n => n.id !== G.playerId && n.alive).length;
    if (aliveEnemies === 0 && !G.gameOver) {
      G.gameOver = true; G.winner = G.playerId;
      G.audio?.victory();
      this.showGameOver(true);
    }
  }

  checkDefeat() {
    if (!G.player.alive && !G.gameOver) {
      G.gameOver = true; G.winner = null;
      G.audio?.defeat();
      this.showGameOver(false);
    }
  }

  showGameOver(win) {
    const el = $('gameover-screen');
    el.classList.remove('hidden');
    $('go-title').textContent = win ? '🏆 پیروزی!' : '💀 شکست';
    $('go-title').style.color = win ? '#ffd23f' : '#ff5a5a';
    $('go-text').textContent = win
      ? 'شما آخرین کشور باقی‌مانده در جهان هستید. جهان در دستان شماست!'
      : 'مقر فرماندهی شما نابود شد. کشورتان سقوط کرد...';
    $('go-stats').innerHTML = `
      <div>⏱️ زمان بازی: <b>${this.fmtTime(G.time)}</b></div>
      <div>⚔️ کشته‌های دشمن: <b>${G.stats.kills}</b></div>
      <div>💀 تلفات شما: <b>${G.stats.losses}</b></div>
      <div>🏗️ ساختمان‌های ساخته‌شده: <b>${G.stats.built}</b></div>
      <div>🚀 موشک‌های شلیک‌شده: <b>${G.stats.missiles}</b></div>`;
  }

  update(dt) {
    this.updateHUD(dt);
    this.drawMinimap();
    this.checkDefeat();
  }
}
