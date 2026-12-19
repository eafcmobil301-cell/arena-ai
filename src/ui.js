// رابط کاربری فرماندهی — کارت هدف، سلاح‌ها، شلیک، مینی‌مپ، پنل‌ها
import { WEAPONS, TACTICS, attackCombos, FACILITY_DEFS, PHYSICS_OPTIONS, WEAPON_MAP, TACTIC_MAP } from './config.js';
import { WORLD, ISLANDS, heightAt, islandAt } from './world.js';

const $ = (id) => document.getElementById(id);

export function createUI(ctx) {
  const els = {
    clock: $('clockTxt'), weather: $('weatherTxt'), score: $('scoreTxt'),
    obj: $('objTxt'), zoom: $('zoomTxt'), status: $('statusTxt'),
    tName: $('tName'), tType: $('tType'), tDist: $('tDist'), tHp: $('tHp'),
    targetCard: $('targetCard'),
    weaponSel: $('weaponSel'), tacticSel: $('tacticSel'),
    fireBtn: $('fireBtn'), strikeBtn: $('strikeBtn'), jetBtn: $('jetBtn'), droneBtn: $('droneBtn'),
    followBtn: $('followBtn'), homeBtn: $('homeBtn'),
    zoomIn: $('zoomInBtn'), zoomOut: $('zoomOutBtn'), rot: $('rotBtn'),
    logBox: $('logBox'), combo: $('comboLabel'), dmg: $('dmgFlash'),
    mm: $('minimap'), hint: $('hint'),
    endOverlay: $('endOverlay'), endTitle: $('endTitle'), endStats: $('endStats'),
  };
  const mmCtx = els.mm.getContext('2d');
  // نقشه ماهواره‌ای مینی‌مپ
  const mmBg = new Image();
  let mmBgOk = false;
  mmBg.onload = () => { mmBgOk = true; };
  mmBg.src = './textures/minimap_sat.png';

  // انتخاب‌ها
  for (const w of WEAPONS) {
    const o = document.createElement('option');
    o.value = w.key; o.textContent = `🚀 ${w.name}`;
    els.weaponSel.appendChild(o);
  }
  els.weaponSel.value = 'javelin';
  for (const t of TACTICS) {
    const o = document.createElement('option');
    o.value = t.key; o.textContent = `🎯 ${t.name} ×${t.mult}`;
    els.tacticSel.appendChild(o);
  }

  let target = null;          // {x,z,y,building,dist}
  let followMissile = false;

  /* ---------- لاگ ---------- */
  function pushLog(msg, cls = '') {
    const d = document.createElement('div');
    d.className = 'logLine ' + cls;
    d.textContent = msg;
    els.logBox.appendChild(d);
    while (els.logBox.children.length > 6) els.logBox.removeChild(els.logBox.firstChild);
    setTimeout(() => { if (d.parentNode) d.parentNode.removeChild(d); }, 9000);
  }

  /* ---------- کارت هدف ---------- */
  function setTarget(t) {
    target = t;
    if (!t) {
      els.targetCard.classList.add('none');
      els.tName.textContent = '🎯 هدفی انتخاب نشده';
      els.tType.textContent = '—'; els.tDist.textContent = '—'; els.tHp.textContent = '—';
      els.fireBtn.disabled = true;
      els.strikeBtn.disabled = true;
      return;
    }
    els.targetCard.classList.remove('none');
    const camPos = ctx.camera.position;
    const dist = Math.hypot(t.x - camPos.x, t.z - camPos.z);
    els.tName.textContent = t.building ? `🎯 ${t.building.name}` : '🎯 نقطه روی نقشه';
    els.tType.textContent = t.building ? t.building.type : (islandAt(t.x, t.z)?.name || 'دریا');
    els.tDist.textContent = `${Math.round(dist).toLocaleString('fa')} م`;
    els.tHp.textContent = t.building ? `${Math.max(0, Math.round(t.building.hp))} / ${t.building.maxHp}` : '—';
    els.fireBtn.disabled = false;
    els.strikeBtn.disabled = false;
    pushLog(`هدف مشخص شد: ${t.building ? t.building.name : 'نقشه'}`, '');
  }

  function refreshTargetCard() {
    if (target && target.building) {
      if (!target.building.alive) { setTarget(null); return; }
      els.tHp.textContent = `${Math.max(0, Math.round(target.building.hp))} / ${target.building.maxHp}`;
    }
  }

  /* ---------- رویدادها ---------- */
  els.fireBtn.addEventListener('click', () => {
    if (!target) return;
    const w = els.weaponSel.value, t = els.tacticSel.value;
    ctx.fireAt(target, w, t);
  });
  els.strikeBtn.addEventListener('click', () => {
    if (!target) return;
    ctx.comboAttack(target);
  });
  els.jetBtn.addEventListener('click', () => ctx.launchFighter(target));
  els.droneBtn.addEventListener('click', () => ctx.launchDrone(target));
  els.followBtn.addEventListener('click', () => {
    followMissile = !followMissile;
    els.followBtn.classList.toggle('on', followMissile);
    ctx.setFollow(followMissile);
  });
  els.homeBtn.addEventListener('click', () => ctx.goHome());
  els.zoomIn.addEventListener('click', () => ctx.zoom(0.72));
  els.zoomOut.addEventListener('click', () => ctx.zoom(1.38));
  els.rot.addEventListener('click', () => ctx.rotate(0.5));
  $('sndBtn').addEventListener('click', () => {
    const on = ctx.audio.toggle();
    pushLog(on ? '🔊 صدا روشن' : '🔇 صدا خاموش');
  });
  $('helpBtn').addEventListener('click', () => $('helpOverlay').classList.remove('hidden'));
  $('helpClose').addEventListener('click', () => $('helpOverlay').classList.add('hidden'));

  /* ---------- پنل‌ها ---------- */
  function togglePanel(id) {
    const p = $(id);
    const wasHidden = p.classList.contains('hidden');
    closePanels();
    if (wasHidden) p.classList.remove('hidden');
  }
  function closePanels() {
    for (const id of ['physPanel', 'atkPanel', 'bldPanel', 'envPanel']) $(id).classList.add('hidden');
  }
  document.querySelectorAll('.panel .x').forEach(b => b.addEventListener('click', () => closePanels()));
  $('physBtn').addEventListener('click', () => togglePanel('physPanel'));
  $('atkBtn').addEventListener('click', () => { renderCombos(); togglePanel('atkPanel'); });
  $('bldBtn').addEventListener('click', () => { renderBuild(); togglePanel('bldPanel'); });
  $('envBtn').addEventListener('click', () => { renderEnv(); togglePanel('envPanel'); });

  /* پنل فیزیک */
  function renderPhys() {
    const list = $('physList');
    list.innerHTML = '';
    for (const [name, val] of Object.entries(PHYSICS_OPTIONS)) {
      const d = document.createElement('div');
      d.className = 'pItem';
      d.innerHTML = `${name}: <b>${val}</b> m/s²`;
      list.appendChild(d);
    }
  }
  renderPhys();

  /* پنل ترکیب حملات */
  function renderCombos() {
    const grid = $('atkGrid');
    grid.innerHTML = '';
    attackCombos.forEach(c => {
      const d = document.createElement('div');
      d.className = 'atkCard';
      d.innerHTML = `<div class="aName">${c.name}</div><div class="aDesc">${c.desc}</div>`;
      d.addEventListener('click', () => {
        if (!target) { pushLog('⚠️ اول هدف را روی نقشه انتخاب کنید', 'hit'); return; }
        ctx.fireAt(target, c.weapon, c.tactic, true);
        closePanels();
      });
      grid.appendChild(d);
    });
  }

  /* پنل ساختمان‌سازی */
  let buildChoice = null;
  function renderBuild() {
    const grid = $('bldGrid');
    grid.innerHTML = '';
    for (const def of FACILITY_DEFS) {
      const d = document.createElement('div');
      d.className = 'bldCard' + (buildChoice === def.key ? ' on' : '');
      d.innerHTML = `<div class="bName">${def.name}</div><div class="bCost">💰 ${def.cost}</div><div>${def.desc}</div>`;
      d.addEventListener('click', () => {
        buildChoice = buildChoice === def.key ? null : def.key;
        ctx.setBuildMode(buildChoice);
        renderBuild();
      });
      grid.appendChild(d);
    }
  }
  $('bldCancel').addEventListener('click', () => {
    buildChoice = null; ctx.setBuildMode(null); renderBuild(); closePanels();
  });

  /* پنل محیط */
  function renderEnv() {
    const times = $('envTimes');
    times.innerHTML = '';
    for (const [label, h] of [['🌅 صبح', 6], ['☀️ ظهر', 12], ['🌇 عصر', 17], ['🌙 شب', 22], ['🌌 نیمه‌شب', 1]]) {
      const b = document.createElement('button');
      b.textContent = label;
      b.addEventListener('click', () => { ctx.setHour(h); pushLog(`ساعت بازی: ${label}`); });
      times.appendChild(b);
    }
    const weathers = $('envWeathers');
    weathers.innerHTML = '';
    for (const [label, w] of [['☀️ آفتابی', 'clear'], ['⛅ ابری', 'cloudy'], ['🌧 باران', 'rain'], ['⛈ طوفان', 'storm']]) {
      const b = document.createElement('button');
      b.textContent = label;
      b.addEventListener('click', () => { ctx.setWeather(w); pushLog(`آب‌وهوا: ${label}`); });
      weathers.appendChild(b);
    }
  }

  /* ---------- مینی‌مپ ---------- */
  function drawMinimap() {
    const s = els.mm.width;
    const c = mmCtx;
    c.clearRect(0, 0, s, s);
    // دریا
    if (mmBgOk) {
      c.drawImage(mmBg, 0, 0, s, s);
      c.fillStyle = 'rgba(8,16,30,0.25)'; c.fillRect(0, 0, s, s);
    } else {
      const g = c.createLinearGradient(0, 0, 0, s);
      g.addColorStop(0, '#0b1c30'); g.addColorStop(1, '#0e2438');
      c.fillStyle = g; c.fillRect(0, 0, s, s);
    }
    const half = WORLD / 2;
    const toX = (x) => ((x + half) / WORLD) * s;
    const toY = (z) => ((z + half) / WORLD) * s;
    // جزیره‌ها
    for (const isl of ISLANDS) {
      ctx.world.drawIslandPath(c, isl, toX, toY);
      c.fillStyle = isl.side === 'player' ? 'rgba(46,134,220,0.55)' : isl.side === 'enemy' ? 'rgba(220,60,70,0.5)' : 'rgba(120,140,120,0.45)';
      c.fill();
      c.strokeStyle = 'rgba(200,225,255,0.55)';
      c.lineWidth = 1;
      c.stroke();
    }
    // ساختمان‌های کلیدی
    for (const city of ctx.cities.all) {
      for (const b of city.buildings) {
        if (!b.alive || !b.isKey) continue;
        c.fillStyle = city.side === 'player' ? '#7fd0ff' : '#ff7a85';
        c.fillRect(toX(b.x) - 1.5, toY(b.z) - 1.5, 3, 3);
      }
    }
    // پرتابگرها و سام‌ها
    for (const st of ctx.units.sites) {
      if (!st.alive) continue;
      c.fillStyle = st.side === 'player' ? '#ffd166' : '#ff9f43';
      c.beginPath(); c.arc(toX(st.x), toY(st.z), 2.5, 0, 6.3); c.fill();
    }
    // موشک‌های در پرواز
    for (const m of ctx.combat.missiles) {
      const p = m.mesh.position;
      c.fillStyle = m.side === 'player' ? '#aef7ff' : '#ffc9c9';
      c.beginPath(); c.arc(toX(p.x), toY(p.z), 2, 0, 6.3); c.fill();
    }
    // جنگنده‌ها
    for (const f of ctx.units.fighters) {
      c.fillStyle = f.side === 'player' ? '#9fe0ff' : '#ff8f9b';
      c.fillRect(toX(f.pos.x) - 1.5, toY(f.pos.z) - 1.5, 3, 3);
    }
    // هدف
    if (target) {
      c.strokeStyle = '#ff4040';
      c.lineWidth = 1.6;
      c.beginPath(); c.arc(toX(target.x), toY(target.z), 5, 0, 6.3); c.stroke();
      c.beginPath(); c.moveTo(toX(target.x) - 7, toY(target.z)); c.lineTo(toX(target.x) + 7, toY(target.z)); c.stroke();
      c.beginPath(); c.moveTo(toX(target.x), toY(target.z) - 7); c.lineTo(toX(target.x), toY(target.z) + 7); c.stroke();
    }
    // مرکز دید دوربین
    const cam = ctx.camera.position;
    c.fillStyle = '#ffffff';
    c.beginPath(); c.arc(toX(cam.x), toY(cam.z), 2.6, 0, 6.3); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.6)';
    c.beginPath(); c.arc(toX(cam.x), toY(cam.z), 6, 0, 6.3); c.stroke();
  }

  // کلیک روی مینی‌مپ = جابجایی دوربین
  els.mm.addEventListener('click', (e) => {
    const r = els.mm.getBoundingClientRect();
    const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
    const half = WORLD / 2;
    ctx.panTo(fx * WORLD - half, fy * WORLD - half);
  });

  /* ---------- فلش‌های شناور ---------- */
  let comboTimer = 0;
  function showCombo(text) {
    els.combo.textContent = text;
    els.combo.classList.remove('hidden');
    comboTimer = 2.4;
  }

  function damageFlash() {
    els.dmg.style.boxShadow = 'inset 0 0 130px rgba(255,40,20,0.75)';
    setTimeout(() => { els.dmg.style.boxShadow = 'inset 0 0 130px rgba(255,40,20,0)'; }, 240);
  }

  /* ---------- پایان بازی ---------- */
  function endGame(win, stats) {
    els.endOverlay.classList.remove('hidden', 'win', 'lose');
    els.endOverlay.classList.add(win ? 'win' : 'lose');
    els.endTitle.textContent = win ? '🏆 پیروزی!' : '💀 شکست';
    els.endStats.innerHTML = `
      امتیاز: <b>${(stats.score || 0).toLocaleString('fa')}</b><br>
      حملات: <b>${stats.shots}</b> • اصابت: <b>${stats.hits}</b> • تخریب: <b>${stats.kills}</b><br>
      اهداف باقی‌مانده دشمن: <b>${stats.enemyLeft}</b> • شهر شما: <b>${stats.homeLeft}</b> ساختمان کلیدی`;
  }

  /* ---------- به‌روزرسانی فریم ---------- */
  let mmTimer = 0;
  function update(dt) {
    // ساعت
    const h = Math.floor(ctx.world.state.hour);
    const m = Math.floor((ctx.world.state.hour - h) * 60);
    els.clock.textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    const wNames = { clear: 'آفتابی', cloudy: 'ابری', rain: 'بارانی', storm: 'طوفانی' };
    els.weather.textContent = wNames[ctx.world.state.weather] || '—';
    els.score.textContent = (ctx.getScore() || 0).toLocaleString('fa');
    if (els.money) els.money.textContent = Math.floor(ctx.getMoney ? ctx.getMoney() : 0).toLocaleString('fa');
    els.obj.textContent = ctx.cities.enemy.aliveKeyCount;
    els.zoom.textContent = `${Math.round(ctx.getZoomPct())}٪`;
    // هدف
    refreshTargetCard();
    // مینی‌مپ (۱۰ فریم در ثانیه)
    mmTimer -= dt;
    if (mmTimer <= 0) { mmTimer = 0.1; drawMinimap(); }
    // کمبو
    if (comboTimer > 0) {
      comboTimer -= dt;
      if (comboTimer <= 0) els.combo.classList.add('hidden');
    }
    // راهنما را بعد از ۱۰ ثانیه مخفی کن
    if (ctx.elapsed > 10 && els.hint.style.opacity !== '0') els.hint.style.opacity = '0';
  }

  return {
    update, pushLog, setTarget, refreshTargetCard, damageFlash, endGame, showCombo,
    closePanels, get target() { return target; },
    get followMissile() { return followMissile; },
    els,
  };
}
