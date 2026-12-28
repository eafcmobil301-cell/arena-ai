"""Bounded, cached video-frame access for the software renderer.

FFmpeg decodes a source clip once into a small JPEG sequence.  The renderer can
then treat real stock footage like any other visual layer, adding its own crop,
motion, typography and transitions instead of using a static placeholder.
"""

from __future__ import annotations

import hashlib
import subprocess
import threading
from pathlib import Path

from PIL import Image, ImageOps

from .config import TMP_DIR
from .media import ffmpeg_exe

_LOCK = threading.RLock()
_SEQUENCES: dict[str, list[Path]] = {}


def _sequence(path: Path, *, fps: int = 24, width: int = 640) -> list[Path]:
    key = f"{path.resolve()}|{path.stat().st_mtime_ns}|{fps}|{width}"
    digest = hashlib.sha256(key.encode("utf-8")).hexdigest()[:18]
    with _LOCK:
        cached = _SEQUENCES.get(digest)
        if cached is not None:
            return cached
        directory = TMP_DIR / "video-frames" / digest
        directory.mkdir(parents=True, exist_ok=True)
        frames = sorted(directory.glob("frame-*.jpg"))
        if not frames:
            pattern = directory / "frame-%05d.jpg"
            command = [
                ffmpeg_exe(), "-hide_banner", "-y", "-loglevel", "error",
                "-i", str(path),
                "-vf", f"fps={fps},scale={width}:-2:flags=lanczos",
                "-q:v", "4",
                str(pattern),
            ]
            try:
                subprocess.run(command, capture_output=True, timeout=90, check=False)
            except Exception:
                pass
            frames = sorted(directory.glob("frame-*.jpg"))
        _SEQUENCES[digest] = frames
        return frames


def video_frame(path: str | Path, seconds: float, width: int, height: int) -> Image.Image | None:
    """Return one fitted source frame, with restrained push-in motion."""
    source = Path(path)
    if not source.is_file():
        return None
    frames = _sequence(source)
    if not frames:
        return None
    index = int(max(0.0, seconds) * 24) % len(frames)
    try:
        frame = Image.open(frames[index]).convert("RGB")
    except Exception:
        return None
    fitted = ImageOps.fit(frame, (max(16, width), max(16, height)), method=Image.Resampling.LANCZOS)
    # Very small movement keeps a source clip visually alive even between its
    # decoded frames and ties it to the editorial camera language.
    zoom = 1.018 + 0.012 * ((seconds * 0.5) % 1.0)
    crop_w = max(16, int(fitted.width / zoom))
    crop_h = max(16, int(fitted.height / zoom))
    x = int((fitted.width - crop_w) * (0.35 + 0.30 * ((seconds * 0.25) % 1.0)))
    y = int((fitted.height - crop_h) * 0.5)
    return fitted.crop((x, y, x + crop_w, y + crop_h)).resize(
        (width, height), Image.Resampling.BICUBIC
    )


def clear_video_frame_cache() -> None:
    _SEQUENCES.clear()