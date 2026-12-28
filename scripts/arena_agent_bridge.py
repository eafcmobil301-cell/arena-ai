#!/usr/bin/env python3
"""Heartbeat + inbox watcher used by the connected Arena coding agent.

This process does not invent answers.  It only keeps the local bridge online
and prints pending user requests so the connected agent can read, research,
run tools and submit a real response through the authenticated response API.
"""

from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
DATA_DIR = Path(os.environ.get("ARTA_DATA_DIR", REPO / "arta_studio" / "data")).resolve()
BASE = os.environ.get("ARTA_BRIDGE_URL", "http://127.0.0.1:8001").rstrip("/")


def request(path: str, *, key: str, method: str = "GET", payload: dict | None = None) -> dict:
    data = json.dumps(payload or {}, ensure_ascii=False).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(
        BASE + path,
        data=data,
        method=method,
        headers={
            "Content-Type": "application/json",
            "X-ARTA-Agent-Key": key,
        },
    )
    with urllib.request.urlopen(req, timeout=12) as response:
        return json.loads(response.read().decode("utf-8", errors="replace"))


def main() -> int:
    key_path = DATA_DIR / "bridge" / "agent-key"
    for _ in range(60):
        if key_path.is_file():
            break
        time.sleep(0.5)
    if not key_path.is_file():
        print("ARTA bridge key is not available", file=sys.stderr, flush=True)
        return 1
    key = key_path.read_text(encoding="utf-8").strip()
    print(f"Arena Agent bridge connected to {BASE}", flush=True)
    seen: set[str] = set()
    while True:
        try:
            request("/api/agent-bridge/heartbeat", key=key, method="POST", payload={})
            inbox = request("/api/agent-bridge/inbox", key=key)
            for item in inbox.get("requests") or []:
                request_id = str(item.get("id") or "")
                if not request_id or request_id in seen:
                    continue
                seen.add(request_id)
                claimed = request(
                    f"/api/agent-bridge/requests/{request_id}/claim",
                    key=key,
                    method="POST",
                    payload={},
                ).get("request") or item
                print("ARTA_REQUEST " + json.dumps(claimed, ensure_ascii=False), flush=True)
        except urllib.error.HTTPError as exc:
            print(f"bridge HTTP {exc.code}: {exc.read(200).decode(errors='replace')}", flush=True)
        except Exception as exc:
            print(f"bridge reconnect: {type(exc).__name__}: {exc}", flush=True)
        time.sleep(1.0)


if __name__ == "__main__":
    raise SystemExit(main())