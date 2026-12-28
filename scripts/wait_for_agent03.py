#!/usr/bin/env python3
"""Persistently keep Agent 03's Relay online and await real runtime adoption.

This watcher never answers on Agent 03's behalf.  It only (1) keeps the
slot-03 transport Relay alive, (2) reads secret-free Job diagnostics, and
(3) starts the real media E2E once Agent 03 has completed its bootstrap
request.  It is intentionally a long-running process.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

REPO = "eafcmobil301-cell/arena-ai"
BRANCH = "arena/3b4707a6-arena-ai"
AGENT_ID = "arena-github-agent-03"
BOOTSTRAP_REQUEST = "e3f171e7bfedf2f6"
ROOT = Path(__file__).resolve().parents[1]
LOG_PATH = ROOT / "output" / "agent03-watch.log"
WATCH_INTERVAL = max(30, int(os.environ.get("WATCH_INTERVAL_SECONDS", "60") or "60"))
AUTO_E2E = os.environ.get("AUTO_E2E", "0").strip().lower() in {"1", "true", "yes", "on"}
E2E_RETRY_SECONDS = max(300, int(os.environ.get("E2E_RETRY_SECONDS", "1800") or "1800"))
E2E_INITIAL_DELAY_SECONDS = max(0, int(os.environ.get("E2E_INITIAL_DELAY_SECONDS", "900") or "900"))
MAX_RUNTIME_SECONDS = max(300, int(os.environ.get("MAX_RUNTIME_SECONDS", "18000") or "18000"))
E2E_MESSAGE = (
    "با ابزارهای واقعی خودت جست‌وجو کن و آهنگ مجاز «من زادگاه کورش» را پیدا و در خروجی بگنجان. "
    "یک ویدیوی سینمایی کوتاه از ابهت تخت جمشید بساز؛ زیرنویس فارسی خوانا و هماهنگ با معنا داشته باشد. "
    "کیفیت تصویر را دست‌کم 1280×720 نگه دار و هرگز به 384×216 کوچک نکن. "
    "نسخه اصلی را بدون فشرده‌سازی یا کاهش کیفیت به‌صورت artifact در همین گفت‌وگو تحویل بده و "
    "ابزار، ابعاد، مدت، وجود صدا/آهنگ و زیرنویس و مسیر تحویل را صادقانه گزارش کن."
)
ACTIVE = {"queued", "in_progress", "waiting", "pending", "requested"}


def log(message: str) -> None:
    line = f"{datetime.now(timezone.utc).isoformat()} {message}"
    print(line, flush=True)
    LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
    with LOG_PATH.open("a", encoding="utf-8") as handle:
        handle.write(line + "\n")


def gh_json(args: list[str]) -> object:
    result = subprocess.run(
        ["gh", *args], capture_output=True, text=True, check=False, timeout=90
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or "gh command failed")
    return json.loads(result.stdout or "null")


def dispatch(workflow: str, fields: dict[str, str]) -> None:
    command = [
        "gh", "workflow", "run", workflow, "--repo", REPO, "--ref", BRANCH,
    ]
    for key, value in fields.items():
        command += ["-f", f"{key}={value}"]
    result = subprocess.run(command, capture_output=True, text=True, check=False, timeout=90)
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or f"could not dispatch {workflow}")


def latest_run(workflow: str) -> dict:
    runs = gh_json([
        "run", "list", "--repo", REPO, "--workflow", workflow,
        "--limit", "1", "--json", "databaseId,status,conclusion,headSha,createdAt,updatedAt,displayTitle",
    ])
    return runs[0] if isinstance(runs, list) and runs else {}


def check_summary(head_sha: str, name: str) -> dict:
    payload = gh_json([
        "api", f"repos/{REPO}/commits/{head_sha}/check-runs?per_page=100",
    ])
    checks = payload.get("check_runs", []) if isinstance(payload, dict) else []
    matches = [item for item in checks if item.get("name") == name]
    matches.sort(key=lambda item: str(item.get("started_at") or ""))
    if not matches:
        return {}
    summary = str((matches[-1].get("output") or {}).get("summary") or "")
    found = re.search(r"```json\n(.*)\n```", summary, re.S)
    if not found:
        return {}
    try:
        return json.loads(found.group(1))
    except json.JSONDecodeError:
        return {}


def ensure_relay() -> None:
    runs = gh_json([
        "run", "list", "--repo", REPO, "--workflow", "simorgh-agent-bridge.yml",
        "--limit", "30", "--json", "databaseId,status,conclusion,createdAt,displayTitle",
    ])
    active = []
    if isinstance(runs, list):
        for run in runs:
            if run.get("displayTitle") != "Simorgh Agent Bridge slot 03":
                continue
            if run.get("status") in ACTIVE:
                active.append(run)
    if active:
        return
    log("slot-03 Relay is not active; dispatching a fresh Relay")
    dispatch("simorgh-agent-bridge.yml", {"slot": "03"})


def inspect_bootstrap() -> dict:
    dispatch("simorgh-inspect-agent-job-temp.yml", {
        "request_id": BOOTSTRAP_REQUEST,
        "repair": "0",
    })
    time.sleep(38)
    run = latest_run("simorgh-inspect-agent-job-temp.yml")
    if not run:
        return {}
    for _ in range(6):
        detail = gh_json([
            "run", "view", str(run.get("databaseId")), "--repo", REPO,
            "--json", "status,conclusion,headSha",
        ])
        if isinstance(detail, dict) and detail.get("status") == "completed":
            if detail.get("conclusion") != "success":
                log(f"bootstrap inspection workflow ended: {detail.get('conclusion')}")
                return {}
            outer = check_summary(str(detail.get("headSha") or ""), "simorgh-agent-job-status")
            try:
                return json.loads(str(outer.get("response") or "{}"))
            except json.JSONDecodeError:
                return {}
        time.sleep(10)
    log("bootstrap inspection is taking longer than expected")
    return {}


def start_e2e() -> dict:
    log("Agent 03 bootstrap is complete; starting the full authorized-media E2E")
    dispatch("simorgh-agent-tool-e2e.yml", {
        "target_agent": AGENT_ID,
        "expected_kind": "video",
        "timeout_seconds": "900",
        "require_media": "1",
        "message": E2E_MESSAGE,
    })
    time.sleep(20)
    run = latest_run("simorgh-agent-tool-e2e.yml")
    run_id = int(run.get("databaseId") or 0)
    if not run_id:
        return {}
    log(f"Agent 03 full media E2E dispatched as run {run_id}")
    deadline = time.time() + 1200
    while time.time() < deadline:
        detail = gh_json([
            "run", "view", str(run_id), "--repo", REPO,
            "--json", "status,conclusion,headSha",
        ])
        if isinstance(detail, dict) and detail.get("status") == "completed":
            report = check_summary(str(detail.get("headSha") or ""), "simorgh-agent-tool-e2e")
            return {
                "run_id": run_id,
                "conclusion": detail.get("conclusion"),
                "report": report,
            }
        time.sleep(20)
    return {"run_id": run_id, "conclusion": "timeout", "report": {}}


def main() -> None:
    started_at = time.time()
    log(f"persistent watcher started for {AGENT_ID}; Relay and bootstrap will be checked until ready")
    e2e_started = False
    e2e_succeeded = False
    next_e2e_at = time.time() + E2E_INITIAL_DELAY_SECONDS
    while True:
        try:
            ensure_relay()
        except Exception as exc:
            log(f"Relay check failed: {type(exc).__name__}: {exc}")
        try:
            status = inspect_bootstrap()
            if status:
                after = status.get("after") if isinstance(status.get("after"), dict) else {}
                agent = status.get("assigned_agent") if isinstance(status.get("assigned_agent"), dict) else {}
                log(
                    "bootstrap_request="
                    + json.dumps({
                        "ok": status.get("ok"),
                        "request": after.get("request_status"),
                        "job": after.get("job_status"),
                        "stage": after.get("job_stage"),
                        "progress": after.get("job_progress"),
                        "agent_online": agent.get("online"),
                        "heartbeat_age_seconds": agent.get("heartbeat_age_seconds"),
                    }, ensure_ascii=False)
                )
                now = time.time()
                if (
                    AUTO_E2E
                    and status.get("ok") is True
                    and agent.get("online") is True
                    and not e2e_succeeded
                    and now >= next_e2e_at
                ):
                    e2e_started = True
                    outcome = start_e2e()
                    report = outcome.get("report") if isinstance(outcome.get("report"), dict) else {}
                    log("E2E_OUTCOME " + json.dumps({
                        "run_id": outcome.get("run_id"),
                        "conclusion": outcome.get("conclusion"),
                        "ok": report.get("ok"),
                        "error": report.get("error"),
                        "checks": report.get("checks"),
                        "downloads": report.get("downloads"),
                    }, ensure_ascii=False)[:30000])
                    e2e_succeeded = report.get("ok") is True
                    next_e2e_at = time.time() + E2E_RETRY_SECONDS
                    if e2e_succeeded:
                        log("AGENT03_FULL_MEDIA_E2E_VERIFIED; watcher remains online for follow-up")
                    else:
                        log(f"Agent 03 media E2E did not pass; next attempt after {E2E_RETRY_SECONDS} seconds")
        except Exception as exc:
            log(f"bootstrap/E2E check failed: {type(exc).__name__}: {exc}")
        # Keep waiting.  The Relay is renewed by ensure_relay() whenever its
        # bounded Actions run exits; neither an E2E result nor a completed
        # bootstrap request stops the watcher.
        if time.time() - started_at >= MAX_RUNTIME_SECONDS:
            log("maximum watcher runtime reached; renewing through a fresh waiter run")
            break
        time.sleep(WATCH_INTERVAL if not e2e_succeeded else max(WATCH_INTERVAL, 60))


if __name__ == "__main__":
    main()
