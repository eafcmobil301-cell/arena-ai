#!/usr/bin/env python3
"""Score + SFX bed for the 2.5D cinematic cut.

Reuses the DSP helpers of ``build_score.py`` but lays the musical events on the
*actual* render timeline (``state/cinematic_render_plan.json``) instead of the
fixed 88-second shotlist, so the cut picture and the cut sound agree.

100% numpy synthesis — no samples, no copyright, no API keys.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import wave
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))

from build_score import (  # noqa: E402
    SR,
    _add_drum_hit,
    _add_ney_phrase,
    _add_sword_clash,
    _bandpass,
    _envelope_curve,
    _onepole_lowpass,
)

ROOT = Path(__file__).resolve().parent.parent


def build(plan_path: Path, out: Path) -> Path:
    plan = json.loads(plan_path.read_text(encoding="utf-8"))
    total = float(plan["total_duration_sec"])
    n = int(round(total * SR))
    t = np.arange(n, dtype=np.float32) / SR
    rng = np.random.default_rng(20261215)
    stereo = np.zeros((n, 2), dtype=np.float32)

    scenes = {s["id"]: s for s in plan["scenes"]}
    sc1 = scenes["SC1"]["final_start_sec"]
    sc2 = scenes["SC2"]["final_start_sec"]
    sc3 = scenes["SC3"]["final_start_sec"]
    sc4 = scenes["SC4"]["final_start_sec"]
    sc5 = scenes["SC5"]["final_start_sec"]
    sc6 = scenes["SC6"]["final_start_sec"]
    sc7 = scenes["SC7"]["final_start_sec"]
    sc8 = scenes["SC8"]["final_start_sec"]
    sc9 = scenes["SC9"]["final_start_sec"]
    sc6_end = scenes["SC6"]["final_end_sec"]
    sc8_end = scenes["SC8"]["final_end_sec"]

    # 1) mythic drone (Dastgah-e Shur / Homayoun colouring)
    drone_l = np.zeros(n, dtype=np.float32)
    drone_r = np.zeros(n, dtype=np.float32)
    for f0, gain, pan in (
        (36.71, 0.26, -0.10),
        (73.42, 0.29, -0.22),
        (110.00, 0.17, 0.25),
        (146.83, 0.11, -0.35),
    ):
        det = 1.0 + 0.003 * np.sin(2.0 * np.pi * (0.11 + f0 * 0.0002) * t)
        ph_l = 2.0 * np.pi * np.cumsum(f0 * det) / SR
        ph_r = 2.0 * np.pi * np.cumsum(f0 * (2.0 - det) * 1.0018) / SR
        wl = (0.72 * np.sin(ph_l) + 0.20 * np.sin(2 * ph_l) + 0.08 * np.sin(3 * ph_l)) * gain
        wr = (0.72 * np.sin(ph_r) + 0.20 * np.sin(2 * ph_r) + 0.08 * np.sin(3 * ph_r)) * gain
        drone_l += wl * math.sqrt(0.5 * (1.0 - pan))
        drone_r += wr * math.sqrt(0.5 * (1.0 + pan))

    tension_env = _envelope_curve(
        t,
        [
            (0, 0.0),
            (max(0.0, sc4 - 2), 0.0),
            (sc4 + 3, 0.42),
            (sc4 + 10, 0.28),
            (sc5, 0.24),
            (sc6 + 2, 0.55),
            (sc6_end, 0.34),
            (sc7 + 6, 0.14),
            (total, 0.0),
        ],
    )
    eb3 = np.sin(2.0 * np.pi * 155.56 * t) * 0.11 * tension_env
    f3 = np.sin(2.0 * np.pi * 174.61 * t) * 0.08 * tension_env

    dawn_env = _envelope_curve(
        t,
        [
            (0, 0.16),
            (sc1 + 4, 0.52),
            (sc3, 0.46),
            (sc4, 0.20),
            (sc5, 0.10),
            (sc7, 0.06),
            (sc8, 0.30),
            (sc9 - 1, 0.72),
            (total - 1.0, 0.0),
        ],
    )
    a3 = np.sin(2.0 * np.pi * 220.00 * t + 0.2 * np.sin(2 * np.pi * 3.5 * t)) * 0.12 * dawn_env
    d4 = np.sin(2.0 * np.pi * 293.66 * t) * 0.07 * dawn_env

    drone_env = _envelope_curve(
        t,
        [
            (0, 0.0),
            (1.4, 0.55),
            (sc2, 0.76),
            (sc4, 0.66),
            (sc6, 0.95),
            (sc6_end, 0.98),
            (sc7 + 1.5, 0.48),
            (sc8, 0.50),
            (sc9, 0.88),
            (total - 1.2, 0.0),
        ],
    )
    stereo[:, 0] += _onepole_lowpass(drone_l + eb3 + a3, 680.0) * drone_env
    stereo[:, 1] += _onepole_lowpass(drone_r + f3 + d4, 680.0) * drone_env

    # 2) ney-like motifs marking each scene change
    for at, freq, dur, gain, pan in (
        (sc1 + 2.0, 293.66, 5.0, 0.062, -0.18),
        (sc2 + 1.5, 329.63, 4.2, 0.058, 0.15),
        (sc3 + 2.0, 261.63, 4.0, 0.052, -0.10),
        (sc4 + 2.0, 155.56, 4.6, 0.050, 0.10),
        (sc5 + 2.2, 311.13, 4.2, 0.056, -0.12),
        (sc6 + 2.0, 123.47, 3.6, 0.050, 0.18),
        (sc7 + 1.8, 293.66, 4.4, 0.070, 0.0),
        (sc7 + 6.0, 261.63, 3.6, 0.062, -0.15),
        (sc8 + 2.0, 293.66, 3.2, 0.064, 0.12),
        (sc8 + 5.6, 369.99, 3.0, 0.058, -0.12),
        (sc9 + 1.2, 293.66, 3.4, 0.048, 0.0),
    ):
        if at + dur < total:
            _add_ney_phrase(stereo, at, freq, dur, gain=gain, pan=pan)

    # 3) percussion arc
    beat = sc1 + 2.2
    while beat < sc4 - 1.0:  # calm heartbeat
        _add_drum_hit(stereo, beat, 82.0, 38.0, gain=0.17, pan=0.0)
        beat += 2.9
    beat = sc4 + 0.8
    while beat < sc6 - 0.6:  # dread pulses
        _add_drum_hit(stereo, beat, 72.0, 32.0, gain=0.27, pan=-0.08)
        beat += 3.3
    beat = sc6 + 0.6  # battle
    step = 0
    while beat < sc6_end - 0.4:
        strong = step % 4 == 0
        _add_drum_hit(
            stereo,
            beat,
            105.0 if strong else 128.0,
            35.0 if strong else 48.0,
            gain=0.44 if strong else 0.26,
            pan=-0.22 if step % 2 == 0 else 0.22,
        )
        beat += 0.50 if step % 2 == 0 else 0.37
        step += 1
    _add_drum_hit(stereo, sc7 + 0.10, 66.0, 28.0, gain=0.50, pan=0.0)  # tragic boom
    for at, g in ((sc8 + 0.6, 0.24), (sc8 + 3.6, 0.32), (sc8 + 6.4, 0.36), (sc9 + 0.9, 0.52)):
        if at < total - 0.5:
            _add_drum_hit(stereo, at, 92.0, 34.0, gain=g, pan=0.0)

    # 4) mountain wind
    wind_l = _bandpass(rng.normal(0.0, 1.0, n).astype(np.float32), 180.0, 920.0)
    wind_r = _bandpass(rng.normal(0.0, 1.0, n).astype(np.float32), 210.0, 980.0)
    gust = 0.65 + 0.35 * np.sin(2.0 * np.pi * 0.14 * t + 0.6 * np.sin(2.0 * np.pi * 0.05 * t))
    wind_env = _envelope_curve(
        t,
        [(0, 0.0), (1.2, 0.10), (sc4, 0.15), (sc6, 0.23), (sc7, 0.17), (sc9, 0.10), (total - 1.0, 0.0)],
    )
    stereo[:, 0] += wind_l * gust * wind_env
    stereo[:, 1] += wind_r * gust * wind_env

    # 5) blade clashes inside the battle scene (non-graphic)
    span = max(1.0, sc6_end - sc6)
    for i, frac in enumerate((0.28, 0.42, 0.55, 0.70, 0.84)):
        at = sc6 + frac * span
        _add_sword_clash(stereo, at, gain=0.30, seed=500 + i, pan=-0.25 if i % 2 == 0 else 0.22)

    # 6) watchfire crackle in the oath scene
    f_start, f_end = int((sc8 + 0.4) * SR), int(min(n, (sc8_end + 0.5) * SR))
    if f_end - f_start > 4096:
        fn = f_end - f_start
        crackle = np.zeros(fn, dtype=np.float32)
        for pos in rng.integers(0, fn - 900, size=90):
            plen = int(rng.integers(120, 650))
            crackle[pos : pos + plen] += (
                rng.normal(0.0, 0.5, plen).astype(np.float32) * np.exp(-np.linspace(0, 7, plen))
            )
        crackle = _bandpass(crackle, 900.0, 5200.0) * 0.085
        env = np.sin(np.pi * np.linspace(0.0, 1.0, fn)).astype(np.float32)
        stereo[f_start:f_end, 0] += crackle * env * 0.9
        stereo[f_start:f_end, 1] += np.roll(crackle, 90) * env

    # 7) duck the bed under every narration cue
    duck = np.ones(n, dtype=np.float32)
    for cue in plan["cues"]:
        a = max(0, int((cue["final_start_sec"] - 0.35) * SR))
        b = min(n, int((cue["final_end_sec"] + 0.45) * SR))
        if b > a:
            duck[a:b] = np.minimum(duck[a:b], 0.46)
    win = int(0.35 * SR)
    kernel = np.hanning(win).astype(np.float32)
    kernel /= kernel.sum()
    duck = np.convolve(duck, kernel, mode="same").astype(np.float32)
    stereo[:, 0] *= duck
    stereo[:, 1] *= duck

    fade_in = int(0.8 * SR)
    fade_out = int(2.4 * SR)
    stereo[:fade_in] *= np.linspace(0.0, 1.0, fade_in, dtype=np.float32)[:, None]
    stereo[-fade_out:] *= np.linspace(1.0, 0.0, fade_out, dtype=np.float32)[:, None]
    stereo = np.tanh(stereo * 1.12) * 0.72

    out.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(out), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes((np.clip(stereo, -0.99, 0.99) * 32767.0).astype("<i2").tobytes())
    rms = float(np.sqrt(np.mean(stereo**2)))
    print(f"[score] {out}  {total:.1f}s  rms={rms:.4f}  peak={float(np.max(np.abs(stereo))):.3f}")
    return out


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--plan", type=Path, default=ROOT / "state" / "cinematic_render_plan.json")
    parser.add_argument("--out", type=Path, default=ROOT / "output" / "audio" / "cinematic_score.wav")
    args = parser.parse_args()
    build(args.plan, args.out)


if __name__ == "__main__":
    main()
