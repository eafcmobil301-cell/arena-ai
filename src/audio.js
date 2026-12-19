// ══════════════════════════════════════════════════════════════
// صدا: سنتز WebAudio بدون فایل خارجی
// ══════════════════════════════════════════════════════════════
export function createAudio() {
  let ctx = null;
  let master = null;
  let enabled = true;

  function ensure() {
    if (ctx) return true;
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain();
      master.gain.value = 0.35;
      master.connect(ctx.destination);
      return true;
    } catch { return false; }
  }

  function noiseBuffer(dur) {
    const n = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  const api = {
    resume() { if (ensure() && ctx.state === 'suspended') ctx.resume(); },
    toggle() { enabled = !enabled; if (master) master.gain.value = enabled ? 0.35 : 0; return enabled; },

    gun() {
      if (!enabled || !ensure()) return;
      const t = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(0.09);
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass'; f.frequency.value = 1400; f.Q.value = 0.8;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.5, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      src.connect(f); f.connect(g); g.connect(master);
      src.start(t);
    },

    explosion(size = 0.7) {
      if (!enabled || !ensure()) return;
      const t = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(0.8 + size * 0.7);
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(900 * (1 + size), t);
      f.frequency.exponentialRampToValueAtTime(60, t + 0.8);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(0.6 + size * 0.4, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.9 + size * 0.5);
      src.connect(f); f.connect(g); g.connect(master);
      src.start(t);
      // لرزش فرکانس پایین
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(70, t);
      o.frequency.exponentialRampToValueAtTime(24, t + 0.5);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.5 * size, t);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
      o.connect(og); og.connect(master);
      o.start(t); o.stop(t + 0.7);
    },

    missile() {
      if (!enabled || !ensure()) return;
      const t = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(1.1);
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.setValueAtTime(300, t);
      f.frequency.exponentialRampToValueAtTime(2400, t + 0.7);
      f.Q.value = 1.4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(0.4, t + 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.1);
      src.connect(f); f.connect(g); g.connect(master);
      src.start(t);
    },

    flare() {
      if (!enabled || !ensure()) return;
      const t = ctx.currentTime;
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.setValueAtTime(1800, t);
      o.frequency.exponentialRampToValueAtTime(400, t + 0.3);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      o.connect(g); g.connect(master);
      o.start(t); o.stop(t + 0.35);
    },

    hit() {
      if (!enabled || !ensure()) return;
      const t = ctx.currentTime;
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(220, t);
      o.frequency.exponentialRampToValueAtTime(90, t + 0.1);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.2, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      o.connect(g); g.connect(master);
      o.start(t); o.stop(t + 0.15);
    },
  };
  return api;
}
