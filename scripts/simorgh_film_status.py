#!/usr/bin/env python3
"""Publish a prompt-free Simorgh film generation status check."""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("usage: simorgh_film_status.py RESULT_JSON")
    path = Path(sys.argv[1])
    result = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {
        "status": "failed",
        "error": "generation did not produce a result file",
    }
    status = str(result.get("status") or "failed")
    safe = {
        "status": status,
        "request_id": result.get("request_id"),
        "provider": result.get("provider"),
        "provider_api": result.get("provider_api"),
        "duration_sec": result.get("duration_sec"),
        "width": result.get("width"),
        "height": result.get("height"),
        "size_bytes": result.get("size_bytes"),
        "error": result.get("error"),
        "provider_probes": result.get("provider_probes"),
    }
    summary = "```json\n" + json.dumps(safe, ensure_ascii=False, indent=2) + "\n```"
    payload = {
        "name": "simorgh-film-generation",
        "head_sha": os.environ["GITHUB_SHA"],
        "status": "completed",
        "conclusion": "success" if status == "completed" else "failure",
        "output": {
            "title": "Real Text-to-Video film generated" if status == "completed" else "Real Text-to-Video film failed",
            "summary": summary[:65000],
        },
    }
    check_path = Path("/tmp/simorgh-film-check.json")
    check_path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    repo = os.environ.get("GITHUB_REPOSITORY", "eafcmobil301-cell/arena-ai")
    subprocess.run(
        ["gh", "api", f"repos/{repo}/check-runs", "--input", str(check_path)],
        check=True,
        capture_output=True,
        text=True,
    )
    print(json.dumps({"status_published": True, "status": status}))


if __name__ == "__main__":
    main()