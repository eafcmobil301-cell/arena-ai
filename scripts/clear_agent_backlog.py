#!/usr/bin/env python3
"""Fail stale pending bridge work that blocks selected Agents' capacity."""
from __future__ import annotations

import base64
import json
import os
import urllib.parse
import urllib.request
from pathlib import Path

HOST = os.environ.get("ARTA_CPANEL_HOST", "765433128.cloudylink.com")
USER = os.environ.get("ARTA_CPANEL_USER", "unsite")
PASSWORD = os.environ.get("ARTA_CPANEL_PASS", "")
DATA_DIR = os.environ.get("ARTA_DATA_DIR", "/home/unsite/arta-studio-data-3b4707a6")
TARGETS = {item.strip() for item in os.environ.get("TARGET_AGENTS", "").split(",") if item.strip()}
KEEP = {item.strip() for item in os.environ.get("KEEP_REQUEST_IDS", "").split(",") if item.strip()}
DRY_RUN = os.environ.get("DRY_RUN", "") == "1"
REPORT_PATH = Path("/tmp/agent-backlog-report.json")


def cpanel(path: str, *, data: bytes | None = None) -> dict:
    request = urllib.request.Request(
        f"https://{HOST}:2083/execute/Fileman/{path}",
        data=data,
        headers={"Authorization": "Basic " + base64.b64encode(f"{USER}:{PASSWORD}".encode()).decode()},
    )
    with urllib.request.urlopen(request, timeout=90) as response:
        return json.loads(response.read().decode("utf-8", errors="replace"))


def read_state() -> dict:
    query = urllib.parse.urlencode({"dir": DATA_DIR, "file": "state.json"})
    payload = cpanel("get_file_content?" + query)
    if payload.get("status") != 1:
        detail = payload.get("errors") or payload.get("messages") or payload.get("error") or "no error detail"
        raise RuntimeError("protected state read failed: " + str(detail)[:500])
    return json.loads(str((payload.get("data") or {}).get("content") or "{}"))


def main() -> None:
    if not PASSWORD:
        raise SystemExit("ARTA_CPANEL_PASS is not configured")
    if not TARGETS:
        raise SystemExit("TARGET_AGENTS is empty")
    state = read_state()
    failed = []
    kept = []
    for request_id, request in (state.get("requests") or {}).items():
        if not isinstance(request, dict):
            continue
        assigned = str(request.get("assigned_agent_id") or "")
        if assigned not in TARGETS or str(request.get("route") or "") != "assistant":
            continue
        status = str(request.get("status") or "")
        if status not in {"pending", "claimed"}:
            continue
        if request_id in KEEP:
            kept.append({"request_id": request_id, "agent_id": assigned, "status": status})
            continue
        request["status"] = "failed"
        request["error"] = "stale backlog cleared by manager before live test"
        failed.append({"request_id": request_id, "agent_id": assigned, "previous_status": status})
    failed_ids = {item["request_id"] for item in failed}
    for job in (state.get("jobs") or {}).values():
        if not isinstance(job, dict) or str(job.get("request_id") or "") not in failed_ids:
            continue
        if str(job.get("status") or "") in {"completed", "failed"}:
            continue
        job["status"] = "failed"
        job["error"] = "stale backlog cleared by manager before live test"
    if failed and not DRY_RUN:
        content = json.dumps(state, ensure_ascii=False, separators=(",", ":"))
        body = urllib.parse.urlencode({"dir": DATA_DIR, "file": "state.json", "content": content}).encode()
        saved = cpanel("save_file_content", data=body)
        if saved.get("status") != 1:
            raise RuntimeError("protected state write failed")
    report = {
        "ok": True,
        "dry_run": DRY_RUN,
        "targets": sorted(TARGETS),
        "keep": sorted(KEEP),
        "failed_count": len(failed),
        "failed": failed[:100],
        "kept": kept,
        "secret_exposed": False,
    }
    REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        report = {"ok": False, "error": f"{type(exc).__name__}: {exc}", "secret_exposed": False}
        REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        print(json.dumps(report, ensure_ascii=False, indent=2))
        raise
