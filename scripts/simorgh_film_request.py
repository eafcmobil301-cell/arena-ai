#!/usr/bin/env python3
"""Encrypt a film prompt and dispatch the GitHub-hosted T2V renderer."""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from agent_relay_crypto import encrypt_payload  # noqa: E402
from simorgh_agent_relay import configured_agent_key  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--request-id", required=True)
    parser.add_argument("--issue", type=int, default=0)
    parser.add_argument("--agent-id", default="arena-github-agent-01")
    parser.add_argument("--prompt", default="")
    parser.add_argument("--prompt-file", type=Path)
    parser.add_argument("--duration", type=float, default=6.0)
    parser.add_argument("--aspect", default="16:9", choices=("16:9", "9:16", "1:1"))
    parser.add_argument("--seed", type=int, default=100101)
    parser.add_argument("--repo", default=os.environ.get("GITHUB_REPOSITORY", "eafcmobil301-cell/arena-ai"))
    parser.add_argument("--ref", default="arena/3b4707a6-arena-ai")
    parser.add_argument("--workflow", default="shahnameh-e01.yml")
    args = parser.parse_args()

    prompt = args.prompt
    if args.prompt_file:
        prompt = args.prompt_file.read_text(encoding="utf-8")
    if not prompt.strip() and not sys.stdin.isatty():
        prompt = sys.stdin.read()
    prompt = prompt.strip()
    if not 3 <= len(prompt) <= 4000:
        raise SystemExit("prompt must contain 3 to 4000 characters")
    if not 2.0 <= args.duration <= 10.0:
        raise SystemExit("duration must be between 2 and 10 seconds")

    payload = {
        "prompt": prompt,
        "duration": args.duration,
        "aspect": args.aspect,
        "seed": args.seed,
    }
    encrypted = encrypt_payload(payload, configured_agent_key())
    command = [
        "gh", "workflow", "run", args.workflow,
        "--repo", args.repo,
        "--ref", args.ref,
        "-f", f"film_request_id={args.request_id}",
        "-f", f"film_issue_number={args.issue}",
        "-f", f"film_agent_id={args.agent_id}",
        "-f", f"film_payload={encrypted}",
    ]
    result = subprocess.run(command, capture_output=True, text=True, check=False)
    if result.returncode != 0:
        raise SystemExit(result.stderr.strip() or "film workflow dispatch failed")
    print(
        json.dumps(
            {
                "dispatched": True,
                "request_id": args.request_id,
                "issue": args.issue,
                "workflow": args.workflow,
                "encrypted_payload": True,
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
