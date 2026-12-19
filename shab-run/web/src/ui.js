// DOM UI: screens, HUD, garage, settings, touch controls, minimap
export class UI {
  constructor(H, input) {
    this.H = H;
    this.input = input;
    this.$ = id => document.getElementById(id);
    this._mmPath = null;
    this._toastT = null;
    this._lastLapShow = '';
    this._bind();
    this._touch();
    if ('ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0) {
      document.body.classList.add('touchmode');
    }
  }

  _bind() {
    const $ = this.$, H = this.H;
    $('btn-race').onclick = () => { H.ui(); H.race('race'); };
    $('btn-time').onclick = () => { H.ui(); H.race('time'); };
    $('btn-garage').onclick = () => { H.ui(); H.garage(); };
    $('btn-settings').onclick = () => { H.ui(); $('settings-panel').classList.toggle('hidden'); };
    $('q-high').onclick = () => { H.ui(); H.quality('high'); this.seg('q', 'high'); };
    $('q-low').onclick = () => { H.ui(); H.quality('low'); this.seg('q', 'low'); };
    $('s-on').onclick = () => { H.ui(); H.sound(true); this.seg('s', 'on'); };
    $('s-off').onclick = () => { H.ui(); H.sound(false); this.seg('s', 'off'); };
    $('w-on').onclick = () => { H.ui(); H.weather(true); this.seg('w', 'on'); };
    $('w-off').onclick = () => { H.ui(); H.weather(false); this.seg('w', 'off'); };

    $('g-prev').onclick = () => { H.ui(); H.gPrev(); };
    $('g-next').onclick = () => { H.ui(); H.gNext(); };
    $('g-select').onclick = () => { H.ui(); H.gSelect(); };
    $('g-back').onclick = () => { H.ui(); H.gBack(); };

    $('p-resume').onclick = () => { H.ui(); H.resume(); };
    $('p-restart').onclick = () => { H.ui(); H.restart(); };
    $('p-menu').onclick = () => { H.ui(); H.toMenu(); };
    $('r-again').onclick = () => { H.ui(); H.again(); };
    $('r-menu').onclick = () => { H.ui(); H.toMenu(); };

    $('b-pause').onclick = () => { H.ui(); H.pauseToggle(); };
    $('b-cam').onclick = () => { H.ui(); H.cam(); };
    $('b-mute').onclick = () => { H.ui(); H.mute(); };
  }

  seg(group, val) {
    const ids = group === 'q' ? ['q-high', 'q-low'] : group === 's' ? ['s-on', 's-off'] : ['w-on', 'w-off'];
    const on = group === 'q' ? (val === 'high' ? ids[0] : ids[1]) : (val === 'on' || val === 'high' ? ids[0] : ids[1]);
    for (const id of ids) this.$(id).classList.toggle('on', id === on);
  }

  applySettings(s) {
    this.seg('q', s.quality);
    this.seg('s', s.sound ? 'on' : 'off');
    this.seg('w', s.rain ? 'on' : 'off');
  }

  _touch() {
    const inp = this.input;
    const press = (id, key) => {
      const el = this.$(id);
      const down = e => { e.preventDefault(); el.classList.add('on'); inp._t[key] = 1; try { el.setPointerCapture(e.pointerId); } catch (x) {} };
      const up = e => { e.preventDefault(); el.classList.remove('on'); inp._t[key] = 0; };
      el.addEventListener('pointerdown', down);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('lostpointercapture', up);
    };
    press('t-gas', 'gas'); press('t-brake', 'brake');
    press('t-left', 'left'); press('t-right', 'right'); press('t-hand', 'hand');
  }

  show(name) {
    for (const s of ['loading', 'menu', 'garage', 'pause', 'results']) {
      this.$(s).classList.toggle('hidden', s !== name);
    }
    const racing = name === 'race' || name === 'pause';
    this.$('hud').classList.toggle('hidden', !racing);
    if (!racing) this.countdown(null);
  }

  countdown(txt) {
    const el = this.$('countdown');
    if (txt == null) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    el.textContent = txt;
  }

  toast(text, ms = 1700) {
    const el = this.$('toast');
    el.textContent = text;
    el.style.opacity = 1;
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => { el.style.opacity = 0; }, ms);
  }

  setHUD(o) {
    if (o.lap !== undefined) this.$('h-lap').textContent = o.lap;
    if (o.pos !== undefined) this.$('h-pos').textContent = o.pos;
    if (o.time !== undefined) this.$('h-time').textContent = o.time;
    if (o.best !== undefined) this.$('h-best').textContent = o.best;
    if (o.speed !== undefined) this.$('h-speed-v').textContent = o.speed;
    if (o.gear !== undefined) this.$('h-gear').textContent = o.gear;
    if (o.drift !== undefined) {
      const el = this.$('h-drift');
      if (o.drift > 0) { el.textContent = 'DRIFT +' + Math.floor(o.drift); el.style.opacity = 1; }
      else el.style.opacity = 0;
    }
  }

  fillGarage(car, paintIdx, colors) {
    this.$('g-name').textContent = car.name;
    this.$('g-en').textContent = car.en;
    const set = (id, pct, val) => {
      this.$(id).style.width = Math.round(Math.max(2, Math.min(100, pct)) ) + '%';
      this.$(id + '-v').textContent = val;
    };
    set('g-top', (car.top - 130) / 0.75, car.top + ' km/h');
    set('g-acc', (car.power - 7.5) / 0.58, car.power.toFixed(1));
    set('g-grip', (car.grip - 0.76) / 0.2, Math.round(car.grip * 100) + '%');
    set('g-drift', (car.drift - 0.5) / 0.34, Math.round(car.drift * 100));
    set('g-mass', (car.mass - 0.8) / 0.55, car.mass.toFixed(2));
    // color dots
    const box = this.$('g-colors');
    if (box.children.length !== colors.length) {
      box.innerHTML = '';
      colors.forEach((c, i) => {
        const d = document.createElement('div');
        d.className = 'dot';
        d.style.background = '#' + c.c.toString(16).padStart(6, '0');
        d.onclick = () => { this.H.ui(); this.H.paint(i); };
        box.appendChild(d);
      });
    }
    [...box.children].forEach((d, i) => d.classList.toggle('on', i === paintIdx));
  }

  results(d) {
    this.$('r-title').textContent = d.title;
    this.$('r-pos').textContent = d.posText;
    this.$('r-time').textContent = d.time;
    this.$('r-best').textContent = d.best;
    this.$('r-record').textContent = d.record;
    if (d.isRecord) this.$('r-record').classList.add('best-flash');
    else this.$('r-record').classList.remove('best-flash');
  }

  // ---- minimap ----
  drawMinimap(track, vehicles, playerIdx) {
    const cv = this.$('minimap');
    const ctx = cv.getContext('2d');
    const W = 150, pad = 12;
    const b = track.bounds;
    const sx = (W - pad * 2) / Math.max(1, b.maxX - b.minX);
    const sz = (W - pad * 2) / Math.max(1, b.maxZ - b.minZ);
    const s = Math.min(sx, sz);
    const ox = pad + ((W - pad * 2) - (b.maxX - b.minX) * s) / 2;
    const oz = pad + ((W - pad * 2) - (b.maxZ - b.minZ) * s) / 2;
    const px = x => ox + (x - b.minX) * s;
    const pz = z => oz + (z - b.minZ) * s;
    if (!this._mmPath) {
      this._mmPath = track.samples.map(sm => [px(sm.pos.x), pz(sm.pos.z)]);
    }
    ctx.clearRect(0, 0, W, W);
    ctx.strokeStyle = 'rgba(240,201,106,.85)';
    ctx.lineWidth = 3.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    const p = this._mmPath;
    ctx.moveTo(p[0][0], p[0][1]);
    for (let i = 1; i < p.length; i++) ctx.lineTo(p[i][0], p[i][1]);
    ctx.closePath();
    ctx.stroke();
    const colors = ['#f0c96a', '#1fe0d4', '#ffb347', '#e85d9c'];
    vehicles.forEach((v, i) => {
      ctx.fillStyle = colors[i % colors.length];
      ctx.beginPath();
      ctx.arc(px(v.pos.x), pz(v.pos.z), i === playerIdx ? 5 : 3.5, 0, 7);
      ctx.fill();
      if (i === playerIdx) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke(); }
    });
  }

  invalidateMinimap() { this._mmPath = null; }
}
