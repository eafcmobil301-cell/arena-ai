#!/usr/bin/env python3
"""Render Shahnameh E01 V2: burn enhanced RTL subtitles + motion graphics onto the
original episode video and mux the fresh narration + ducked score.

Reuses the proven E01 patterns: libass (HarfBuzz/FriBidi) with Vazirmatn,
voice chain highpass+compressor, amix + EBU R128 loudnorm, libx264 crf18.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

from common import FONTS_DIR, get_ffmpeg_exe, probe_media

DEFAULT_WIDTH = 1920
DEFAULT_HEIGHT = 1080
DEFAULT_FPS = 24
DEFAULT_DURATION = 88.0


# --------------------------------------------------------------------------- SRT
def _ts_to_sec(h: str, m: str, s: str, cs: str) -> float:
    return int(h) * 3600 + int(m) * 60 + int(s) + int(cs) / 1000.0


def parse_srt(path: Path) -> list[dict[str, Any]]:
    text = path.read_text(encoding="utf-8")
    cues: list[dict[str, Any]] = []
    for block in re.split(r"\n\s*\n", text.strip()):
        lines = [ln for ln in block.splitlines() if ln.strip()]
        if not lines:
            continue
        idx = next((i for i, ln in enumerate(lines) if "-->" in ln), None)
        if idx is None:
            continue
        m = re.match(
            r"(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)",
            lines[idx].strip(),
        )
        if not m:
            continue
        g = m.groups()
        body = " ".join(lines[idx + 1 :]).strip()
        cues.append(
            {
                "start": _ts_to_sec(g[0], g[1], g[2], g[3]),
                "end": _ts_to_sec(g[4], g[5], g[6], g[7]),
                "text": body,
            }
        )
    return cues


# --------------------------------------------------------------------------- ASS
def _ass_time(sec: float) -> str:
    cs = max(0, int(round(sec * 100)))
    h = cs // 360000
    m = (cs % 360000) // 6000
    s = (cs % 6000) // 100
    c = cs % 100
    return f"{h}:{m:02d}:{s:02d}.{c:02d}"


def _sanitize(text: str) -> str:
    return text.replace("{", "(").replace("}", ")").replace("\n", "\\N")


def build_overlay_ass(
    cues: list[dict[str, Any]],
    out_ass: Path,
    width: int = DEFAULT_WIDTH,
    height: int = DEFAULT_HEIGHT,
) -> Path:
    """Enhanced subtitles + motion-graphics events (title, chapters, end card)."""
    font_size = max(28, int(round(height * 0.050)))
    margin_v = max(32, int(round(height * 0.068)))
    margin_lr = max(48, int(round(width * 0.105)))
    header = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {width}
PlayResY: {height}
WrapStyle: 0
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709
Title: VANGAR Shahnameh E01 V2

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Vazirmatn,{font_size},&H00F4F8FF,&H004AA4D4,&H00101216,&H96000000,-1,0,0,0,100,100,0,0,1,3.0,1.5,2,{margin_lr},{margin_lr},{margin_v},1
Style: Title,Vazirmatn,{int(height * 0.104)},&H00FFFFFF,&H00FFFFFF,&H00141A28,&H96000000,-1,0,0,0,100,100,3,0,1,4.5,2.5,5,40,40,0,1
Style: TitleSub,Vazirmatn,{int(height * 0.042)},&H00C8E8FF,&H00C8E8FF,&H00141A28,&H96000000,-1,0,0,0,100,100,1,0,1,3.0,1.5,5,40,40,0,1
Style: Chapter,Vazirmatn,{int(height * 0.035)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H7A101418,-1,0,0,0,100,100,1,0,3,7,0,9,50,50,140,1
Style: EndCard,Vazirmatn,{int(height * 0.078)},&H0000D8FF,&H0000D8FF,&H00101216,&H96000000,-1,0,0,0,100,100,4,0,1,4.0,2.0,5,40,40,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    lines = [header]

    # --- enhanced subtitles (synced from fresh TTS) ---
    for cue in cues:
        rtl_txt = f"\u202b{_sanitize(str(cue['text']))}\u202c"
        lines.append(
            f"Dialogue: 0,{_ass_time(cue['start'])},{_ass_time(cue['end'])},Default,,0,0,0,,{rtl_txt}\n"
        )

    # --- motion graphics: opening title ---
    cx = width // 2
    lines.append(
        f"Dialogue: 1,0:00:00.60,0:00:04.90,Title,,0,0,0,,"
        f"{{\\pos({cx},{int(height * 0.30)})\\fad(700,600)\\fscx72\\fscy72\\t(0,900,\\fscx100\\fscy100)}}شاهنامه\n"
    )
    lines.append(
        f"Dialogue: 1,0:00:01.30,0:00:04.90,TitleSub,,0,0,0,,"
        f"{{\\pos({cx},{int(height * 0.415)})\\fad(600,600)}}قسمت اول — پیدایشِ کیومرث\n"
    )

    # --- motion graphics: chapter chips (top-right, RTL) ---
    chapters = [
        (7.6, 12.4, "کیومرث — نخستین شاه"),
        (27.6, 32.6, "کمینِ دیو سیاه"),
        (62.7, 67.6, "پیکارِ سیامک"),
        (72.7, 77.6, "خون‌خواهیِ هوشنگ"),
    ]
    for start, end, label in chapters:
        lines.append(
            f"Dialogue: 1,{_ass_time(start)},{_ass_time(end)},Chapter,,0,0,0,,"
            f"{{\\pos({width - int(width * 0.045)},{int(height * 0.135)})\\fad(450,550)}}{_sanitize(label)}\n"
        )

    # --- motion graphics: end card ---
    lines.append(
        f"Dialogue: 1,0:01:23.60,0:01:27.70,EndCard,,0,0,0,,"
        f"{{\\pos({cx},{int(height * 0.46)})\\fad(900,800)}}VANGAR\n"
    )
    lines.append(
        f"Dialogue: 1,0:01:24.40,0:01:27.70,TitleSub,,0,0,0,,"
        f"{{\\pos({cx},{int(height * 0.57)})\\fad(700,800)}}شاهنامه — ادامه دارد...\n"
    )

    out_ass.parent.mkdir(parents=True, exist_ok=True)
    out_ass.write_text("".join(lines), encoding="utf-8")
    return out_ass


# ------------------------------------------------------------------------ render
def _escape_ffmpeg_path(p: Path) -> str:
    return str(p.resolve()).replace("\\", "/").replace(":", "\\:").replace("'", "\\'")


def render(
    source: Path,
    voice: Path,
    score: Path,
    srt: Path,
    out_mp4: Path,
    width: int = DEFAULT_WIDTH,
    height: int = DEFAULT_HEIGHT,
    fps: int = DEFAULT_FPS,
) -> dict[str, Any]:
    ffmpeg = get_ffmpeg_exe()
    cues = parse_srt(srt)
    if len(cues) < 8:
        raise RuntimeError(f"too few subtitle cues parsed from {srt}: {len(cues)}")

    ass_path = out_mp4.parent / "tmp" / "v2_overlay.ass"
    build_overlay_ass(cues, ass_path, width=width, height=height)

    esc_ass = _escape_ffmpeg_path(ass_path)
    esc_fonts = _escape_ffmpeg_path(FONTS_DIR)

    filter_complex = (
        "[1:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,"
        "highpass=f=85,acompressor=threshold=-18dB:ratio=3:attack=10:release=180,"
        "volume=1.12[vox];"
        "[2:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,"
        "volume=1.0[mus];"
        "[vox][mus]amix=inputs=2:duration=first:dropout_transition=2:normalize=0,"
        "loudnorm=I=-14:TP=-1.5:LRA=11[aout];"
        f"[0:v]ass='{esc_ass}':fontsdir='{esc_fonts}',format=yuv420p[vout]"
    )

    cmd = [
        ffmpeg,
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(source),
        "-i",
        str(voice),
        "-i",
        str(score),
        "-filter_complex",
        filter_complex,
        "-map",
        "[vout]",
        "-map",
        "[aout]",
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        "18",
        "-r",
        str(fps),
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-t",
        f"{DEFAULT_DURATION:.3f}",
        "-movflags",
        "+faststart",
        str(out_mp4),
    ]
    print("[render-v2] ffmpeg:", " ".join(cmd[:8]), "...", flush=True)
    subprocess.run(cmd, check=True)

    info = probe_media(out_mp4)
    dur = float(info.get("duration") or 0.0)
    size = out_mp4.stat().st_size
    if not (75.0 <= dur <= 90.0):
        raise RuntimeError(f"output duration out of range: {dur}s")
    if size < 20_000_000:
        raise RuntimeError(f"output suspiciously small: {size} bytes")

    return {
        "status": "ok",
        "cues": len(cues),
        "duration_sec": round(dur, 2),
        "size_bytes": size,
        "ass": str(ass_path),
        "output": str(out_mp4),
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--voice", type=Path, required=True)
    parser.add_argument("--score", type=Path, required=True)
    parser.add_argument("--srt", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--width", type=int, default=DEFAULT_WIDTH)
    parser.add_argument("--height", type=int, default=DEFAULT_HEIGHT)
    parser.add_argument("--fps", type=int, default=DEFAULT_FPS)
    args = parser.parse_args()

    report = render(
        source=args.source,
        voice=args.voice,
        score=args.score,
        srt=args.srt,
        out_mp4=args.out,
        width=args.width,
        height=args.height,
        fps=args.fps,
    )
    out_json = args.out.with_suffix(".report.json")
    out_json.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
