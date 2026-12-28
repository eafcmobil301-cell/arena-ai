"""Original, copyright-safe music synthesis for Simorgh Studio."""

from __future__ import annotations

import json
import math
import wave
from pathlib import Path

import numpy as np

MOODS = {
    "energy": {"bpm": 122, "root": 45, "scale": [0, 3, 5, 7, 10], "title": "پالس"},
    "calm": {"bpm": 78, "root": 48, "scale": [0, 4, 7, 11, 14], "title": "آرامش"},
    "epic": {"bpm": 102, "root": 43, "scale": [0, 3, 5, 7, 10], "title": "حماسه"},
    "ambient": {"bpm": 68, "root": 41, "scale": [0, 5, 7, 12, 14], "title": "فضا"},
}


def _midi(note: float) -> float:
    return 440.0 * (2.0 ** ((note - 69.0) / 12.0))


def _adsr(length: int, sample_rate: int, attack: float = 0.02, release: float = 0.2) -> np.ndarray:
    envelope = np.ones(length, dtype=np.float32)
    attack_count = min(length, int(attack * sample_rate))
    release_count = min(length, int(release * sample_rate))
    if attack_count > 0:
        envelope[:attack_count] = np.linspace(0, 1, attack_count)
    if release_count > 0:
        envelope[-release_count:] = np.linspace(1, 0, release_count)
    return envelope


def generate_music(
    output_path: Path,
    *,
    mood: str = "energy",
    duration: float = 30.0,
    seed: int = 7,
) -> dict:
    """Synthesize an original loop-like track; no samples or copyrighted audio."""
    mood = mood if mood in MOODS else "energy"
    preset = MOODS[mood]
    bpm = int(preset["bpm"])
    root = int(preset["root"])
    scale = list(preset["scale"])
    duration = min(90.0, max(4.0, float(duration)))
    sample_rate = 44100
    count = int(duration * sample_rate)
    t = np.arange(count, dtype=np.float32) / sample_rate
    beat = 60.0 / bpm
    bar = beat * 4
    rng = np.random.default_rng(seed + bpm)

    mix = np.zeros(count, dtype=np.float32)
    bass = np.zeros(count, dtype=np.float32)
    pad = np.zeros(count, dtype=np.float32)
    lead = np.zeros(count, dtype=np.float32)
    drums = np.zeros(count, dtype=np.float32)

    # Four-chord progression, voiced differently per mood.
    progressions = {
        "energy": [0, 5, 3, 4],
        "calm": [0, 3, 4, 2],
        "epic": [0, 4, 5, 3],
        "ambient": [0, 2, 4, 1],
    }
    progression = progressions[mood]
    bar_count = int(math.ceil(duration / bar))
    for bar_index in range(bar_count):
        start = bar_index * bar
        degree = progression[bar_index % len(progression)]
        chord_root = root + scale[degree % len(scale)]
        intervals = [0, 2, 4] if mood != "calm" else [0, 2, 4, 6]
        for interval in intervals:
            note = chord_root + 12 + scale[(degree + interval) % len(scale)]
            start_i = int(start * sample_rate)
            end_i = min(count, int((start + bar * 1.04) * sample_rate))
            if start_i >= count:
                break
            length = end_i - start_i
            local_t = np.arange(length, dtype=np.float32) / sample_rate
            env = _adsr(length, sample_rate, attack=0.08 if mood in {"calm", "ambient"} else 0.025, release=0.45)
            freq = _midi(note)
            voice = (
                np.sin(2 * np.pi * freq * local_t)
                + 0.25 * np.sin(2 * np.pi * freq * 2 * local_t)
                + 0.10 * np.sin(2 * np.pi * freq * 3 * local_t)
            )
            pad[start_i:end_i] += voice * env * (0.026 if mood in {"calm", "ambient"} else 0.021)

        # Bass on beats one and three.
        for beat_index in (0, 2):
            start_i = int((start + beat_index * beat) * sample_rate)
            end_i = min(count, start_i + int(beat * 0.85 * sample_rate))
            if start_i >= count:
                continue
            length = end_i - start_i
            local_t = np.arange(length, dtype=np.float32) / sample_rate
            freq = _midi(chord_root - 12)
            env = _adsr(length, sample_rate, attack=0.008, release=0.10)
            bass[start_i:end_i] += np.sin(2 * np.pi * freq * local_t) * env * 0.12

        # Arpeggio / lead pattern.
        steps = 8 if mood in {"energy", "epic"} else 4
        for step in range(steps):
            start_i = int((start + step * bar / steps) * sample_rate)
            end_i = min(count, start_i + int((bar / steps) * 0.78 * sample_rate))
            if start_i >= count:
                continue
            length = end_i - start_i
            local_t = np.arange(length, dtype=np.float32) / sample_rate
            degree_index = (step + bar_index) % len(scale)
            note = chord_root + 24 + scale[degree_index]
            env = _adsr(length, sample_rate, attack=0.005, release=0.08)
            freq = _midi(note)
            lead[start_i:end_i] += (
                np.sin(2 * np.pi * freq * local_t) + 0.18 * np.sin(2 * np.pi * freq * 2.01 * local_t)
            ) * env * (0.020 if mood != "ambient" else 0.014)

        # Drums: synthesized kick, noise hats and a soft snare.
        for beat_index in range(4):
            beat_start = start + beat_index * beat
            start_i = int(beat_start * sample_rate)
            if start_i >= count:
                continue
            kick_len = min(count - start_i, int(0.20 * sample_rate))
            kt = np.arange(kick_len, dtype=np.float32) / sample_rate
            kick_freq = 105 * np.exp(-kt * 18) + 42
            kick = np.sin(2 * np.pi * kick_freq * kt) * np.exp(-kt * 18) * 0.20
            if mood not in {"ambient", "calm"} or beat_index == 0:
                drums[start_i : start_i + kick_len] += kick
            if beat_index in (1, 3) and mood in {"energy", "epic"}:
                snare_len = min(count - start_i, int(0.15 * sample_rate))
                noise = rng.normal(0, 1, snare_len).astype(np.float32)
                drums[start_i : start_i + snare_len] += noise * np.exp(-np.arange(snare_len) / (sample_rate * 0.045)) * 0.035
            for half in (0, 1):
                hat_start = start_i + int(half * beat * 0.5 * sample_rate)
                if hat_start >= count:
                    continue
                hat_len = min(count - hat_start, int(0.035 * sample_rate))
                noise = rng.normal(0, 1, hat_len).astype(np.float32)
                drums[hat_start : hat_start + hat_len] += noise * np.exp(-np.arange(hat_len) / (sample_rate * 0.008)) * 0.012

    mix = bass + pad + lead + drums
    # Gentle stereo width using short delays.
    left = mix + np.roll(lead, 173) * 0.18 + np.roll(pad, 61) * 0.12
    right = mix + np.roll(lead, 251) * 0.16 + np.roll(pad, 109) * 0.12
    stereo = np.stack([left, right], axis=1)
    fade = np.minimum(1.0, t / 0.35) * np.minimum(1.0, np.maximum(0.0, duration - t) / 0.8)
    stereo *= fade[:, None]
    peak = float(np.max(np.abs(stereo))) or 1.0
    stereo = stereo / peak * 0.82
    pcm = (np.clip(stereo, -1, 1) * 32767).astype("<i2")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(output_path), "wb") as handle:
        handle.setnchannels(2)
        handle.setsampwidth(2)
        handle.setframerate(sample_rate)
        handle.writeframes(pcm.tobytes())
    return {
        "path": str(output_path),
        "mood": mood,
        "title": preset["title"],
        "bpm": bpm,
        "duration": round(duration, 3),
        "sample_rate": sample_rate,
        "license": "original-generated",
    }


def seed_music_library(directory: Path, duration: float = 30.0) -> list[dict]:
    directory.mkdir(parents=True, exist_ok=True)
    catalog_path = directory / "catalog.json"
    existing = []
    if catalog_path.exists():
        try:
            existing = json.loads(catalog_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            existing = []
    by_mood = {item.get("mood"): item for item in existing}
    catalog: list[dict] = []
    for index, mood in enumerate(MOODS):
        filename = f"simorgh-{mood}.wav"
        path = directory / filename
        if not path.exists():
            generate_music(path, mood=mood, duration=duration, seed=11 + index)
        item = {
            "id": f"simorgh-{mood}",
            "title": MOODS[mood]["title"],
            "mood": mood,
            "bpm": MOODS[mood]["bpm"],
            "duration": duration,
            "path": str(path),
            "tags": {
                "energy": ["پرانرژی", "شاد", "ریتمیک", "energy", "upbeat", "dance"],
                "calm": ["آرام", "ریلکس", "calm", "relax", "soft"],
                "epic": ["حماسی", "سینمایی", "epic", "cinematic", "trailer"],
                "ambient": ["فضا", "مدیتیشن", "ambient", "space", "chill"],
            }[mood],
            "license": "original-generated",
        }
        catalog.append(item)
    catalog_path.write_text(json.dumps(catalog, ensure_ascii=False, indent=2), encoding="utf-8")
    return catalog
