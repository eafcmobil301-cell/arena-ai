#!/usr/bin/env python3
"""Synthesize an original, royalty-free dark-Persian epic score + atmospheric SFX bed (88s).

100% internally generated with numpy — zero copyrighted samples, zero external APIs.
Includes:
- Dastgah-inspired drone & bowed low string ensemble pads
- Deep frame drum (daf/taiko) pulses surging in Scene 6 battle
- High Alborz mountain wind bed
- Low dread forest rumble in Scene 4
- Metallic sword clashes & spark bursts timed inside Scene 6
- Subtle crackling watchfire entering Scene 8
- Optional automatic ducking when narration voice track is supplied
"""

from __future__ import annotations

import argparse
import math
import subprocess
import wave
from pathlib import Path

import numpy as np

from common import AUDIO_DIR, PLANNED_DURATION_SEC, ensure_dirs, get_ffmpeg_exe

SR = 48000
SCORE_WAV = AUDIO_DIR / "epic_score_sfx.wav"


def _onepole_lowpass(x: np.ndarray, cutoff_hz: float) -> np.ndarray:
    alpha = math.exp(-2.0 * math.pi * cutoff_hz / SR)
    y = np.empty_like(x)
    # Vectorized-friendly simple chunked IIR via scipy-free FFT or block filter
    # FFT Gaussian-rolled lowpass is super clean and ultra-fast for 88s audio!
    freqs = np.fft.rfftfreq(len(x), d=1.0 / SR)
    spec = np.fft.rfft(x)
    resp = 1.0 / (1.0 + (freqs / max(cutoff_hz, 10.0)) ** 4)
    y = np.fft.irfft(spec * resp, n=len(x))
    del alpha
    return y.astype(np.float32)


def _bandpass(x: np.ndarray, low_hz: float, high_hz: float) -> np.ndarray:
    freqs = np.fft.rfftfreq(len(x), d=1.0 / SR)
    spec = np.fft.rfft(x)
    hp = (freqs / max(low_hz, 5.0)) ** 2 / (1.0 + (freqs / max(low_hz, 5.0)) ** 2)
    lp = 1.0 / (1.0 + (freqs / max(high_hz, 20.0)) ** 3)
    return np.fft.irfft(spec * hp * lp, n=len(x)).astype(np.float32)


def _envelope_curve(t: np.ndarray, points: list[tuple[float, float]]) -> np.ndarray:
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    return np.interp(t, xs, ys).astype(np.float32)


def _add_drum_hit(stereo: np.ndarray, at_sec: float, freq_start: float = 95.0, freq_end: float = 36.0, gain: float = 0.45, pan: float = 0.0) -> None:
    dur = 0.85
    start = int(at_sec * SR)
    n = int(dur * SR)
    if start >= len(stereo) or start + n <= 0:
        return
    t = np.arange(n, dtype=np.float32) / SR
    pitch = freq_end + (freq_start - freq_end) * np.exp(-t * 14.0)
    phase = 2.0 * np.pi * np.cumsum(pitch) / SR
    body = np.sin(phase) * np.exp(-t * 4.2)
    rng = np.random.default_rng(int(at_sec * 1000) + 17)
    slap = rng.normal(0.0, 1.0, n).astype(np.float32) * np.exp(-t * 38.0) * 0.35
    hit = _onepole_lowpass(body + slap, 520.0) * gain
    end = min(len(stereo), start + n)
    m = end - start
    lg = math.sqrt(0.5 * (1.0 - pan))
    rg = math.sqrt(0.5 * (1.0 + pan))
    stereo[start:end, 0] += hit[:m] * lg
    stereo[start:end, 1] += hit[:m] * rg


def _add_sword_clash(stereo: np.ndarray, at_sec: float, gain: float = 0.32, seed: int = 1, pan: float = 0.0) -> None:
    dur = 0.72
    start = int(at_sec * SR)
    n = int(dur * SR)
    if start >= len(stereo):
        return
    rng = np.random.default_rng(seed)
    t = np.arange(n, dtype=np.float32) / SR
    # Inharmonic metallic partials + sharp spark noise transient
    partials = [1420.0, 2180.0, 3110.0, 4430.0, 5870.0]
    ring = np.zeros(n, dtype=np.float32)
    for i, f in enumerate(partials):
        f_jit = f * float(rng.uniform(0.95, 1.05))
        ring += np.sin(2.0 * np.pi * f_jit * t) * np.exp(-t * (8.5 + i * 3.8)) * (0.28 / (i + 1) ** 0.55)
    spark = _bandpass(rng.normal(0.0, 1.0, n).astype(np.float32), 2200.0, 9500.0) * np.exp(-t * 28.0) * 0.55
    thud = np.sin(2.0 * np.pi * 85.0 * t) * np.exp(-t * 18.0) * 0.45
    sig = (ring + spark + thud) * gain
    end = min(len(stereo), start + n)
    m = end - start
    lg = math.sqrt(0.5 * (1.0 - pan))
    rg = math.sqrt(0.5 * (1.0 + pan))
    stereo[start:end, 0] += sig[:m] * lg
    stereo[start:end, 1] += sig[:m] * rg


def _add_ney_phrase(stereo: np.ndarray, at_sec: float, freq: float, dur: float, gain: float = 0.075, pan: float = 0.12) -> None:
    """Breathtaking soft Persian ney-like flute harmonic tone for elegy & dawn."""
    start = int(at_sec * SR)
    n = int(dur * SR)
    if start >= len(stereo):
        return
    t = np.arange(n, dtype=np.float32) / SR
    vib = 1.0 + 0.008 * np.sin(2.0 * np.pi * 4.8 * t) * np.clip(t / 0.8, 0.0, 1.0)
    phase = 2.0 * np.pi * np.cumsum(np.full(n, freq, dtype=np.float32) * vib) / SR
    tone = 0.72 * np.sin(phase) + 0.22 * np.sin(2.0 * phase) + 0.06 * np.sin(3.0 * phase)
    rng = np.random.default_rng(int(freq * 10) + int(at_sec * 100))
    breath = _bandpass(rng.normal(0.0, 1.0, n).astype(np.float32), freq * 0.8, freq * 2.4) * 0.18
    env = np.sin(np.pi * np.clip(t / dur, 0.0, 1.0)) ** 1.25
    sig = (tone + breath) * env * gain
    end = min(len(stereo), start + n)
    m = end - start
    lg = math.sqrt(0.5 * (1.0 - pan))
    rg = math.sqrt(0.5 * (1.0 + pan))
    stereo[start:end, 0] += sig[:m] * lg
    stereo[start:end, 1] += sig[:m] * rg


def _load_voice_envelope(voice_wav: Path, n_samples: int) -> np.ndarray:
    """Compute a smooth ducking envelope (1.0 = no voice, 0.34 = voice active)."""
    ffmpeg = get_ffmpeg_exe()
    cmd = [
        ffmpeg,
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(voice_wav),
        "-f",
        "f32le",
        "-acodec",
        "pcm_f32le",
        "-ac",
        "1",
        "-ar",
        str(SR),
        "pipe:1",
    ]
    res = subprocess.run(cmd, capture_output=True, check=False)
    if res.returncode != 0 or not res.stdout:
        return np.ones(n_samples, dtype=np.float32)
    v = np.frombuffer(res.stdout, dtype=np.float32)
    if len(v) < n_samples:
        v = np.pad(v, (0, n_samples - len(v)))
    else:
        v = v[:n_samples]
    # Fast block RMS envelope over 50ms windows
    win = int(SR * 0.05)
    n_blocks = n_samples // win
    rms = np.sqrt(np.mean(v[: n_blocks * win].reshape(n_blocks, win) ** 2, axis=1) + 1e-10)
    active = (rms > 0.018).astype(np.float32)
    # Dilate active region slightly (0.2s attack/release) and smooth
    kernel_len = 9
    kernel = np.hanning(kernel_len).astype(np.float32)
    kernel /= kernel.sum()
    smooth = np.convolve(active, kernel, mode="same")
    # Also ensure strong dips stay smooth
    block_gain = 1.0 - 0.62 * np.clip(smooth * 1.35, 0.0, 1.0)
    centers = np.arange(n_blocks, dtype=np.float32) * win + (win * 0.5)
    return np.interp(np.arange(n_samples, dtype=np.float32), centers, block_gain).astype(np.float32)


def synthesize_score(
    duration_sec: float = PLANNED_DURATION_SEC,
    out_wav: Path = SCORE_WAV,
    voice_wav: Path | None = None,
) -> Path:
    ensure_dirs()
    n = int(round(duration_sec * SR))
    t = np.arange(n, dtype=np.float32) / SR
    rng = np.random.default_rng(20261215)
    stereo = np.zeros((n, 2), dtype=np.float32)

    # 1) Deep mythic Persian drone (D1/D2/A2/Eb2 hint of Dastgah-e Homayoun/Shur tension)
    drone_l = np.zeros(n, dtype=np.float32)
    drone_r = np.zeros(n, dtype=np.float32)
    freqs_base = [
        (36.71, 0.24, -0.10),  # D1 sub
        (73.42, 0.28, -0.22),  # D2
        (110.00, 0.16, 0.25),  # A2 fifth
        (146.83, 0.11, -0.35), # D3
    ]
    for f0, g, pan in freqs_base:
        det = 1.0 + 0.003 * np.sin(2.0 * np.pi * (0.11 + f0 * 0.0002) * t)
        ph_l = 2.0 * np.pi * np.cumsum(f0 * det) / SR
        ph_r = 2.0 * np.pi * np.cumsum(f0 * (2.0 - det) * 1.0018) / SR
        wl = (0.72 * np.sin(ph_l) + 0.20 * np.sin(2 * ph_l) + 0.08 * np.sin(3 * ph_l)) * g
        wr = (0.72 * np.sin(ph_r) + 0.20 * np.sin(2 * ph_r) + 0.08 * np.sin(3 * ph_r)) * g
        drone_l += wl * math.sqrt(0.5 * (1.0 - pan))
        drone_r += wr * math.sqrt(0.5 * (1.0 + pan))

    # Add dark minor-2nd / Phrygian tension pad (Eb3 & F#3/F3) during Scene 4 & 6
    tension_env = _envelope_curve(t, [(0, 0.0), (26, 0.0), (30, 0.45), (37, 0.30), (47, 0.22), (50, 0.55), (62, 0.35), (68, 0.15), (88, 0.0)])
    eb3 = np.sin(2.0 * np.pi * 155.56 * t) * 0.11 * tension_env
    f3 = np.sin(2.0 * np.pi * 174.61 * t) * 0.08 * tension_env
    # Rising heroic D-major/open-fifth glow in Scene 1-2 dawn and Scene 8 oath
    dawn_env = _envelope_curve(t, [(0, 0.18), (6, 0.55), (16, 0.48), (26, 0.32), (29, 0.05), (71, 0.05), (77, 0.58), (83, 0.72), (87.8, 0.0)])
    a3 = np.sin(2.0 * np.pi * 220.00 * t + 0.2 * np.sin(2 * np.pi * 3.5 * t)) * 0.12 * dawn_env
    d4 = np.sin(2.0 * np.pi * 293.66 * t) * 0.07 * dawn_env

    drone_env = _envelope_curve(t, [(0, 0.0), (1.2, 0.55), (7, 0.78), (27, 0.65), (36, 0.90), (48, 0.95), (61, 1.0), (63, 0.52), (72, 0.46), (82, 0.82), (87.2, 0.0)])
    stereo[:, 0] += _onepole_lowpass(drone_l + eb3 + a3, 680.0) * drone_env
    stereo[:, 1] += _onepole_lowpass(drone_r + f3 + d4, 680.0) * drone_env

    # 2) Ney-like ancient Persian melodic motifs (dawn, grief, oath)
    _add_ney_phrase(stereo, 1.6, 293.66, 4.6, gain=0.065, pan=-0.18)  # D4 dawn
    _add_ney_phrase(stereo, 8.2, 329.63, 4.0, gain=0.060, pan=0.15)   # E4
    _add_ney_phrase(stereo, 12.6, 311.13, 3.8, gain=0.055, pan=-0.1)  # Eb4 Shur/Hijaz shade
    _add_ney_phrase(stereo, 63.6, 293.66, 3.8, gain=0.075, pan=0.0)   # Grief D4
    _add_ney_phrase(stereo, 67.6, 261.63, 4.0, gain=0.070, pan=-0.15) # C4 falling
    _add_ney_phrase(stereo, 77.2, 293.66, 2.6, gain=0.065, pan=0.12)  # Oath rising D4
    _add_ney_phrase(stereo, 79.8, 369.99, 2.4, gain=0.058, pan=-0.12) # F#4 hopeful third

    # 3) Epic frame drum / taiko scoring arc
    # Gentle opening heartbeat (Scenes 1–3)
    for beat in (2.2, 5.2, 8.0, 10.6, 13.2, 15.8, 18.6, 21.0, 23.4, 25.4):
        _add_drum_hit(stereo, beat, 82.0, 38.0, gain=0.20, pan=0.0)
    # Slow menacing dread pulses (Scenes 4–5)
    for beat in (28.0, 31.2, 34.4, 38.2, 41.8, 45.4):
        _add_drum_hit(stereo, beat, 72.0, 32.0, gain=0.28, pan=-0.08)
    # Driving battle percussion (Scene 6: 48–62s)
    t_b = 48.0
    step = 0
    while t_b < 61.6:
        strong = (step % 4 == 0)
        _add_drum_hit(stereo, t_b, 105.0 if strong else 128.0, 35.0 if strong else 48.0, gain=0.46 if strong else 0.28, pan=-0.22 if step % 2 == 0 else 0.22)
        t_b += 0.48 if step % 2 == 0 else 0.36
        step += 1
    # Single tragic low boom at transition to grief (62s), then silence for mournful wind
    _add_drum_hit(stereo, 62.05, 68.0, 28.0, gain=0.52, pan=0.0)
    # Rising resolve hits (Scene 8 oath + end card signature)
    for beat, g in ((72.8, 0.26), (76.2, 0.34), (79.4, 0.40), (82.05, 0.56)):
        _add_drum_hit(stereo, beat, 92.0, 34.0, gain=g, pan=0.0)

    # 4) High Alborz mountain wind SFX (continuous stereo texture)
    wind_raw_l = rng.normal(0.0, 1.0, n).astype(np.float32)
    wind_raw_r = rng.normal(0.0, 1.0, n).astype(np.float32)
    wind_l = _bandpass(wind_raw_l, 180.0, 920.0)
    wind_r = _bandpass(wind_raw_r, 210.0, 980.0)
    gust = 0.65 + 0.35 * np.sin(2.0 * np.pi * 0.14 * t + 0.6 * np.sin(2.0 * np.pi * 0.05 * t))
    wind_env = _envelope_curve(t, [(0, 0.0), (1.0, 0.10), (7, 0.14), (27, 0.18), (37, 0.11), (48, 0.22), (62, 0.20), (72, 0.17), (82, 0.08), (87.5, 0.0)])
    stereo[:, 0] += wind_l * gust * wind_env
    stereo[:, 1] += wind_r * gust * wind_env

    # 5) Sword clashes & spark bursts inside Scene 6 battle (48–62s)
    for i, (ts, g, pan) in enumerate([(53.15, 0.36, -0.25), (54.85, 0.28, 0.20), (56.40, 0.38, -0.10), (58.75, 0.34, 0.28), (60.35, 0.40, -0.15)]):
        _add_sword_clash(stereo, ts, gain=g, seed=500 + i, pan=pan)

    # 6) Subtle warm watchfire crackle entering Scene 8 (76–82.5s)
    fire_start = int(76.0 * SR)
    fire_end = min(n, int(82.5 * SR))
    fire_n = fire_end - fire_start
    if fire_n > 0:
        crackle = np.zeros(fire_n, dtype=np.float32)
        pop_positions = rng.integers(0, fire_n - 800, size=65)
        for pos in pop_positions:
            plen = int(rng.integers(120, 650))
            crackle[pos : pos + plen] += rng.normal(0.0, 0.5, plen).astype(np.float32) * np.exp(-np.linspace(0, 7, plen))
        crackle = _bandpass(crackle, 900.0, 5200.0) * 0.085
        f_env = np.sin(np.pi * np.linspace(0.0, 1.0, fire_n)).astype(np.float32)
        stereo[fire_start:fire_end, 0] += crackle * f_env * 0.9
        stereo[fire_start:fire_end, 1] += np.roll(crackle, 90) * f_env * 1.0

    # Gentle music-bed ducking under Persian narration/dialogue
    if voice_wav and voice_wav.exists():
        duck = _load_voice_envelope(voice_wav, n)
        stereo[:, 0] *= duck
        stereo[:, 1] *= duck

    # Master fade-in/fade-out and soft peak limit
    fade_in = int(0.6 * SR)
    fade_out = int(1.6 * SR)
    stereo[:fade_in] *= np.linspace(0.0, 1.0, fade_in, dtype=np.float32)[:, None]
    stereo[-fade_out:] *= np.linspace(1.0, 0.0, fade_out, dtype=np.float32)[:, None]
    stereo = np.tanh(stereo * 1.15) * 0.88

    out_wav.parent.mkdir(parents=True, exist_ok=True)
    pcm16 = (np.clip(stereo, -0.99, 0.99) * 32767.0).astype("<i2")
    with wave.open(str(out_wav), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm16.tobytes())

    rms = float(np.sqrt(np.mean(stereo ** 2)))
    peak = float(np.max(np.abs(stereo)))
    print(f"[build_score] Wrote {out_wav} ({duration_sec:.1f}s, stereo 48kHz, rms={rms:.4f}, peak={peak:.4f})")
    return out_wav


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--duration", type=float, default=PLANNED_DURATION_SEC)
    parser.add_argument("--voice-wav", type=Path, default=None)
    parser.add_argument("--out", type=Path, default=SCORE_WAV)
    args = parser.parse_args()
    synthesize_score(duration_sec=args.duration, out_wav=args.out, voice_wav=args.voice_wav)


if __name__ == "__main__":
    main()
