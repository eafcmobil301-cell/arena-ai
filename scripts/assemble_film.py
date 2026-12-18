#!/usr/bin/env python3
"""Assemble VANGAR_Shahnameh_E01.mp4 from verified real Text-to-Video clips ONLY.

Enforces strict completion gates:
- Never builds a slideshow or static-image zoom fallback.
- Refuses to output VANGAR_Shahnameh_E01.mp4 unless ALL 16 story T2V clips exist,
  pass motion validation, and final assembled runtime is within 75.0–90.0 seconds.
"""

from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Any

from common import (
    AUDIO_DIR,
    BRANDING_DIR,
    DEFAULT_FPS,
    DEFAULT_HEIGHT,
    DEFAULT_WIDTH,
    FINAL_VIDEO_PATH,
    FONTS_DIR,
    POSTER_PATH,
    ROOT_DIR,
    SHOTLIST_PATH,
    TARGET_DURATION_MAX_SEC,
    TARGET_DURATION_MIN_SEC,
    TMP_DIR,
    check_clip_has_motion,
    ensure_dirs,
    get_ffmpeg_exe,
    load_json,
    probe_media,
)
from render_branding import (
    render_corner_mark_overlay,
    render_end_card_video,
    render_opening_title_overlay,
    render_poster_from_real_clip,
)

# Subtle, cinema-grade color grading per scene mood
GRADE_FILTERS: dict[str, str] = {
    "dawn": "eq=contrast=1.08:saturation=1.10:gamma=1.02,colorbalance=rh=0.05:gh=0.02:bh=-0.04:rs=-0.02:bs=0.03,vignette=PI/5",
    "cold_forest": "eq=contrast=1.14:saturation=0.72:brightness=-0.04,colorbalance=rs=-0.04:gs=0.01:bs=0.07:bh=0.05,vignette=PI/4",
    "hearth": "eq=contrast=1.09:saturation=1.04:brightness=-0.01,colorbalance=rh=0.06:gh=0.02:bh=-0.05:bs=0.04,vignette=PI/4.5",
    "battle": "eq=contrast=1.16:saturation=0.92:brightness=-0.02,colorbalance=rh=0.04:bh=0.04:rs=-0.03:bs=0.04,vignette=PI/4",
    "grief": "eq=contrast=1.06:saturation=0.58:brightness=-0.03,colorbalance=rs=-0.04:gs=-0.01:bs=0.06:rh=-0.02:bh=0.04,vignette=PI/3.8",
    "oath": "eq=contrast=1.11:saturation=0.88:brightness=-0.02,colorbalance=rh=0.05:gh=0.01:bh=0.03:rs=-0.03:bs=0.06,vignette=PI/4.2",
}


def _ass_time(sec: float) -> str:
    cs = max(0, int(round(sec * 100)))
    h = cs // 360000
    m = (cs % 360000) // 6000
    s = (cs % 6000) // 100
    c = cs % 100
    return f"{h}:{m:02d}:{s:02d}.{c:02d}"


def build_ass_subtitles(cues: list[dict[str, Any]], out_ass: Path, width: int = DEFAULT_WIDTH, height: int = DEFAULT_HEIGHT) -> Path:
    """Write libass RTL Persian subtitles using Vazirmatn font (HarfBuzz + FriBidi shaping)."""
    font_size = max(28, int(round(height * 0.052)))
    margin_v = max(32, int(round(height * 0.072)))
    margin_lr = max(48, int(round(width * 0.105)))
    header = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {width}
PlayResY: {height}
WrapStyle: 0
ScaledBorderAndShadow: yes
Title: VANGAR Shahnameh Episode 1

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Vazirmatn,{font_size},&H00E8F2F8,&H004AA4D4,&H00101216,&H88000000,-1,0,0,0,100,100,0,0,1,2.6,1.6,2,{margin_lr},{margin_lr},{margin_v},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    lines = [header]
    for cue in cues:
        txt = str(cue["subtitle_text"]).strip().replace("\n", "\\N")
        # Wrap with Unicode RLE/PDF for clean mixed punctuation & Persian BiDi inside libass
        rtl_txt = f"\u202b{txt}\u202c"
        lines.append(
            f"Dialogue: 0,{_ass_time(cue['start_sec'])},{_ass_time(cue['end_sec'])},Default,{cue.get('speaker','')},0,0,0,,{rtl_txt}\n"
        )
    out_ass.parent.mkdir(parents=True, exist_ok=True)
    out_ass.write_text("".join(lines), encoding="utf-8")
    return out_ass


def _escape_ffmpeg_path(p: Path) -> str:
    return str(p.resolve()).replace("\\", "/").replace(":", "\\:").replace("'", "\\'")


def normalize_shot_clip(
    src_clip: Path,
    dst_clip: Path,
    target_duration_sec: float,
    grade_key: str,
    width: int = DEFAULT_WIDTH,
    height: int = DEFAULT_HEIGHT,
    fps: int = DEFAULT_FPS,
) -> float:
    """Scale, fit timing cleanly (without extreme stretching), grade, and normalize one real clip."""
    ffmpeg = get_ffmpeg_exe()
    info = probe_media(src_clip)
    raw_dur = float(info.get("duration") or 0.0)
    if raw_dur <= 0.5:
        raise RuntimeError(f"Invalid clip duration {raw_dur}s for {src_clip}")

    vf_parts = []
    # Gentle timing fit: slow down slightly (max 1.25x) or trim cleanly if longer
    if raw_dur < target_duration_sec:
        stretch = min(1.25, target_duration_sec / raw_dur)
        vf_parts.append(f"setpts={stretch:.4f}*PTS")
    vf_parts.extend(
        [
            f"scale={width}:{height}:force_original_aspect_ratio=increase:flags=lanczos",
            f"crop={width}:{height}",
            f"fps={fps}",
            "unsharp=5:5:0.45:5:5:0.0",
            GRADE_FILTERS.get(grade_key, GRADE_FILTERS["dawn"]),
            "noise=alls=4:allf=t+u",
            "format=yuv420p",
        ]
    )

    cmd = [
        ffmpeg,
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(src_clip),
        "-an",
        "-vf",
        ",".join(vf_parts),
        "-t",
        f"{target_duration_sec:.3f}",
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        "18",
        "-r",
        str(fps),
        "-pix_fmt",
        "yuv420p",
        str(dst_clip),
    ]
    subprocess.run(cmd, check=True)
    return float(probe_media(dst_clip).get("duration") or 0.0)


def assemble_episode(
    width: int = DEFAULT_WIDTH,
    height: int = DEFAULT_HEIGHT,
    fps: int = DEFAULT_FPS,
    score_wav: Path | None = None,
    voice_wav: Path | None = None,
    out_mp4: Path = FINAL_VIDEO_PATH,
) -> dict[str, Any]:
    ensure_dirs()
    shotlist = load_json(SHOTLIST_PATH)
    if not shotlist:
        raise FileNotFoundError(f"Shotlist not found: {SHOTLIST_PATH}")

    shots = shotlist.get("shots") or []
    missing_or_invalid: list[str] = []
    verified_clips: list[tuple[dict[str, Any], Path]] = []

    for shot in shots:
        clip_rel = shot.get("clip_file")
        if shot.get("status") != "succeeded" or not clip_rel:
            missing_or_invalid.append(shot["id"])
            continue
        p = Path(clip_rel)
        if not p.is_absolute():
            p = ROOT_DIR / clip_rel
        if not p.exists() or p.stat().st_size == 0:
            missing_or_invalid.append(shot["id"])
            continue
        motion = check_clip_has_motion(p, min_mean_diff=0.8)
        if not motion["ok"]:
            missing_or_invalid.append(f"{shot['id']}({motion['reason']})")
            continue
        verified_clips.append((shot, p))

    # STRICT COMPLETION GATE — never produce fake/incomplete final MP4!
    if missing_or_invalid:
        return {
            "assembled": False,
            "reason": "strict_gate_incomplete_real_clips",
            "verified_clip_count": len(verified_clips),
            "expected_clip_count": len(shots),
            "missing_or_invalid_shots": missing_or_invalid,
        }

    # Normalize each real clip with scene color grade & subtle cinematic motion fit.
    # Compensate +xfade_dur on shots fading into the next shot so every scene starts
    # at its exact screenplay timestamp (82.0s story + 6.0s end card = 88.0s exact).
    xfade_dur = 0.35
    norm_dir = TMP_DIR / "norm_clips"
    norm_dir.mkdir(parents=True, exist_ok=True)
    norm_paths: list[Path] = []
    clip_durations: list[float] = []
    for idx, (shot, src_path) in enumerate(verified_clips):
        dst = norm_dir / f"{shot['id']}.mp4"
        is_last = idx == len(verified_clips) - 1
        pad_for_xfade = xfade_dur if (not is_last and shot.get("transition_out") == "fade") else 0.0
        target_dur = float(shot["target_duration_sec"]) + pad_for_xfade
        dur = normalize_shot_clip(
            src_clip=src_path,
            dst_clip=dst,
            target_duration_sec=target_dur,
            grade_key=shot.get("grade", "dawn"),
            width=width,
            height=height,
            fps=fps,
        )
        norm_paths.append(dst)
        clip_durations.append(dur)

    # Render branding overlays & Scene 9 end card (6.0s)
    opening_png = render_opening_title_overlay(width=width, height=height)
    corner_png, logo_info = render_corner_mark_overlay(width=width, height=height)
    end_card_dur = float((shotlist.get("end_card") or {}).get("duration_sec", 6.0))
    end_card_mp4, _ = render_end_card_video(width=width, height=height, fps=fps, duration_sec=end_card_dur)

    # Concat story shots first (xfade cross-dissolve between scene breaks, clean hard cuts inside scenes)
    ffmpeg = get_ffmpeg_exe()
    story_no_overlay = TMP_DIR / "story_joined.mp4"

    if len(norm_paths) == 1:
        story_no_overlay = norm_paths[0]
    else:
        cmd_join: list[str] = [ffmpeg, "-y", "-hide_banner", "-loglevel", "error"]
        for p in norm_paths:
            cmd_join.extend(["-i", str(p)])
        # Normalize timebase across ALL inputs & concat outputs so FFmpeg xfade never mismatches.
        # IMPORTANT: settb must come AFTER fps — the fps filter resets the timebase to 1/fps,
        # and a leading settb gets overwritten, which breaks chained xfade (1/1000000 vs 1/24).
        fc_parts: list[str] = []
        for i in range(len(norm_paths)):
            fc_parts.append(f"[{i}:v]setpts=PTS-STARTPTS,fps={fps},settb=AVTB,format=yuv420p[vin{i}]")
        running_dur = clip_durations[0]
        prev_label = "[vin0]"
        for i in range(1, len(norm_paths)):
            prev_shot = verified_clips[i - 1][0]
            use_fade = prev_shot.get("transition_out") in ("fade", "fade_black")
            out_label = f"[vx{i}]"
            if use_fade:
                offset = max(0.1, running_dur - xfade_dur)
                fc_parts.append(
                    f"{prev_label}[vin{i}]xfade=transition=fade:duration={xfade_dur:.3f}:offset={offset:.3f},settb=AVTB{out_label}"
                )
                running_dur = running_dur + clip_durations[i] - xfade_dur
            else:
                fc_parts.append(f"{prev_label}[vin{i}]concat=n=2:v=1:a=0,fps={fps},settb=AVTB{out_label}")
                running_dur = running_dur + clip_durations[i]
            prev_label = out_label

        # Add clean fade-in from black (0.6s) and fade-out to black at end of Scene 8 (0.6s)
        story_final_label = "[vstory]"
        fc_parts.append(
            f"{prev_label}fade=t=in:st=0:d=0.6,fade=t=out:st={max(0.5, running_dur - 0.6):.3f}:d=0.6,format=yuv420p{story_final_label}"
        )
        cmd_join.extend(
            [
                "-filter_complex",
                ";".join(fc_parts),
                "-map",
                story_final_label,
                "-c:v",
                "libx264",
                "-preset",
                "medium",
                "-crf",
                "18",
                "-r",
                str(fps),
                "-pix_fmt",
                "yuv420p",
                str(story_no_overlay),
            ]
        )
        subprocess.run(cmd_join, check=True)

    story_dur = float(probe_media(story_no_overlay).get("duration") or 0.0)

    # Prepare ASS Persian RTL subtitles
    ass_path = TMP_DIR / "subs_fa.ass"
    cues = shotlist.get("audio_cues") or []
    narration_manifest = load_json(AUDIO_DIR / "narration_manifest.json", {}) or {}
    if narration_manifest.get("cues"):
        # Use measured durations where narration succeeded
        synced = []
        for idx, c in enumerate(narration_manifest["cues"]):
            nxt = narration_manifest["cues"][idx + 1]["start_sec"] - 0.15 if idx + 1 < len(narration_manifest["cues"]) else story_dur - 0.2
            end_s = c["end_sec"]
            if c.get("status") == "succeeded":
                end_s = min(nxt, max(c["start_sec"] + 1.2, c["start_sec"] + float(c.get("actual_duration_sec", 0.0)) + 0.15))
            synced.append({**c, "end_sec": round(end_s, 3)})
        cues = synced
    build_ass_subtitles(cues, ass_path, width=width, height=height)

    # Burn opening title (0.4-4.6s), corner V mark (7.0-story_dur), and ASS subs onto story video
    story_branded = TMP_DIR / "story_branded.mp4"
    esc_ass = _escape_ffmpeg_path(ass_path)
    esc_fonts = _escape_ffmpeg_path(FONTS_DIR)
    fc_brand = (
        f"[1:v]format=rgba,fade=t=in:st=0.4:d=0.6:alpha=1,fade=t=out:st=4.2:d=0.7:alpha=1[title];"
        f"[2:v]format=rgba,fade=t=in:st=7.0:d=0.5:alpha=1,fade=t=out:st={max(7.6, story_dur - 0.6):.3f}:d=0.5:alpha=1[corner];"
        f"[0:v][title]overlay=0:0:enable='between(t,0.3,5.0)'[vt];"
        f"[vt][corner]overlay=0:0:enable='between(t,7.0,{story_dur:.3f})'[vc];"
        f"[vc]ass='{esc_ass}':fontsdir='{esc_fonts}',format=yuv420p[vout]"
    )
    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(story_no_overlay),
            "-loop",
            "1",
            "-t",
            f"{story_dur:.3f}",
            "-i",
            str(opening_png),
            "-loop",
            "1",
            "-t",
            f"{story_dur:.3f}",
            "-i",
            str(corner_png),
            "-filter_complex",
            fc_brand,
            "-map",
            "[vout]",
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            "18",
            "-r",
            str(fps),
            "-pix_fmt",
            "yuv420p",
            str(story_branded),
        ],
        check=True,
    )

    # Concatenate story + Scene 9 end card
    concat_txt = TMP_DIR / "final_concat.txt"
    concat_txt.write_text(f"file '{story_branded.resolve()}'\nfile '{end_card_mp4.resolve()}'\n", encoding="utf-8")
    silent_final = TMP_DIR / "silent_final.mp4"
    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(concat_txt),
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            "18",
            "-r",
            str(fps),
            "-pix_fmt",
            "yuv420p",
            str(silent_final),
        ],
        check=True,
    )

    total_dur = float(probe_media(silent_final).get("duration") or 0.0)
    if not (TARGET_DURATION_MIN_SEC <= total_dur <= TARGET_DURATION_MAX_SEC):
        return {
            "assembled": False,
            "reason": f"duration_out_of_range:{total_dur:.2f}s (expected {TARGET_DURATION_MIN_SEC}-{TARGET_DURATION_MAX_SEC}s)",
            "actual_duration_sec": round(total_dur, 2),
        }

    # Audio mixing (epic score + optional Persian narration voice track) + EBU R128 loudnorm
    has_score = score_wav is not None and score_wav.exists()
    has_voice = voice_wav is not None and voice_wav.exists()
    out_mp4.parent.mkdir(parents=True, exist_ok=True)

    cmd_final = [ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-i", str(silent_final)]
    if has_score and has_voice:
        cmd_final.extend(["-i", str(score_wav), "-i", str(voice_wav)])
        cmd_final.extend(
            [
                "-filter_complex",
                f"[1:a]aresample=48000,aformat=channel_layouts=stereo,volume=0.82[mus];"
                f"[2:a]aresample=48000,aformat=channel_layouts=stereo,highpass=f=85,acompressor=threshold=-18dB:ratio=3:attack=10:release=180,volume=1.18[vox];"
                f"[mus][vox]amix=inputs=2:duration=first:dropout_transition=2:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[aout]",
                "-map",
                "0:v",
                "-map",
                "[aout]",
            ]
        )
    elif has_score:
        cmd_final.extend(["-i", str(score_wav)])
        cmd_final.extend(
            [
                "-filter_complex",
                "[1:a]aresample=48000,aformat=channel_layouts=stereo,loudnorm=I=-14:TP=-1.5:LRA=11[aout]",
                "-map",
                "0:v",
                "-map",
                "[aout]",
            ]
        )
    else:
        cmd_final.extend(["-map", "0:v", "-an"])

    cmd_final.extend(
        [
            "-c:v",
            "copy",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-ar",
            "48000",
            "-shortest",
            "-movflags",
            "+faststart",
            str(out_mp4),
        ]
    )
    subprocess.run(cmd_final, check=True)

    # Generate official episode poster from hero real T2V clip (prefer S02_01 Keyumars peak, else S02_02 or first)
    hero_clip = next((p for s, p in verified_clips if s["id"] in ("S02_01", "S02_02", "S06_02")), verified_clips[0][1])
    poster_meta = render_poster_from_real_clip(hero_clip, timestamp_sec=2.0, width=width, height=height, out_jpg=POSTER_PATH)

    final_info = probe_media(out_mp4)
    return {
        "assembled": True,
        "output_video": str(out_mp4),
        "poster": poster_meta,
        "duration_sec": final_info["duration"],
        "width": final_info["width"],
        "height": final_info["height"],
        "has_audio": final_info["has_audio"],
        "size_bytes": final_info.get("size_bytes", 0),
        "real_clip_count": len(verified_clips),
        "logo_info": logo_info,
    }
