#!/usr/bin/env python3
"""Generate one real text-to-video clip for a Simorgh film request.

The prompt is supplied only as a SIMORGH_RELAY_V1 encrypted payload.  It is
never printed, stored in Git, or copied into workflow logs.  Generation uses
the same free public Hugging Face ZeroGPU text-to-video Spaces as the VANGAR
pipeline and returns an honest failure when no real clip can be produced.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from agent_relay_crypto import decrypt_payload  # noqa: E402
from common import get_ffmpeg_exe, probe_media, redact_secrets, sha256_file, utc_now_iso  # noqa: E402
from simorgh_agent_relay import configured_agent_key  # noqa: E402
import generate_shots  # noqa: E402

ASPECTS = {
    "16:9": (768, 448),
    "9:16": (448, 768),
    "1:1": (640, 640),
}
NEGATIVE_PROMPT = (
    "text, subtitles, captions, logo, watermark, signature, letters, modern objects, "
    "cartoon, anime, plastic skin, deformed face, extra limbs, duplicate characters, "
    "static frame, freeze frame, slideshow, Ken Burns zoom on still image, blurry, "
    "jitter, flicker, low resolution"
)


def safe_request_id(value: str) -> str:
    value = value.strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", value):
        raise ValueError("invalid request_id")
    return value


def load_payload() -> dict:
    encoded = os.environ.get("SIMORGH_FILM_PAYLOAD", "").strip()
    if not encoded:
        raise ValueError("SIMORGH_FILM_PAYLOAD is required")
    payload = decrypt_payload(encoded, configured_agent_key())
    if not isinstance(payload, dict):
        raise ValueError("film payload must be an object")
    return payload


def write_result(path: Path, result: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def normalize_video(source: Path, destination: Path) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    command = [
        get_ffmpeg_exe(),
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(source),
        "-an",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "20",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        str(destination),
    ]
    subprocess.run(command, check=True, timeout=180)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--request-id", required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--result", type=Path, required=True)
    args = parser.parse_args()

    request_id = safe_request_id(args.request_id)
    base_result = {
        "status": "failed",
        "request_id": request_id,
        "generated_at_utc": utc_now_iso(),
        "artifact_path": "",
    }
    try:
        payload = load_payload()
        prompt = str(payload.get("prompt") or "").strip()
        if not 3 <= len(prompt) <= 4000:
            raise ValueError("prompt must contain 3 to 4000 characters")
        duration = max(2.0, min(10.0, float(payload.get("duration") or 6.0)))
        aspect = str(payload.get("aspect") or "16:9").strip()
        if aspect not in ASPECTS:
            raise ValueError("aspect must be 16:9, 9:16, or 1:1")
        width, height = ASPECTS[aspect]
        seed = int(payload.get("seed") or 100101)

        with tempfile.TemporaryDirectory(prefix="simorgh-film-generate-") as temp_dir:
            work = Path(temp_dir)
            shotlist = {
                "shots": [
                    {
                        "id": "F01",
                        "kind": "text_to_video",
                        "prompt": prompt,
                        "negative_prompt": NEGATIVE_PROMPT,
                        "width_request": width,
                        "height_request": height,
                        "gen_duration_sec": duration,
                        "seed": seed,
                        "status": "pending",
                        "attempts": 0,
                    }
                ]
            }
            (work / "shotlist.json").write_text(
                json.dumps(shotlist, ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8",
            )
            generate_shots.SHOTLIST_PATH = work / "shotlist.json"
            generate_shots.CLIPS_DIR = work / "clips"
            summary = generate_shots.generate_missing_shots(max_new_shots=1)
            updated = json.loads((work / "shotlist.json").read_text(encoding="utf-8"))
            shot = (updated.get("shots") or [{}])[0]
            source = work / "clips" / "F01.mp4"
            if not source.is_file() or source.stat().st_size <= 0:
                error = str(
                    shot.get("last_error")
                    or summary.get("blocked_reason")
                    or "No text-to-video provider returned a real video clip"
                )
                base_result.update(
                    {
                        "error": redact_secrets(error)[:700],
                        "provider_probes": summary.get("space_probes") or [],
                    }
                )
                write_result(args.result, base_result)
                print(json.dumps({"status": "failed", "request_id": request_id, "error": base_result["error"]}, ensure_ascii=False))
                return

            normalize_video(source, args.output)
            media = probe_media(args.output)
            if not media.get("valid") or not media.get("has_video"):
                raise RuntimeError("generated clip failed media validation")
            digest = sha256_file(args.output)
            base_result.update(
                {
                    "status": "completed",
                    "artifact_path": str(args.output),
                    "provider": str(shot.get("provider_space") or ""),
                    "provider_api": str(shot.get("provider_api") or ""),
                    "requested_duration_sec": duration,
                    "duration_sec": media.get("duration"),
                    "width": media.get("width"),
                    "height": media.get("height"),
                    "size_bytes": args.output.stat().st_size,
                    "sha256": digest,
                    "aspect": aspect,
                    "provider_probes": summary.get("space_probes") or [],
                }
            )
            write_result(args.result, base_result)
            print(
                json.dumps(
                    {
                        "status": "completed",
                        "request_id": request_id,
                        "provider": base_result["provider"],
                        "duration_sec": base_result["duration_sec"],
                        "width": base_result["width"],
                        "height": base_result["height"],
                        "size_bytes": base_result["size_bytes"],
                    },
                    ensure_ascii=False,
                )
            )
    except Exception as exc:
        base_result["error"] = redact_secrets(f"{type(exc).__name__}: {exc}")[:700]
        write_result(args.result, base_result)
        print(json.dumps({"status": "failed", "request_id": request_id, "error": base_result["error"]}, ensure_ascii=False))


if __name__ == "__main__":
    main()