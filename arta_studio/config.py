"""Runtime paths and limits for Simorgh Studio."""

from __future__ import annotations

import os
from pathlib import Path

PACKAGE_DIR = Path(__file__).resolve().parent
REPO_ROOT = PACKAGE_DIR.parent
DATA_DIR = Path(os.environ.get("ARTA_DATA_DIR", PACKAGE_DIR / "data")).resolve()
UPLOAD_DIR = DATA_DIR / "uploads"
OUTPUT_DIR = DATA_DIR / "outputs"
JOB_DIR = DATA_DIR / "jobs"
REPO_DIR = DATA_DIR / "repos"
MUSIC_DIR = DATA_DIR / "music"
TMP_DIR = DATA_DIR / "tmp"
FONT_DIR = REPO_ROOT / "assets" / "fonts"
STATIC_DIR = PACKAGE_DIR / "static"

MAX_UPLOAD_BYTES = int(os.environ.get("ARTA_MAX_UPLOAD_MB", "500")) * 1024 * 1024
MAX_VIDEO_SECONDS = float(os.environ.get("ARTA_MAX_VIDEO_SECONDS", "900"))
JOB_WORKERS = max(1, int(os.environ.get("ARTA_JOB_WORKERS", "2")))

ALLOWED_MEDIA_EXTENSIONS = {
    ".mp4",
    ".mov",
    ".mkv",
    ".webm",
    ".avi",
    ".m4v",
    ".mp3",
    ".wav",
    ".m4a",
    ".aac",
    ".ogg",
    ".jpg",
    ".jpeg",
    ".png",
    ".webp",
    ".gif",
    ".srt",
}


def ensure_data_dirs() -> None:
    for directory in (DATA_DIR, UPLOAD_DIR, OUTPUT_DIR, JOB_DIR, REPO_DIR, MUSIC_DIR, TMP_DIR):
        directory.mkdir(parents=True, exist_ok=True)
