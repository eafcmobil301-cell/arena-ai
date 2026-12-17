"""
ساخت یک آهنگ آزمایشی با «حقیقت مشخص» تا بتوانیم بفهمیم گوشمان درست می‌شنود:
۱۲۰ BPM، ۴/۴، لا مینور، پیشروی Am–F–C–G، ساختار intro/verse/chorus/outro.
"""
from __future__ import annotations

import numpy as np
import soundfile as sf

SR = 44100
BPM = 120
BEAT = 60.0 / BPM
BAR = 4 * BEAT


def note(f, dur, sr=SR, amp=0.2, vib=5.0, shape="saw"):
    t = np.arange(int(dur * sr)) / sr
    ph = 2 * np.pi * f * t + (0.004 * np.sin(2 * np.pi * vib * t))
    if shape == "saw":
        w = 2 * (ph / (2 * np.pi) % 1.0) - 1.0
        w = 0.6 * w + 0.4 * np.sin(ph)
    else:
        w = np.sin(ph)
    env = np.minimum(1, t / 0.02) * np.exp(-t * 1.2)
    return amp * w * env


def kick(sr=SR, amp=0.5):
    t = np.arange(int(0.25 * sr)) / sr
    f = 120 * np.exp(-t * 18) + 48
    return amp * np.sin(2 * np.pi * np.cumsum(f) / sr) * np.exp(-t * 9)


def snare(sr=SR, amp=0.22):
    t = np.arange(int(0.18 * sr)) / sr
    n = np.random.default_rng(1).normal(0, 1, len(t))
    return amp * n * np.exp(-t * 22)


def hat(sr=SR, amp=0.08):
    t = np.arange(int(0.06 * sr)) / sr
    n = np.random.default_rng(2).normal(0, 1, len(t))
    n = np.diff(np.concatenate([[0], n]))
    return amp * n * np.exp(-t * 60)


CHORDS = {"Am": [220.0, 261.63, 329.63], "F": [174.61, 220.0, 261.63],
          "C": [261.63, 329.63, 392.0], "G": [196.0, 246.94, 293.66]}
ROOTS = {"Am": 110.0, "F": 87.31, "C": 130.81, "G": 98.0}


def add(buf, sig, at):
    i = int(at * SR)
    j = min(len(buf), i + len(sig))
    if i < len(buf):
        buf[i:j] += sig[:j - i]


def build(progression, bars, level=1.0, drums=True, vocal=True, seed=0):
    total = bars * BAR
    out = np.zeros(int(total * SR) + SR)
    for b in range(bars):
        name = progression[b % len(progression)]
        t0 = b * BAR
        for k, f in enumerate(CHORDS[name]):
            add(out, 0.07 * level * note(f * (2 if k == 2 else 1), BAR * 0.95,
                                         amp=1.0, vib=4.0), t0 + 0.001 * k)
        add(out, 0.16 * level * note(ROOTS[name], BAR * 0.95, amp=1.0, vib=0.0,
                                     shape="sine"), t0)
        if drums:
            for beat in range(4):
                if beat in (0, 2):
                    add(out, kick(amp=0.55 * level), t0 + beat * BEAT)
                if beat in (1, 3):
                    add(out, snare(amp=0.22 * level), t0 + beat * BEAT)
                add(out, hat(amp=0.09 * level), t0 + beat * BEAT + BEAT / 2)
        if vocal:
            # صدای شبه‌آواز: پیچ با ویبراتو + مدولاسیون هجایی ۴ هرتز
            mel = np.array([0, 2, 4, 2, 0, -1, 0, 2])
            f0 = 330.0 * 2 ** ((mel[b % len(mel)] + (0 if name == "Am" else -3)) / 12)
            dur = BAR * 0.9
            t = np.arange(int(dur * SR)) / SR
            ph = 2 * np.pi * f0 * t + 0.6 * np.sin(2 * np.pi * 5.2 * t)
            w = (np.sin(ph) + 0.5 * np.sin(2 * ph) + 0.25 * np.sin(3 * ph))
            syll = 0.55 + 0.45 * np.sin(2 * np.pi * 4.0 * t) ** 2
            env = np.minimum(1, t / 0.05) * np.minimum(1, (dur - t) / 0.08)
            add(out, 0.10 * level * w * syll * env, t0 + 0.01)
    return out[: int(total * SR)]


def song() -> np.ndarray:
    parts = []
    parts.append(build(["Am", "F", "C", "G"], 4, level=0.55, drums=False, vocal=False))
    parts.append(build(["Am", "F", "C", "G"], 8, level=0.85, drums=True, vocal=False))
    parts.append(build(["Am", "F", "C", "G"], 8, level=1.0, drums=True, vocal=True))
    parts.append(build(["Am", "F", "C", "G"], 4, level=0.5, drums=False, vocal=False))
    y = np.concatenate(parts)
    y = y[: int(len(y) / SR) * SR]
    # دامنه: ۱۲۰ ثانیه (۲۴ بار)
    y = y / np.max(np.abs(y)) * 0.85
    stereo = np.vstack([y, y * 0.96])
    return stereo.T


if __name__ == "__main__":
    np.random.seed(0)
    y = song()
    sf.write("/tmp/test_song.wav", y, SR, subtype="PCM_16")
    print("wrote /tmp/test_song.wav", len(y) / SR, "s")
