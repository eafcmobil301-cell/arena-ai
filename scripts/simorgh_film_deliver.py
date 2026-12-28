#!/usr/bin/env python3
"""Publish a generated Simorgh film and send its encrypted Relay response."""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from agent_relay_crypto import encrypt_payload  # noqa: E402
from simorgh_agent_relay import configured_agent_key  # noqa: E402
from simorgh_agent_reply import publish_artifact  # noqa: E402


def post_comment(repo: str, issue_number: int, body: str) -> None:
    subprocess.run(
        ["gh", "issue", "comment", str(issue_number), "--repo", repo, "--body", body],
        check=True,
        capture_output=True,
        text=True,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--request-id", required=True)
    parser.add_argument("--issue", type=int, default=0)
    parser.add_argument("--repo", default=os.environ.get("GITHUB_REPOSITORY", "eafcmobil301-cell/arena-ai"))
    parser.add_argument("--agent-id", default="arena-github-agent-01")
    parser.add_argument("--release-tag", default="simorgh-agent-artifacts")
    parser.add_argument("--result", type=Path)
    parser.add_argument("--progress-only", action="store_true")
    args = parser.parse_args()

    agent_key = configured_agent_key()
    if args.progress_only:
        payload = {
            "request_id": args.request_id,
            "stage": "video",
            "message": "در حال تولید ویدیوی واقعی با مدل Text-to-Video؛ این مرحله ممکن است چند دقیقه طول بکشد…",
            "progress": 0.32,
            "agent_id": args.agent_id,
        }
        if args.issue > 0:
            post_comment(
                args.repo,
                args.issue,
                "SIMORGH_PROGRESS_V1 " + encrypt_payload(payload, agent_key),
            )
        print(json.dumps({"progress_sent": args.issue > 0, "request_id": args.request_id}))
        return

    if not args.result or not args.result.is_file():
        raise SystemExit("result file is required")
    generated = json.loads(args.result.read_text(encoding="utf-8"))
    if generated.get("status") == "completed" and generated.get("artifact_path"):
        artifact_path = Path(str(generated["artifact_path"]))
        artifact = publish_artifact(
            artifact_path,
            args.request_id,
            args.repo,
            args.release_tag,
            agent_key=agent_key,
        )
        answer = (
            "ویدیوی واقعی با مدل Text-to-Video ساخته و فایل MP4 پیوست شد.\n"
            f"مدت: {generated.get('duration_sec')} ثانیه؛ "
            f"ابعاد: {generated.get('width')}×{generated.get('height')}؛ "
            f"ارائه‌دهنده: {generated.get('provider') or 'نامشخص'}."
        )
        result = {
            "status": "completed",
            "source": "simorgh-text-to-video",
            "summary": answer,
            "primary": artifact,
            "artifacts": [artifact],
            "video": {
                "provider": generated.get("provider"),
                "provider_api": generated.get("provider_api"),
                "duration_sec": generated.get("duration_sec"),
                "width": generated.get("width"),
                "height": generated.get("height"),
                "requested_duration_sec": generated.get("requested_duration_sec"),
            },
        }
    else:
        error = str(generated.get("error") or "unknown generation failure")
        answer = (
            "تولید ویدیوی واقعی ناموفق بود؛ هیچ فایل یا لینکی به‌عنوان خروجی ساخته نشد.\n"
            f"علت فنی: {error}"
        )
        result = {
            "status": "failed",
            "source": "simorgh-text-to-video",
            "error": error,
            "summary": answer,
        }

    payload = {
        "request_id": args.request_id,
        "answer": answer,
        "result": result,
        "agent_id": args.agent_id,
    }
    if args.issue > 0:
        post_comment(
            args.repo,
            args.issue,
            "SIMORGH_RELAY_V1 " + encrypt_payload(payload, agent_key),
        )
    safe_artifact = result.get("primary") if isinstance(result.get("primary"), dict) else {}
    print(
        json.dumps(
            {
                "answer_sent": args.issue > 0,
                "request_id": args.request_id,
                "status": result["status"],
                "artifact": {
                    "name": safe_artifact.get("name"),
                    "transport": safe_artifact.get("transport"),
                    "source_url": (
                    safe_artifact.get("source_url")
                    if not str(safe_artifact.get("source_url", "")).startswith(("data:", "github-blob://"))
                    else ""
                ),
                },
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()