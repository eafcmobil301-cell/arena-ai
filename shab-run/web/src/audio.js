// Fully procedural WebAudio: engine, tires, rain, UI, menu synth
export class GameAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.ready = false;
    this.musicTimer = null;
    this.musicStep = 0;
  }

  init() {
    if (this.ready) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = this.ctx = new AC();
      const master = this.master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(ctx.destination);

      // noise buffer
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const dat = buf.getChannelData(0);
      for (let i = 0; i < len; i++) dat[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;

      // engine
      const engGain = this.engGain = ctx.createGain(); engGain.gain.value = 0;
      const lp = this.engLP = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 700; lp.Q.value = 1.4;
      const osc1 = ctx.createOscillator(); osc1.type = 'sawtooth'; osc1.frequency.value = 60;
      const osc2 = ctx.createOscillator(); osc2.type = 'sawtooth'; osc2.frequency.value = 60; osc2.detune.value = -9;
      const osc3 = ctx.createOscillator(); osc3.type = 'square'; osc3.frequency.value = 30;
      const g3 = ctx.createGain(); g3.gain.value = 0.5;
      osc1.connect(lp); osc2.connect(lp); osc3.connect(g3); g3.connect(lp);
      lp.connect(engGain); engGain.connect(master);
      osc1.start(); osc2.start(); osc3.start();
      this.osc1 = osc1; this.osc2 = osc2; this.osc3 = osc3;

      // wind
      const wind = this.windSrc = ctx.createBufferSource();
      wind.buffer = buf; wind.loop = true;
      const windLP = ctx.createBiquadFilter(); windLP.type = 'lowpass'; windLP.frequency.value = 520;
      const windG = this.windGain = ctx.createGain(); windG.gain.value = 0;
      wind.connect(windLP); windLP.connect(windG); windG.connect(master);
      wind.start();

      // screech
      const scr = ctx.createBufferSource(); scr.buffer = buf; scr.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2500; bp.Q.value = 1.6;
      const scrG = this.screechGain = ctx.createGain(); scrG.gain.value = 0;
      scr.connect(bp); bp.connect(scrG); scrG.connect(master);
      scr.start();

      // rain
      const rn = ctx.createBufferSource(); rn.buffer = buf; rn.loop = true;
      const rnLP = ctx.createBiquadFilter(); rnLP.type = 'lowpass'; rnLP.frequency.value = 1300;
      const rnG = this.rainGain = ctx.createGain(); rnG.gain.value = 0;
      rn.connect(rnLP); rnLP.connect(rnG); rnG.connect(master);
      rn.start();

      this.ready = true;
    } catch (e) { /* audio unavailable */ }
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.9;
  }

  update(dt, st) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const rpm = st.rpm ?? 0;
    const f = 48 + rpm * 165;
    this.osc1.frequency.setTargetAtTime(f, t, 0.05);
    this.osc2.frequency.setTargetAtTime(f, t, 0.05);
    this.osc3.frequency.setTargetAtTime(f * 0.5, t, 0.05);
    this.engLP.frequency.setTargetAtTime(320 + rpm * 2400 + st.throttle * 900, t, 0.06);
    this.engGain.gain.setTargetAtTime(0.035 + st.throttle * 0.10 + rpm * 0.05, t, 0.08);
    this.windGain.gain.setTargetAtTime(Math.min(0.10, st.speedKmh / 320 * 0.13), t, 0.15);
    this.screechGain.gain.setTargetAtTime(st.screech ? 0.12 : 0, t, 0.08);
    this.rainGain.gain.setTargetAtTime(st.rain ? 0.05 : 0, t, 0.4);
  }

  blip(freq = 700, dur = 0.09, type = 'square', vol = 0.12) {
    if (!this.ready) return;
    try {
      const ctx = this.ctx, t = ctx.currentTime;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.value = freq;
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(this.master);
      o.start(t); o.stop(t + dur + 0.02);
    } catch (e) {}
  }

  countdown(final = false) { this.blip(final ? 950 : 480, final ? 0.35 : 0.14, 'square', 0.16); }
  ui() { this.blip(640, 0.06, 'square', 0.09); }
  lap() { this.blip(760, 0.1, 'sine', 0.16); setTimeout(() => this.blip(1140, 0.16, 'sine', 0.16), 90); }
  bestLap() { [700, 950, 1300].forEach((f, i) => setTimeout(() => this.blip(f, 0.16, 'sine', 0.16), i * 110)); }
  finish() { [520, 660, 780, 1040].forEach((f, i) => setTimeout(() => this.blip(f, 0.22, 'triangle', 0.18), i * 130)); }

  hit(power = 1) {
    if (!this.ready) return;
    try {
      const ctx = this.ctx, t = ctx.currentTime;
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2400, t);
      lp.frequency.exponentialRampToValueAtTime(160, t + 0.35);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.5 * power, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      src.connect(lp); lp.connect(g); g.connect(this.master);
      src.start(t, Math.random()); src.stop(t + 0.5);
      const o = ctx.createOscillator(), og = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(90, t);
      o.frequency.exponentialRampToValueAtTime(38, t + 0.3);
      og.gain.setValueAtTime(0.5 * power, t);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
      o.connect(og); og.connect(this.master);
      o.start(t); o.stop(t + 0.45);
    } catch (e) {}
  }

  // simple synthwave menu loop
  startMusic() {
    if (!this.ready || this.musicTimer) return;
    const scale = [110, 130.81, 146.83, 164.81, 196, 220, 261.63, 293.66];
    const bass = [0, 0, 3, 3, 4, 4, 2, 2];
    this.musicStep = 0;
    this.musicTimer = setInterval(() => {
      if (!this.ready || this.muted) return;
      try {
        const ctx = this.ctx, t = ctx.currentTime, s = this.musicStep++;
        // bass
        const b = ctx.createOscillator(); b.type = 'sawtooth';
        b.frequency.value = scale[bass[Math.floor(s / 4) % bass.length]] / 2;
        const blp = ctx.createBiquadFilter(); blp.type = 'lowpass'; blp.frequency.value = 420;
        const bg = ctx.createGain();
        bg.gain.setValueAtTime(0.08, t);
        bg.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
        b.connect(blp); blp.connect(bg); bg.connect(this.master);
        b.start(t); b.stop(t + 0.45);
        // arp
        if (s % 2 === 0) {
          const n = scale[(s * 3) % scale.length] * 2;
          const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = n;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.045, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
          o.connect(g); g.connect(this.master);
          o.start(t); o.stop(t + 0.32);
        }
      } catch (e) {}
    }, 250);
  }

  stopMusic() {
    if (this.musicTimer) { clearInterval(this.musicTimer); this.musicTimer = null; }
  }
}
