#!/usr/bin/env python3
"""Local fail-safe for the persistent Agent 03 GitHub Actions waiter.

The Actions waiter is the primary supervisor and renews itself before the
hosted job timeout.  This small independent watchdog only replaces that
waiter if it disappears; it never starts a second waiter while one is active.
Run it in a persistent process and stop it explicitly when the operator says
"استوپ".
"""
from __future__ import annotations

import json
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path

REPO = "eafcmobil301-cell/arena-ai"
BRANCH = "arena/3b4707a6-arena-ai"
WORKFLOW = "simorgh-agent-bridge.yml"
WAITER_TITLE = "Simorgh Agent Bridge slot wait03"
ACTIVE = {"queued", "in_progress", "waiting", "pending", "requested"}
INTERVAL_SECONDS = 60
LOG_PATH = Path(__file__).resolve().parents[1] / "output" / "agent03-keepalive.log"


def log(message: str) -> None:
    line = f"{datetime.now(timezone.utc).isoformat()} {message}"
    print(line, flush=True)
    LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
    with LOG_PATH.open("a", encoding="utf-8") as handle:
        handle.write(line + "\n")


def active_waiter() -> dict:
    result = subprocess.run(
        [
            "gh", "run", "list", "--repo", REPO, "--workflow", WORKFLOW,
            "--limit", "30", "--json",
            "databaseId,status,conclusion,displayTitle,createdAt,updatedAt",
        ],
        capture_output=True,
        text=True,
        check=False,
        timeout=90,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or "could not list bridge runs")
    runs = json.loads(result.stdout or "[]")
    matches = [
        run for run in runs
        if run.get("displayTitle") == WAITER_TITLE and run.get("status") in ACTIVE
    ]
    matches.sort(key=lambda run: str(run.get("createdAt") or ""), reverse=True)
    return matches[0] if matches else {}


def start_waiter() -> None:
    result = subprocess.run(
        [
            "gh", "workflow", "run", WORKFLOW, "--repo", REPO,
            "--ref", BRANCH, "-f", "slot=wait03",
        ],
        capture_output=True,
        text=True,
        check=False,
        timeout=90,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or "could not dispatch waiter")


def main() -> None:
    log("independent Agent 03 waiter keepalive started")
    failures = 0
    while True:
        try:
            waiter = active_waiter()
            if waiter:
                log(
                    "waiter_active "
                    + json.dumps({
                        "run_id": waiter.get("databaseId"),
                        "status": waiter.get("status"),
                        "updated_at": waiter.get("updatedAt"),
                    })
                )
                failures = 0
            else:
                log("no active Agent 03 waiter found; dispatching a replacement")
                start_waiter()
                failures = 0
        except Exception as exc:
            failures += 1
            log(f"keepalive check failed ({failures}): {type(exc).__name__}: {exc}")
        time.sleep(INTERVAL_SECONDS)


if __name__ == "__main__":
    main()
