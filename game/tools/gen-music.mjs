// Generates public/audio/nightdrive.wav — an original synthwave loop (pure Node, no deps).
// Run: node tools/gen-music.mjs
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SR = 44100;
const BPM = 112;
const BAR = (60 / BPM) * 4;
const BARS = 24;
const DUR = BAR * BARS;
const N = Math.floor(DUR * SR);
const L = new Float32Array(N);
const R = new Float32Array(N);

const A2 = 110.0;
const CHORDS = [
  [A2, 130.81, 164.81, 220.0], // Am
  [87.31, 130.81, 174.61, 220.0], // F
  [130.81, 164.81, 196.0, 261.63], // C
  [98.0, 123.47, 146.83, 196.0], // G
];
// arp scale notes (A minor pentatonic-ish, upper octave)
const ARP = [440.0, 523.25, 587.33, 659.25, 880.0, 659.25, 587.33, 523.25];

function clamp01(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function addSample(i, l, r) {
  if (i >= 0 && i < N) {
    L[i] += l;
    R[i] += r;
  }
}

function kick(t0) {
  const len = Math.floor(0.22 * SR);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const f = 46 + 110 * Math.exp(-t * 32);
    phase += (2 * Math.PI * f) / SR;
    const amp = Math.exp(-t * 14) * 0.9;
    const s = Math.sin(phase) * amp;
    addSample(t0 + i, s, s);
  }
}

function snare(t0) {
  const len = Math.floor(0.18 * SR);
  let hp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const noise = Math.random() * 2 - 1;
    hp = 0.72 * hp + 0.28 * noise; // crude lp then invert for crack
    const body = Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t * 26) * 0.4;
    const s = ((noise - hp) * Math.exp(-t * 18) * 0.5 + body) * 0.7;
    addSample(t0 + i, s * 0.9, s);
  }
}

function hat(t0, open) {
  const len = Math.floor((open ? 0.14 : 0.045) * SR);
  let hp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const noise = Math.random() * 2 - 1;
    hp = 0.85 * hp + 0.15 * noise;
    const s = (noise - hp) * Math.exp(-t * (open ? 26 : 70)) * 0.22;
    addSample(t0 + i, s, s * 0.8);
  }
}

function bass(t0, freq, dur, cutoff) {
  const len = Math.floor(dur * SR);
  let phase = 0;
  let lp = 0;
  const a = 1 - Math.exp((-2 * Math.PI * cutoff) / SR);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    phase += freq / SR;
    if (phase > 1) phase -= 1;
    const saw = 2 * phase - 1;
    lp += a * (saw - lp);
    const amp = Math.min(1, t * 90) * Math.min(1, (dur - t) * 14) * 0.34;
    const s = lp * amp;
    addSample(t0 + i, s, s);
  }
}

function pad(t0, freqs, dur) {
  const len = Math.floor(dur * SR);
  const phases = freqs.map(() => Math.random());
  let lpL = 0;
  let lpR = 0;
  const a = 1 - Math.exp((-2 * Math.PI * 900) / SR);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    let accL = 0;
    let accR = 0;
    for (let k = 0; k < freqs.length; k++) {
      const f = freqs[k];
      phases[k] += (f * (1 + (k % 2 ? 0.004 : -0.004))) / SR;
      if (phases[k] > 1) phases[k] -= 1;
      const saw = 2 * phases[k] - 1;
      accL += saw * (k % 2 ? 0.8 : 1.0);
      accR += saw * (k % 2 ? 1.0 : 0.8);
    }
    accL /= freqs.length * 2;
    accR /= freqs.length * 2;
    lpL += a * (accL - lpL);
    lpR += a * (accR - lpR);
    const amp = Math.min(1, t * 1.6) * Math.min(1, (dur - t) * 1.6) * 0.5;
    addSample(t0 + i, lpL * amp, lpR * amp);
  }
}

function arp(t0, freq) {
  const dur = 0.13;
  const len = Math.floor(dur * SR);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    phase += freq / SR;
    if (phase > 1) phase -= 1;
    const sq = phase < 0.5 ? 1 : -1;
    const amp = Math.exp(-t * 16) * 0.16;
    const pan = Math.sin(t * 30) * 0.3;
    addSample(t0 + i, sq * amp * (1 - pan) * 0.7, sq * amp * (1 + pan) * 0.7);
  }
}

// ---------- arrange ----------
const beat = 60 / BPM;
const eighth = beat / 2;
const sixteenth = beat / 4;

for (let bar = 0; bar < BARS; bar++) {
  const barT = bar * BAR;
  const chord = CHORDS[bar % CHORDS.length];
  const barStart = Math.floor(barT * SR);

  // pad: whole bar
  pad(barStart, chord.slice(1), BAR * 0.98);

  for (let b = 0; b < 4; b++) {
    const beatT = barT + b * beat;
    const beatStart = Math.floor(beatT * SR);
    // drums
    kick(beatStart);
    if (b === 1 || b === 3) snare(beatStart);
    hat(beatStart + Math.floor(eighth * SR), false);
    hat(beatStart + Math.floor((eighth + sixteenth) * SR), b === 3);
    // bass: root eighths with syncopation
    const root = chord[0];
    bass(Math.floor((beatT) * SR), root, eighth * 0.9, 320);
    if (b % 2 === 0) bass(Math.floor((beatT + eighth) * SR), root * (b === 2 ? 1.5 : 1), eighth * 0.7, 380);
  }

  // arp: sixteenths, skip first bar for intro feel
  if (bar >= 2) {
    for (let s = 0; s < 16; s++) {
      if ((bar < 6 && s % 2 === 1) || (bar >= 20 && s % 4 === 3)) continue;
      const note = ARP[(bar * 3 + s) % ARP.length];
      arp(Math.floor((barT + s * sixteenth) * SR), note);
    }
  }
}

// ---------- master: soft clip + fade in/out ----------
const fade = Math.floor(1.2 * SR);
for (let i = 0; i < N; i++) {
  let g = 1;
  if (i < fade) g = i / fade;
  if (i > N - fade) g = (N - i) / fade;
  L[i] = Math.tanh(L[i] * 0.9) * g;
  R[i] = Math.tanh(R[i] * 0.9) * g;
}

// ---------- WAV (16-bit stereo) ----------
const dataLen = N * 4;
const buf = Buffer.alloc(44 + dataLen);
buf.write("RIFF", 0);
buf.writeUInt32LE(36 + dataLen, 4);
buf.write("WAVE", 8);
buf.write("fmt ", 12);
buf.writeUInt32LE(16, 16);
buf.writeUInt16LE(1, 20); // PCM
buf.writeUInt16LE(2, 22); // stereo
buf.writeUInt32LE(SR, 24);
buf.writeUInt32LE(SR * 4, 28);
buf.writeUInt16LE(4, 32);
buf.writeUInt16LE(16, 34);
buf.write("data", 36);
buf.writeUInt32LE(dataLen, 40);
for (let i = 0; i < N; i++) {
  buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(L[i] * 32767))), 44 + i * 4);
  buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(R[i] * 32767))), 44 + i * 4 + 2);
}

const outDir = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "audio");
mkdirSync(outDir, { recursive: true });
const out = join(outDir, "nightdrive.wav");
writeFileSync(out, buf);
console.log(`wrote ${out} (${(buf.length / 1024 / 1024).toFixed(1)} MB, ${DUR.toFixed(1)}s)`);
