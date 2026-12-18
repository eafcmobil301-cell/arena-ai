#!/usr/bin/env python3
"""Assemble a single playable WIP preview MP4 from already-generated REAL T2V clips.

Strictly separate from the final episode (`VANGAR_Shahnameh_E01.mp4`):
- Output filename: `output/VANGAR_Shahnameh_E01_WIP_PREVIEW.mp4`
- Clearly labeled on-screen and on the end card as incomplete WIP preview (e.g. 2/16 shots).
- Uses ONLY real verified moving clips (no static slideshows or fake images).
- Makes ZERO Hugging Face ZeroGPU calls and does NOT modify shot statuses or auto_attempts.
"""

from __future__ import annotations

import asyncio
import json
import math
import subprocess
import wave
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from assemble_film import _escape_ffmpeg_path, build_ass_subtitles, normalize_shot_clip
from build_score import SR, _add_drum_hit, _add_ney_phrase, _bandpass, _envelope_curve, _load_voice_envelope, _onepole_lowpass
from common import (
    AUDIO_DIR,
    BRANDING_DIR,
    DEFAULT_FPS,
    EPISODE_LABEL_FA,
    EPISODE_TITLE_FA,
    FONTS_DIR,
    OUTPUT_DIR,
    ROOT_DIR,
    SHOTLIST_PATH,
    TMP_DIR,
    check_clip_has_motion,
    ensure_dirs,
    find_font,
    get_ffmpeg_exe,
    load_json,
    probe_media,
    redact_secrets,
)
from generate_audio import VOICE_PROFILES, _mp3_to_trimmed_wav, _synth_one, build_voice_track
from render_branding import (
    CREAM,
    GOLD,
    GOLD_BRIGHT,
    _draw_centered_text,
    _load_logo_rgba,
    render_corner_mark_overlay,
    render_opening_title_overlay,
    shape_fa,
)

PREVIEW_MP4 = OUTPUT_DIR / "VANGAR_Shahnameh_E01_WIP_PREVIEW.mp4"
PREVIEW_WIDTH = 1280
PREVIEW_HEIGHT = 720
PREVIEW_END_CARD_SEC = 5.0


def render_wip_badge_overlay(succeeded: int, total: int, width: int, height: int, out_path: Path) -> Path:
    """Clean top-left badge unmistakably labeling this video as an incomplete WIP preview."""
    canvas = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    font = ImageFont.truetype(str(find_font(bold=True)), size=max(16, int(height * 0.028)))
    label = shape_fa(f"پیش‌نمایش ناقص — {succeeded} از {total} شات واقعی")
    bbox = draw.textbbox((0, 0), label, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    pad_x, pad_y = 18, 10
    x0, y0 = int(width * 0.028), int(height * 0.036)
    x1, y1 = x0 + tw + pad_x * 2, y0 + th + pad_y * 2
    draw.rounded_rectangle((x0, y0, x1, y1), radius=10, fill=(11, 13, 16, 178), outline=(*GOLD, 195), width=2)
    draw.text((x0 + pad_x - bbox[0], y0 + pad_y - bbox[1]), label, font=font, fill=(*GOLD_BRIGHT, 250))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_path, "PNG")
    return out_path


def render_wip_end_card_video(
    succeeded: int,
    total: int,
    width: int = PREVIEW_WIDTH,
    height: int = PREVIEW_HEIGHT,
    fps: int = DEFAULT_FPS,
    duration_sec: float = PREVIEW_END_CARD_SEC,
    out_mp4: Path | None = None,
) -> Path:
    """Dark & gold end card clearly stating this is an incomplete preview, NOT the full episode."""
    out_mp4 = out_mp4 or (BRANDING_DIR / "wip_end_card.mp4")
    out_mp4.parent.mkdir(parents=True, exist_ok=True)

    yy, xx = np.mgrid[0:height, 0:width].astype(np.float32)
    rad = np.sqrt(((xx - width * 0.5) / (width * 0.55)) ** 2 + ((yy - height * 0.46) / (height * 0.65)) ** 2)
    glow = np.exp(-(rad ** 2) * 1.45)
    base_rgb = np.zeros((height, width, 3), dtype=np.uint8)
    base_rgb[:, :, 0] = np.clip(8.0 + 30.0 * glow, 0, 255).astype(np.uint8)
    base_rgb[:, :, 1] = np.clip(10.0 + 23.0 * glow, 0, 255).astype(np.uint8)
    base_rgb[:, :, 2] = np.clip(13.0 + 11.0 * glow, 0, 255).astype(np.uint8)

    cx = width // 2
    logo, _ = _load_logo_rgba(int(width * 0.22), int(height * 0.28))

    layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    if logo is not None:
        layer.alpha_composite(logo, (cx - logo.width // 2, int(height * 0.16)))
        y = int(height * 0.49)
    else:
        f_fb = ImageFont.truetype(str(find_font(extra_bold=True)), size=int(height * 0.088))
        _draw_centered_text(draw, cx, int(height * 0.24), "VANGAR", f_fb, (*GOLD_BRIGHT, 255), is_persian=False)
        div_w = int(width * 0.15)
        draw.line([(cx - div_w, int(height * 0.41)), (cx + div_w, int(height * 0.41))], fill=(*GOLD, 165), width=2)
        y = int(height * 0.48)

    f_main = ImageFont.truetype(str(find_font(extra_bold=True)), size=int(height * 0.056))
    f_sub = ImageFont.truetype(str(find_font(bold=True)), size=int(height * 0.038))
    f_note = ImageFont.truetype(str(find_font(bold=False)), size=int(height * 0.030))
    th1 = _draw_centered_text(draw, cx, y, f"پیش‌نمایش ناقص — {succeeded} از {total} شات واقعی", f_main, (*CREAM, 255), is_persian=True)
    y += th1 + int(height * 0.036)
    th2 = _draw_centered_text(draw, cx, y, "قسمت کامل هنوز تکمیل نشده است", f_sub, (*GOLD_BRIGHT, 250), is_persian=True)
    y += th2 + int(height * 0.034)
    _draw_centered_text(draw, cx, y, f"{EPISODE_LABEL_FA} — {EPISODE_TITLE_FA}", f_note, (*GOLD, 210), is_persian=True)

    # Save preview frame for visual inspection
    prev = Image.fromarray(base_rgb).convert("RGBA")
    prev.alpha_composite(layer)
    prev.convert("RGB").save(out_mp4.with_name("wip_end_card_preview.png"), "PNG")

    rng = np.random.default_rng(7070)
    n_dust = 32
    dx = rng.uniform(0.08, 0.92, n_dust) * width
    dy0 = rng.uniform(0.15, 0.98, n_dust) * height
    dvy = rng.uniform(12.0, 28.0, n_dust)
    dr = rng.integers(1, 3, n_dust)
    da = rng.uniform(0.18, 0.55, n_dust)

    n_frames = int(round(duration_sec * fps))
    ffmpeg = get_ffmpeg_exe()
    proc = subprocess.Popen(
        [
            ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
            "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{width}x{height}", "-r", str(fps),
            "-i", "pipe:0", "-c:v", "libx264", "-preset", "medium", "-crf", "18",
            "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(out_mp4),
        ],
        stdin=subprocess.PIPE,
    )
    assert proc.stdin is not None

    def _ramp(t: float, t0: float, t1: float) -> float:
        if t <= t0:
            return 0.0
        if t >= t1:
            return 1.0
        u = (t - t0) / (t1 - t0)
        return u * u * (3.0 - 2.0 * u)

    try:
        for i in range(n_frames):
            ts = i / fps
            alpha_f = _ramp(ts, 0.15, 0.95) * (1.0 - _ramp(ts, duration_sec - 0.8, duration_sec - 0.05))
            frame = Image.fromarray(base_rgb).convert("RGBA")
            dd = ImageDraw.Draw(frame)
            for j in range(n_dust):
                py = (dy0[j] - dvy[j] * ts) % height
                px = dx[j] + math.sin(ts * 1.3 + j) * 8.0
                a = int(255 * da[j] * (1.0 - _ramp(ts, duration_sec - 0.8, duration_sec - 0.05)))
                r = int(dr[j])
                dd.ellipse((px - r, py - r, px + r, py + r), fill=(*GOLD_BRIGHT, a))
            if alpha_f > 0.01:
                r_ch, g_ch, b_ch, a_ch = layer.split()
                a_ch = a_ch.point(lambda p, f=alpha_f: int(p * f))
                frame.alpha_composite(Image.merge("RGBA", (r_ch, g_ch, b_ch, a_ch)))
            proc.stdin.write(frame.convert("RGB").tobytes())
    finally:
        proc.stdin.close()
        if proc.wait() != 0:
            raise RuntimeError("ffmpeg failed rendering WIP end card")
    return out_mp4


def synthesize_preview_score(total_dur: float, end_card_start: float, out_wav: Path, voice_wav: Path | None = None) -> Path:
    """Copyright-free dark-Persian ambient dawn score tailored to preview duration."""
    n = int(round(total_dur * SR))
    t = np.arange(n, dtype=np.float32) / SR
    rng = np.random.default_rng(20261215)
    stereo = np.zeros((n, 2), dtype=np.float32)

    drone_l = np.zeros(n, dtype=np.float32)
    drone_r = np.zeros(n, dtype=np.float32)
    for f0, g, pan in ((36.71, 0.24, -0.1), (73.42, 0.28, -0.2), (110.0, 0.16, 0.22), (146.83, 0.10, -0.3)):
        ph_l = 2.0 * np.pi * f0 * t
        ph_r = 2.0 * np.pi * (f0 * 1.0018) * t
        drone_l += (0.72 * np.sin(ph_l) + 0.22 * np.sin(2 * ph_l)) * g * math.sqrt(0.5 * (1 - pan))
        drone_r += (0.72 * np.sin(ph_r) + 0.22 * np.sin(2 * ph_r)) * g * math.sqrt(0.5 * (1 + pan))
    d_env = _envelope_curve(t, [(0, 0.0), (1.0, 0.65), (end_card_start, 0.85), (max(0.5, total_dur - 0.8), 0.0)])
    stereo[:, 0] += _onepole_lowpass(drone_l, 640.0) * d_env
    stereo[:, 1] += _onepole_lowpass(drone_r, 640.0) * d_env

    # Soft Persian ney melody + gentle heartbeat drums + closing boom on end card
    _add_ney_phrase(stereo, 1.3, 293.66, min(4.5, max(2.0, end_card_start - 2.0)), gain=0.068, pan=-0.16)
    if end_card_start > 9.0:
        _add_ney_phrase(stereo, 7.8, 329.63, min(4.2, end_card_start - 8.2), gain=0.062, pan=0.14)
    beat = 2.0
    while beat < end_card_start - 0.6:
        _add_drum_hit(stereo, beat, 82.0, 36.0, gain=0.22, pan=0.0)
        beat += 2.6
    _add_drum_hit(stereo, end_card_start + 0.05, 88.0, 32.0, gain=0.52, pan=0.0)

    # High Alborz wind
    wl = _bandpass(rng.normal(0.0, 1.0, n).astype(np.float32), 180.0, 920.0)
    wr = _bandpass(rng.normal(0.0, 1.0, n).astype(np.float32), 210.0, 980.0)
    gust = 0.65 + 0.35 * np.sin(2.0 * np.pi * 0.17 * t)
    w_env = _envelope_curve(t, [(0, 0.0), (1.0, 0.14), (end_card_start, 0.12), (max(0.5, total_dur - 0.6), 0.0)])
    stereo[:, 0] += wl * gust * w_env
    stereo[:, 1] += wr * gust * w_env

    if voice_wav and voice_wav.exists():
        duck = _load_voice_envelope(voice_wav, n)
        stereo[:, 0] *= duck
        stereo[:, 1] *= duck

    fi = min(n // 4, int(0.5 * SR))
    fo = min(n // 4, int(1.2 * SR))
    stereo[:fi] *= np.linspace(0.0, 1.0, fi, dtype=np.float32)[:, None]
    stereo[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)[:, None]
    stereo = np.tanh(stereo * 1.15) * 0.88

    out_wav.parent.mkdir(parents=True, exist_ok=True)
    pcm16 = (np.clip(stereo, -0.99, 0.99) * 32767.0).astype("<i2")
    with wave.open(str(out_wav), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm16.tobytes())
    return out_wav


async def _synth_preview_cues(available_scenes: list[dict[str, Any]], scene_windows: dict[int, tuple[float, float]]) -> tuple[list[dict[str, Any]], Path | None]:
    """Synthesize Persian TTS only for cues matching the real available scenes, timed to preview.

    Cues that share one scene window are placed sequentially (equal slots) so multiple
    lines in the same scene never overlap each other on screen or in the mix.
    """
    by_scene: dict[int, list[dict[str, Any]]] = {}
    for cue in available_scenes:
        sc = int(cue["scene"])
        if sc in scene_windows:
            by_scene.setdefault(sc, []).append(cue)

    cues_meta: list[dict[str, Any]] = []
    ok = 0
    for sc in sorted(by_scene):
        win_start, win_end = scene_windows[sc]
        group = by_scene[sc]
        n = len(group)
        usable = max(2.0, (win_end - win_start) - 0.7)
        slot = max(1.5, usable / n)
        for i, cue in enumerate(group):
            start = win_start + 0.35 + i * slot
            speaker = cue["speaker"]
            profile = VOICE_PROFILES.get(speaker, VOICE_PROFILES["narrator"])
            mp3_path = AUDIO_DIR / f"preview_{cue['id']}_{speaker}.mp3"
            wav_path = AUDIO_DIR / f"preview_{cue['id']}_{speaker}.wav"
            meta = {
                "id": cue["id"],
                "scene": sc,
                "speaker": speaker,
                "start_sec": round(start, 3),
                "end_sec": round(min(win_end - 0.2, start + slot - 0.15), 3),
                "subtitle_text": cue["subtitle_text"],
                "status": "pending",
                "wav_path": None,
                "actual_duration_sec": 0.0,
            }
            try:
                await _synth_one(cue["tts_text"], profile, mp3_path)
                dur = _mp3_to_trimmed_wav(mp3_path, wav_path, target_slot_sec=max(1.2, slot - 0.2))
                if dur <= 0.1:
                    raise RuntimeError("empty tts")
                meta["status"] = "succeeded"
                meta["wav_path"] = str(wav_path)
                meta["actual_duration_sec"] = round(dur, 3)
                meta["end_sec"] = round(min(win_end - 0.15, start + dur + 0.15), 3)
                ok += 1
                print(f"[wip_preview] TTS OK {cue['id']} (scene {sc}): {dur:.2f}s at {start:.2f}s (slot {slot:.2f}s)")
            except Exception as exc:
                print(f"[wip_preview] TTS FAIL {cue['id']}: {redact_secrets(str(exc))[:180]}")
                meta["status"] = "failed"
            cues_meta.append(meta)

    if ok == 0:
        return cues_meta, None
    out_wav = AUDIO_DIR / "preview_voice_track.wav"
    total_dur = max(w[1] for w in scene_windows.values()) + PREVIEW_END_CARD_SEC
    build_voice_track(total_dur, cues_meta, out_wav)
    return cues_meta, out_wav


def build_wip_preview(
    width: int = PREVIEW_WIDTH,
    height: int = PREVIEW_HEIGHT,
    fps: int = DEFAULT_FPS,
    out_mp4: Path = PREVIEW_MP4,
) -> dict[str, Any]:
    ensure_dirs()
    shotlist = load_json(SHOTLIST_PATH)
    if not shotlist:
        raise FileNotFoundError(f"Shotlist not found: {SHOTLIST_PATH}")

    all_shots = shotlist.get("shots") or []
    real_clips: list[tuple[dict[str, Any], Path]] = []
    for shot in all_shots:
        # Pick up any real clip file present on disk matching shot id (or clip_file)
        candidate = ROOT_DIR / "output" / "clips" / f"{shot['id']}.mp4"
        if not candidate.exists() and shot.get("clip_file"):
            p = Path(shot["clip_file"])
            candidate = p if p.is_absolute() else (ROOT_DIR / p)
        if candidate.exists() and candidate.stat().st_size > 0:
            motion = check_clip_has_motion(candidate, min_mean_diff=0.8)
            if motion["ok"]:
                real_clips.append((shot, candidate))

    if not real_clips:
        raise RuntimeError("No verified real T2V clips found on disk to assemble preview.")

    # Gentle extra headroom for S02_01 so Persian narration C02 fits comfortably without rush
    xfade_dur = 0.35
    norm_dir = TMP_DIR / "wip_norm"
    norm_dir.mkdir(parents=True, exist_ok=True)
    norm_paths: list[Path] = []
    clip_durations: list[float] = []
    scene_windows: dict[int, tuple[float, float]] = {}
    cursor = 0.0

    for idx, (shot, src) in enumerate(real_clips):
        is_last = idx == len(real_clips) - 1
        sc = int(shot["scene"])
        raw_dur = float(probe_media(src).get("duration") or 5.0)
        # Allow Scene 2 single clip to breathe slightly (~6.8s via max 1.38x smooth slow-motion) so C02 voice finishes naturally
        target_story_dur = float(shot["target_duration_sec"])
        if sc == 2 and sum(1 for s, _ in real_clips if int(s["scene"]) == 2) == 1:
            target_story_dur = max(target_story_dur, min(6.9, raw_dur * 1.36))
        pad = xfade_dur if not is_last else 0.0
        dst = norm_dir / f"{shot['id']}.mp4"
        actual_dur = normalize_shot_clip(
            src_clip=src,
            dst_clip=dst,
            target_duration_sec=target_story_dur + pad,
            grade_key=shot.get("grade", "dawn"),
            width=width,
            height=height,
            fps=fps,
        )
        # If raw clip was shorter than target_story_dur * 0.8 (due to 1.25 cap in normalize_shot_clip), measure actual_dur
        visible_dur = max(1.0, actual_dur - (pad if not is_last else 0.0))
        norm_paths.append(dst)
        clip_durations.append(actual_dur)
        if sc not in scene_windows:
            scene_windows[sc] = (cursor, cursor + visible_dur)
        else:
            scene_windows[sc] = (scene_windows[sc][0], cursor + visible_dur)
        cursor += visible_dur

    # Join real clips with clean cross-dissolve & matched timebases
    ffmpeg = get_ffmpeg_exe()
    story_joined = TMP_DIR / "wip_story_joined.mp4"
    if len(norm_paths) == 1:
        story_joined = norm_paths[0]
    else:
        cmd_j = [ffmpeg, "-y", "-hide_banner", "-loglevel", "error"]
        for p in norm_paths:
            cmd_j.extend(["-i", str(p)])
        # IMPORTANT: settb must come AFTER fps — the fps filter resets the timebase to
        # 1/fps, which made chained xfade inputs mismatch (1/1000000 vs 1/24) at >=3 clips.
        fc = [f"[{i}:v]setpts=PTS-STARTPTS,fps={fps},settb=AVTB,format=yuv420p[vin{i}]" for i in range(len(norm_paths))]
        running = clip_durations[0]
        prev = "[vin0]"
        for i in range(1, len(norm_paths)):
            off = max(0.1, running - xfade_dur)
            fc.append(f"{prev}[vin{i}]xfade=transition=fade:duration={xfade_dur:.3f}:offset={off:.3f},settb=AVTB[vx{i}]")
            running = running + clip_durations[i] - xfade_dur
            prev = f"[vx{i}]"
        fc.append(f"{prev}fade=t=in:st=0:d=0.5,fade=t=out:st={max(0.4, running - 0.5):.3f}:d=0.5,format=yuv420p[vout]")
        cmd_j.extend(["-filter_complex", ";".join(fc), "-map", "[vout]", "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-r", str(fps), "-pix_fmt", "yuv420p", str(story_joined)])
        subprocess.run(cmd_j, check=True)

    story_dur = float(probe_media(story_joined).get("duration") or 0.0)

    # Synthesize Persian narration strictly for cues matching available scenes (1 cue per scene if partial)
    avail_cues = [c for c in (shotlist.get("audio_cues") or []) if int(c["scene"]) in scene_windows]
    # Keep first cue per scene if scene only has 1 clip
    seen_sc: set[int] = set()
    selected_cues: list[dict[str, Any]] = []
    for c in avail_cues:
        sc = int(c["scene"])
        sc_clips = sum(1 for s, _ in real_clips if int(s["scene"]) == sc)
        if sc_clips == 1 and sc in seen_sc:
            continue
        seen_sc.add(sc)
        selected_cues.append(c)

    cues_meta, voice_wav = asyncio.run(_synth_preview_cues(selected_cues, scene_windows))

    # Render overlays, ASS RTL subtitles, and honest WIP end card
    opening_png = render_opening_title_overlay(width=width, height=height, out_path=BRANDING_DIR / "wip_opening.png")
    corner_png, _ = render_corner_mark_overlay(width=width, height=height, out_path=BRANDING_DIR / "wip_corner.png")
    badge_png = render_wip_badge_overlay(len(real_clips), len(all_shots), width, height, BRANDING_DIR / "wip_badge.png")
    end_card_mp4 = render_wip_end_card_video(len(real_clips), len(all_shots), width=width, height=height, fps=fps, duration_sec=PREVIEW_END_CARD_SEC)

    ass_path = TMP_DIR / "wip_subs.ass"
    build_ass_subtitles(cues_meta, ass_path, width=width, height=height)
    esc_ass = _escape_ffmpeg_path(ass_path)
    esc_fonts = _escape_ffmpeg_path(FONTS_DIR)

    story_branded = TMP_DIR / "wip_story_branded.mp4"
    fc_b = (
        f"[1:v]format=rgba,fade=t=in:st=0.3:d=0.5:alpha=1,fade=t=out:st=3.8:d=0.6:alpha=1[title];"
        f"[2:v]format=rgba[corner];"
        f"[3:v]format=rgba[badge];"
        f"[0:v][title]overlay=0:0:enable='between(t,0.2,4.5)'[vt];"
        f"[vt][corner]overlay=0:0[vc];"
        f"[vc][badge]overlay=0:0[vb];"
        f"[vb]ass='{esc_ass}':fontsdir='{esc_fonts}',format=yuv420p[vout]"
    )
    subprocess.run(
        [
            ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(story_joined),
            "-loop", "1", "-t", f"{story_dur:.3f}", "-i", str(opening_png),
            "-loop", "1", "-t", f"{story_dur:.3f}", "-i", str(corner_png),
            "-loop", "1", "-t", f"{story_dur:.3f}", "-i", str(badge_png),
            "-filter_complex", fc_b, "-map", "[vout]",
            "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-r", str(fps), "-pix_fmt", "yuv420p",
            str(story_branded),
        ],
        check=True,
    )

    concat_txt = TMP_DIR / "wip_concat.txt"
    concat_txt.write_text(f"file '{story_branded.resolve()}'\nfile '{end_card_mp4.resolve()}'\n", encoding="utf-8")
    silent_mp4 = TMP_DIR / "wip_silent.mp4"
    subprocess.run(
        [
            ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
            "-f", "concat", "-safe", "0", "-i", str(concat_txt),
            "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-r", str(fps), "-pix_fmt", "yuv420p",
            str(silent_mp4),
        ],
        check=True,
    )

    total_dur = float(probe_media(silent_mp4).get("duration") or 0.0)
    score_wav = synthesize_preview_score(total_dur, story_dur, AUDIO_DIR / "preview_score.wav", voice_wav=voice_wav)

    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    cmd_f = [ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-i", str(silent_mp4), "-i", str(score_wav)]
    if voice_wav and voice_wav.exists():
        cmd_f.extend(["-i", str(voice_wav)])
        cmd_f.extend([
            "-filter_complex",
            "[1:a]aresample=48000,aformat=channel_layouts=stereo,volume=0.80[mus];"
            "[2:a]aresample=48000,aformat=channel_layouts=stereo,highpass=f=85,acompressor=threshold=-18dB:ratio=3,volume=1.22[vox];"
            "[mus][vox]amix=inputs=2:duration=first:dropout_transition=2:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[aout]",
            "-map", "0:v", "-map", "[aout]",
        ])
    else:
        cmd_f.extend(["-filter_complex", "[1:a]aresample=48000,aformat=channel_layouts=stereo,loudnorm=I=-14:TP=-1.5:LRA=11[aout]", "-map", "0:v", "-map", "[aout]"])

    cmd_f.extend(["-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-shortest", "-movflags", "+faststart", str(out_mp4)])
    subprocess.run(cmd_f, check=True)

    info = probe_media(out_mp4)
    return {
        "preview_file": str(out_mp4),
        "is_complete_episode": False,
        "real_clips_included": [s["id"] for s, _ in real_clips],
        "clip_count": len(real_clips),
        "expected_clip_count": len(all_shots),
        "narration_cues_ok": sum(1 for c in cues_meta if c["status"] == "succeeded"),
        "narration_cues_total": len(cues_meta),
        "duration_sec": info["duration"],
        "width": info["width"],
        "height": info["height"],
        "has_audio": info["has_audio"],
        "size_bytes": info.get("size_bytes", 0),
    }


def main() -> None:
    res = build_wip_preview()
    print(json.dumps(res, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
