"""Shared utilities for the VANGAR Shahnameh Episode 1 production pipeline."""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
ASSETS_DIR = ROOT_DIR / "assets"
FONTS_DIR = ASSETS_DIR / "fonts"
DOCS_DIR = ROOT_DIR / "docs"
STATE_DIR = ROOT_DIR / "state"
OUTPUT_DIR = ROOT_DIR / "output"
CLIPS_DIR = OUTPUT_DIR / "clips"
AUDIO_DIR = OUTPUT_DIR / "audio"
BRANDING_DIR = OUTPUT_DIR / "branding"
TMP_DIR = OUTPUT_DIR / "tmp"

ORIGINAL_LOGO_PATH = ASSETS_DIR / "vangar_profile_logo.png"
SHOTLIST_PATH = STATE_DIR / "shotlist.json"
REPORT_PATH = STATE_DIR / "report.json"
CHARACTER_BIBLE_PATH = DOCS_DIR / "character_bible.json"
SCREENPLAY_PATH = DOCS_DIR / "VANGAR_Shahnameh_E01-screenplay.md"
SRT_PATH = OUTPUT_DIR / "VANGAR_Shahnameh_E01.srt"
FINAL_VIDEO_PATH = OUTPUT_DIR / "VANGAR_Shahnameh_E01.mp4"
POSTER_PATH = OUTPUT_DIR / "VANGAR_Shahnameh_E01.poster.jpg"

EPISODE_CODE = "VANGAR_Shahnameh_E01"
EPISODE_TITLE_FA = "کیومرث، نخستین شاه"
EPISODE_LABEL_FA = "شاهنامه | قسمت اول"
NEXT_EPISODE_FA = "قسمت دوم: خیزش هوشنگ"
TARGET_DURATION_MIN_SEC = 75.0
TARGET_DURATION_MAX_SEC = 90.0
PLANNED_DURATION_SEC = 88.0
STORY_DURATION_SEC = 82.0
END_CARD_DURATION_SEC = 6.0
DEFAULT_WIDTH = 1920
DEFAULT_HEIGHT = 1080
DEFAULT_FPS = 24
MAX_AUTO_RUNS = 10

_TOKEN_PATTERNS = [
    re.compile(r"hf_[A-Za-z0-9]{8,}"),
    re.compile(r"gh[pousr]_[A-Za-z0-9]{8,}"),
    re.compile(r"github_pat_[A-Za-z0-9_]{12,}"),
    re.compile(r"Bearer\s+[A-Za-z0-9._\-]{12,}", re.IGNORECASE),
]


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def ensure_dirs() -> None:
    for d in (DOCS_DIR, STATE_DIR, OUTPUT_DIR, CLIPS_DIR, AUDIO_DIR, BRANDING_DIR, TMP_DIR):
        d.mkdir(parents=True, exist_ok=True)


def redact_secrets(text: str) -> str:
    """Scrub secret tokens before printing logs or persisting JSON reports."""
    if not text:
        return text
    cleaned = str(text)
    for env_key in ("HF_TOKEN", "GH_TOKEN", "GITHUB_TOKEN"):
        val = os.environ.get(env_key, "")
        if val and len(val) >= 6:
            cleaned = cleaned.replace(val, f"[REDACTED_{env_key}]")
    for pat in _TOKEN_PATTERNS:
        cleaned = pat.sub("[REDACTED_TOKEN]", cleaned)
    return cleaned


def load_json(path: Path, default: Any = None) -> Any:
    if not path.exists():
        return default
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def save_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=2)
        fh.write("\n")
    tmp.replace(path)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def get_ffmpeg_exe() -> str:
    sys_ff = shutil.which("ffmpeg")
    if sys_ff:
        return sys_ff
    try:
        import imageio_ffmpeg  # type: ignore

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception as exc:
        raise RuntimeError(f"ffmpeg is not available: {exc}") from exc


def get_ffprobe_exe() -> str | None:
    return shutil.which("ffprobe")


def probe_media(path: Path) -> dict[str, Any]:
    """Return duration/resolution/stream info via ffprobe or ffmpeg stderr parsing."""
    if not path.exists() or path.stat().st_size == 0:
        return {"exists": False, "valid": False, "duration": 0.0, "width": 0, "height": 0, "has_video": False, "has_audio": False}

    ffprobe = get_ffprobe_exe()
    if ffprobe:
        cmd = [
            ffprobe,
            "-v",
            "error",
            "-show_entries",
            "format=duration:stream=codec_type,width,height,r_frame_rate,codec_name",
            "-of",
            "json",
            str(path),
        ]
        res = subprocess.run(cmd, capture_output=True, text=True, check=False)
        if res.returncode == 0:
            info = json.loads(res.stdout or "{}")
            streams = info.get("streams", [])
            v_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
            a_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)
            dur = float((info.get("format") or {}).get("duration") or 0.0)
            w = int(v_stream.get("width") or 0) if v_stream else 0
            h = int(v_stream.get("height") or 0) if v_stream else 0
            return {
                "exists": True,
                "valid": dur > 0 and (v_stream is not None or a_stream is not None),
                "duration": round(dur, 3),
                "width": w,
                "height": h,
                "has_video": v_stream is not None,
                "has_audio": a_stream is not None,
                "video_codec": v_stream.get("codec_name") if v_stream else None,
                "audio_codec": a_stream.get("codec_name") if a_stream else None,
                "size_bytes": path.stat().st_size,
            }

    # Fallback: parse `ffmpeg -i <path>`
    ffmpeg = get_ffmpeg_exe()
    res = subprocess.run([ffmpeg, "-hide_banner", "-i", str(path)], capture_output=True, text=True, check=False)
    text = (res.stdout or "") + "\n" + (res.stderr or "")
    dur = 0.0
    m_dur = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", text)
    if m_dur:
        dur = int(m_dur.group(1)) * 3600 + int(m_dur.group(2)) * 60 + float(m_dur.group(3))
    has_video = bool(re.search(r"Stream #\d+:\d+.*:\s*Video:", text))
    has_audio = bool(re.search(r"Stream #\d+:\d+.*:\s*Audio:", text))
    w, h = 0, 0
    m_res = re.search(r"Video:.*?(\d{2,5})x(\d{2,5})", text)
    if m_res:
        w, h = int(m_res.group(1)), int(m_res.group(2))
    return {
        "exists": True,
        "valid": dur > 0 and (has_video or has_audio),
        "duration": round(dur, 3),
        "width": w,
        "height": h,
        "has_video": has_video,
        "has_audio": has_audio,
        "video_codec": None,
        "audio_codec": None,
        "size_bytes": path.stat().st_size,
    }


def check_clip_has_motion(path: Path, min_mean_diff: float = 0.8) -> dict[str, Any]:
    """Verify a video clip has real frame-to-frame motion (rejects static slides/frozen frames)."""
    import numpy as np

    info = probe_media(path)
    if not info.get("valid") or not info.get("has_video") or info.get("duration", 0.0) < 0.8:
        return {"ok": False, "mean_diff": 0.0, "reason": "invalid_or_too_short", "media": info}

    ffmpeg = get_ffmpeg_exe()
    dur = float(info["duration"])
    sample_times = [round(dur * f, 3) for f in (0.12, 0.35, 0.58, 0.82)]
    frames = []
    sw, sh = 160, 90
    for ts in sample_times:
        cmd = [
            ffmpeg,
            "-hide_banner",
            "-loglevel",
            "error",
            "-ss",
            str(ts),
            "-i",
            str(path),
            "-frames:v",
            "1",
            "-vf",
            f"scale={sw}:{sh},format=gray",
            "-f",
            "rawvideo",
            "pipe:1",
        ]
        res = subprocess.run(cmd, capture_output=True, check=False)
        if res.returncode == 0 and len(res.stdout) == sw * sh:
            frames.append(np.frombuffer(res.stdout, dtype=np.uint8).astype(np.float32))

    if len(frames) < 2:
        return {"ok": False, "mean_diff": 0.0, "reason": "insufficient_decoded_frames", "media": info}

    diffs = [float(np.mean(np.abs(frames[i + 1] - frames[i]))) for i in range(len(frames) - 1)]
    mean_diff = sum(diffs) / len(diffs)
    max_diff = max(diffs)
    # Reject completely blank/black videos too
    mean_luma = float(sum(float(np.mean(f)) for f in frames) / len(frames))
    if mean_luma < 2.5:
        return {"ok": False, "mean_diff": round(mean_diff, 3), "mean_luma": round(mean_luma, 2), "reason": "near_black_clip", "media": info}
    ok = mean_diff >= min_mean_diff or max_diff >= (min_mean_diff * 1.6)
    return {
        "ok": ok,
        "mean_diff": round(mean_diff, 3),
        "max_diff": round(max_diff, 3),
        "mean_luma": round(mean_luma, 2),
        "reason": "ok" if ok else "static_or_frozen_frames",
        "media": info,
    }


def check_original_logo() -> dict[str, Any]:
    """Check whether assets/vangar_profile_logo.png exists without modifying it."""
    if not ORIGINAL_LOGO_PATH.exists():
        return {
            "status": "missing_original_asset",
            "path": "assets/vangar_profile_logo.png",
            "exists": False,
            "sha256": None,
            "width": None,
            "height": None,
            "note": "Original VANGAR logo PNG was not present in this repository; pipeline never fabricates or overwrites it.",
        }
    try:
        from PIL import Image

        with Image.open(ORIGINAL_LOGO_PATH) as im:
            w, h = im.size
        return {
            "status": "original_found",
            "path": "assets/vangar_profile_logo.png",
            "exists": True,
            "sha256": sha256_file(ORIGINAL_LOGO_PATH),
            "width": w,
            "height": h,
            "note": "Original logo preserved unmodified; aspect ratio and gold palette maintained in post-production overlays.",
        }
    except Exception as exc:
        return {
            "status": "invalid_original_asset",
            "path": "assets/vangar_profile_logo.png",
            "exists": True,
            "sha256": sha256_file(ORIGINAL_LOGO_PATH),
            "width": None,
            "height": None,
            "note": redact_secrets(f"Could not read original logo PNG: {exc}"),
        }


def find_font(bold: bool = False, extra_bold: bool = False) -> Path:
    if extra_bold:
        candidates = ["Vazirmatn-ExtraBold.ttf", "Vazirmatn-Black.ttf", "Vazirmatn-Bold.ttf"]
    elif bold:
        candidates = ["Vazirmatn-Bold.ttf", "Vazirmatn-SemiBold.ttf", "Vazirmatn-Regular.ttf"]
    else:
        candidates = ["Vazirmatn-Medium.ttf", "Vazirmatn-Regular.ttf", "Vazirmatn-Bold.ttf"]
    for name in candidates:
        p = FONTS_DIR / name
        if p.exists():
            return p
    raise FileNotFoundError(f"Vazirmatn Persian font not found under {FONTS_DIR}")
