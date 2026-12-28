#!/usr/bin/env python3
"""Print decrypted Simorgh commands relayed through encrypted GitHub issues.

Run this beside the connected tool-using Agent.  Each SIMORGH_REQUEST line is
a real command from the originating Simorgh conversation; execute it with the
Agent's own tools, then answer through ``simorgh_agent_reply.py``.
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from agent_relay_crypto import decrypt_payload  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", default="eafcmobil301-cell/arena-ai")
    parser.add_argument("--agent-id", default=os.environ.get("SIMORGH_AGENT_ID", "simorgh-tool-agent"))
    parser.add_argument("--interval", type=float, default=6.0)
    parser.add_argument(
        "--skip-existing",
        action="store_true",
        help="Prime the seen-set with current Issues and print only new commands.",
    )
    parser.add_argument(
        "--agent-key-file",
        type=Path,
        default=ROOT / "arta_studio/data/public-bridge/agent-key",
    )
    args = parser.parse_args()
    agent_key = args.agent_key_file.read_text(encoding="utf-8").strip()
    owner, _, repo = args.repo.partition("/")
    query = (
        'query { repository(owner: "' + owner + '", name: "' + repo + '") '
        '{ issues(states: OPEN, first: 100, orderBy: {field: CREATED_AT, direction: DESC}) '
        '{ nodes { number title body createdAt } } } }'
    )
    seen: set[int] = set()
    started_at = datetime.now(timezone.utc)
    first_poll = True
    print("SIMORGH_MONITOR_READY", flush=True)
    while True:
        try:
            result = subprocess.run(
                ["gh", "api", "graphql", "-f", f"query={query}"],
                capture_output=True,
                text=True,
                check=False,
            )
            if result.returncode != 0:
                print("SIMORGH_MONITOR_ERROR " + (result.stderr.strip() or "GitHub API error"), flush=True)
            else:
                payload = json.loads(result.stdout or "{}")
                issues = (
                    ((payload.get("data") or {}).get("repository") or {})
                    .get("issues", {})
                    .get("nodes", [])
                )
                if payload.get("errors"):
                    print("SIMORGH_MONITOR_ERROR " + json.dumps(payload["errors"], ensure_ascii=False), flush=True)
                for issue in issues if isinstance(issues, list) else []:
                    number = int(issue.get("number") or 0)
                    title = str(issue.get("title") or "")
                    if number in seen or not (
                        title.startswith("SIMORGH-REQ-")
                        or title.startswith("SIMORGH-CMD-")
                    ):
                        continue
                    if first_poll and args.skip_existing:
                        created_raw = str(issue.get("createdAt") or "")
                        try:
                            created_at = datetime.fromisoformat(created_raw.replace("Z", "+00:00"))
                        except ValueError:
                            created_at = started_at
                        if created_at <= started_at:
                            seen.add(number)
                            continue
                    payload = decrypt_payload(str(issue.get("body") or ""), agent_key)
                    payload["issue_number"] = number
                    seen.add(number)
                    assigned = str(payload.get("assigned_agent_id") or "")
                    if assigned and assigned != args.agent_id:
                        # The Agent manager assigned this Job elsewhere.  Never
                        # let every connected Agent rush to execute it.
                        print(
                            "SIMORGH_SKIP_ASSIGNED "
                            + json.dumps({"request_id": payload.get("request_id"), "assigned_agent_id": assigned}, ensure_ascii=False),
                            flush=True,
                        )
                        continue
                    payload["agent_id"] = args.agent_id
                    print("SIMORGH_REQUEST " + json.dumps(payload, ensure_ascii=False), flush=True)
                first_poll = False
        except Exception as exc:
            print(f"SIMORGH_MONITOR_ERROR {type(exc).__name__}: {exc}", flush=True)
        time.sleep(max(3.0, args.interval))


if __name__ == "__main__":
    main()