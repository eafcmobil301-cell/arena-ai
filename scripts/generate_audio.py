#!/usr/bin/env python3
"""Generate free Persian narration and character dialogues via edge-tts (no API key).

Falls back cleanly with narration_status='unavailable' if the network/service blocks TTS,
so music, SFX, and Persian RTL subtitles still remain usable.
"""

from __future__ import annotations

import asyncio
import json
import subprocess
from pathlib import Path
from typing import Any

from common import (
    AUDIO_DIR,
    SHOTLIST_PATH,
    SRT_PATH,
    ensure_dirs,
    get_ffmpeg_exe,
    load_json,
    probe_media,
    redact_secrets,
    save_json,
)

VOICE_PROFILES: dict[str, dict[str, str]] = {
    "narrator": {"voice": "fa-IR-FaridNeural", "rate": "-8%", "pitch": "-6Hz"},
    "keyumars": {"voice": "fa-IR-FaridNeural", "rate": "-14%", "pitch": "-14Hz"},
    "siyamak": {"voice": "fa-IR-FaridNeural", "rate": "-2%", "pitch": "+6Hz"},
    "hushang": {"voice": "fa-IR-FaridNeural", "rate": "-5%", "pitch": "+14Hz"},
}

MANIFEST_PATH = AUDIO_DIR / "narration_manifest.json"
VOICE_TRACK_WAV = AUDIO_DIR / "voice_track.wav"


async def _synth_one(text: str, profile: dict[str, str], out_mp3: Path) -> None:
    import edge_tts

    comm = edge_tts.Communicate(
        text=text,
        voice=profile["voice"],
        rate=profile["rate"],
        pitch=profile["pitch"],
    )
    await comm.save(str(out_mp3))


def _mp3_to_trimmed_wav(src_mp3: Path, dst_wav: Path, target_slot_sec: float | None = None) -> float:
    ffmpeg = get_ffmpeg_exe()
    # Cleanly resample to 48kHz stereo WAV and gently tighten only if clip overflows slot
    info = probe_media(src_mp3)
    raw_dur = float(info.get("duration") or 0.0)
    filters = ["aresample=48000", "aformat=sample_fmts=fltp:channel_layouts=mono"]
    if target_slot_sec and raw_dur > target_slot_sec * 1.03:
        speed = min(1.28, raw_dur / target_slot_sec)
        filters.append(f"atempo={speed:.4f}")
    cmd = [
        ffmpeg,
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(src_mp3),
        "-af",
        ",".join(filters),
        str(dst_wav),
    ]
    subprocess.run(cmd, check=True)
    return float(probe_media(dst_wav).get("duration") or 0.0)


def build_voice_track(total_duration_sec: float, cues_meta: list[dict[str, Any]], out_wav: Path) -> None:
    """Assemble all synthesized Persian cue WAVs onto one 48kHz mono timeline track."""
    import wave

    import numpy as np

    sr = 48000
    n_samples = int(round(total_duration_sec * sr))
    mix = np.zeros(n_samples, dtype=np.float32)

    for cue in cues_meta:
        wav_path = cue.get("wav_path")
        if not wav_path or not Path(wav_path).exists():
            continue
        ffmpeg = get_ffmpeg_exe()
        cmd = [
            ffmpeg,
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(wav_path),
            "-f",
            "f32le",
            "-acodec",
            "pcm_f32le",
            "-ac",
            "1",
            "-ar",
            str(sr),
            "pipe:1",
        ]
        res = subprocess.run(cmd, capture_output=True, check=True)
        samples = np.frombuffer(res.stdout, dtype=np.float32)
        if len(samples) == 0:
            continue
        # Peak-normalize individual voice cue gently to ~0.82
        peak = float(np.max(np.abs(samples)))
        if peak > 1e-4:
            samples = samples * (0.82 / peak)
        start_idx = max(0, int(round(float(cue["start_sec"]) * sr)))
        end_idx = min(n_samples, start_idx + len(samples))
        if end_idx > start_idx:
            mix[start_idx:end_idx] += samples[: end_idx - start_idx]

    mix = np.clip(mix, -0.98, 0.98)
    pcm16 = (mix * 32767.0).astype("<i2")
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(out_wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm16.tobytes())


async def generate_all_cues() -> dict[str, Any]:
    ensure_dirs()
    shotlist = load_json(SHOTLIST_PATH)
    if not shotlist:
        raise FileNotFoundError(f"Shotlist not found: {SHOTLIST_PATH}")
    cues = shotlist.get("audio_cues") or []
    total_dur = float(shotlist.get("planned_total_duration_sec", 88.0))

    cues_meta: list[dict[str, Any]] = []
    ok_count = 0
    errors: list[str] = []

    for cue in cues:
        cid = cue["id"]
        speaker = cue["speaker"]
        profile = VOICE_PROFILES.get(speaker, VOICE_PROFILES["narrator"])
        slot = max(1.0, float(cue["end_sec"]) - float(cue["start_sec"]))
        mp3_path = AUDIO_DIR / f"{cid}_{speaker}.mp3"
        wav_path = AUDIO_DIR / f"{cid}_{speaker}.wav"

        meta = {
            "id": cid,
            "scene": cue["scene"],
            "speaker": speaker,
            "start_sec": cue["start_sec"],
            "end_sec": cue["end_sec"],
            "subtitle_text": cue["subtitle_text"],
            "voice": profile["voice"],
            "status": "pending",
            "wav_path": None,
            "actual_duration_sec": 0.0,
        }
        try:
            # Reuse cached mp3 if valid
            if not (mp3_path.exists() and mp3_path.stat().st_size > 200):
                await _synth_one(cue["tts_text"], profile, mp3_path)
            dur = _mp3_to_trimmed_wav(mp3_path, wav_path, target_slot_sec=slot)
            if dur <= 0.1:
                raise RuntimeError("synthesized audio duration <= 0.1s")
            meta["status"] = "succeeded"
            meta["wav_path"] = str(wav_path)
            meta["actual_duration_sec"] = round(dur, 3)
            # Adjust end_sec tightly inside SRT without colliding with next cue
            ok_count += 1
            print(f"[generate_audio] OK {cid} ({speaker}, {profile['voice']}): {dur:.2f}s (slot {slot:.2f}s)")
        except Exception as exc:
            err = redact_secrets(str(exc))
            meta["status"] = "failed"
            meta["error"] = err[:300]
            errors.append(f"{cid}: {err[:180]}")
            print(f"[generate_audio] FAIL {cid}: {err[:220]}")
        cues_meta.append(meta)

    if ok_count == len(cues) and ok_count > 0:
        status = "complete"
    elif ok_count > 0:
        status = "partial"
    else:
        status = "unavailable"

    if ok_count > 0:
        build_voice_track(total_dur, cues_meta, VOICE_TRACK_WAV)
        # Update SRT cue ends gently when actual voice finishes slightly before/after slot
        from build_screenplay_and_shotlist import write_srt

        synced_cues = []
        for idx, meta in enumerate(cues_meta):
            next_start = cues_meta[idx + 1]["start_sec"] - 0.15 if idx + 1 < len(cues_meta) else total_dur - 6.1
            end_sec = meta["end_sec"]
            if meta["status"] == "succeeded":
                end_sec = min(next_start, max(meta["start_sec"] + 1.2, meta["start_sec"] + meta["actual_duration_sec"] + 0.15))
            synced_cues.append({**meta, "end_sec": round(end_sec, 3)})
        write_srt(synced_cues, SRT_PATH)

    manifest = {
        "provider": "edge-tts (free, no API key)",
        "status": status,
        "succeeded_count": ok_count,
        "total_cues": len(cues),
        "voice_track_wav": str(VOICE_TRACK_WAV) if ok_count > 0 else None,
        "errors": errors,
        "cues": cues_meta,
    }
    save_json(MANIFEST_PATH, manifest)
    return manifest


def main() -> None:
    manifest = asyncio.run(generate_all_cues())
    print(json.dumps({k: v for k, v in manifest.items() if k != "cues"}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
