// ===== Audio: synthesized sound effects (WebAudio, no assets) =====

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.lastShot = 0;
    this.lastExp = 0;
  }
  init() {
    if (!this.ctx) {
      try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { this.enabled = false; }
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }
  _tone(freq, dur, type = 'square', vol = 0.12, slide = 0) {
    if (!this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.ctx.destination);
    o.start(t); o.stop(t + dur);
  }
  _noise(dur, vol = 0.2, freq = 800) {
    if (!this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
    const g = this.ctx.createGain(); g.gain.value = vol;
    src.connect(f).connect(g).connect(this.ctx.destination);
    src.start(t);
  }
  shot(kind) {
    const now = performance.now();
    if (now - this.lastShot < 70) return;
    this.lastShot = now;
    if (kind === 'shell') this._noise(0.18, 0.10, 500);
    else if (kind === 'missile') this._noise(0.5, 0.08, 1200);
    else this._tone(700 + Math.random() * 300, 0.05, 'square', 0.03, -400);
  }
  explosion(radius) {
    const now = performance.now();
    if (now - this.lastExp < 120) return;
    this.lastExp = now;
    this._noise(0.5 + Math.min(0.6, radius * 0.03), 0.22, 300);
    this._tone(90, 0.4, 'sine', 0.18, -50);
  }
  launch() { this._noise(0.8, 0.12, 900); this._tone(200, 0.6, 'sawtooth', 0.05, 300); }
  click() { this._tone(900, 0.04, 'square', 0.05); }
  buildDone() { this._tone(520, 0.12, 'square', 0.08); setTimeout(() => this._tone(780, 0.15, 'square', 0.08), 110); }
  unitReady() { this._tone(660, 0.08, 'square', 0.06); }
  alarm() { this._tone(440, 0.18, 'square', 0.1); setTimeout(() => this._tone(440, 0.18, 'square', 0.1), 220); }
  capture() { this._tone(523, 0.12, 'square', 0.08); setTimeout(() => this._tone(784, 0.2, 'square', 0.08), 120); }
  unitLost() { this._tone(300, 0.2, 'sawtooth', 0.08, -150); }
  victory() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this._tone(f, 0.3, 'square', 0.1), i * 160)); }
  defeat() { [400, 350, 300, 200].forEach((f, i) => setTimeout(() => this._tone(f, 0.35, 'sawtooth', 0.1), i * 200)); }
}
