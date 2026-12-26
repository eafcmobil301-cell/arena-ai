#!/usr/bin/env python3
"""Permanently remove selected Simorgh fleet Agents and revoke their access.

This is an operator-only maintenance tool.  It uses the protected cPanel
credential from the GitHub Actions environment and never prints it.  A
``revoked_agents`` tombstone is kept separately from the public Agent record,
so deleting the record cannot be undone by a later shared-key heartbeat.
"""
from __future__ import annotations

import base64
import json
import os
import time
import urllib.parse
import urllib.request
from pathlib import Path

HOST = os.environ.get("ARTA_CPANEL_HOST", "765433128.cloudylink.com")
CPANEL_USER = os.environ.get("ARTA_CPANEL_USER", "unsite")
CPANEL_PASS = os.environ["ARTA_CPANEL_PASS"]
DATA_DIR = os.environ.get("ARTA_DATA_DIR", "/home/unsite/arta-studio-data-3b4707a6")
AUTH = "Basic " + base64.b64encode(f"{CPANEL_USER}:{CPANEL_PASS}".encode()).decode()
MODE = os.environ.get("REVOKE_MODE", "inspect").strip().lower()
TARGETS = [
    item.strip()
    for item in os.environ.get(
        "REVOKE_AGENT_IDS", "arena-github-agent-03,arena-github-agent-04"
    ).split(",")
    if item.strip()
]


def cpanel_read(name: str) -> dict:
    query = urllib.parse.urlencode({"dir": DATA_DIR, "file": name})
    request = urllib.request.Request(
        f"https://{HOST}:2083/execute/Fileman/get_file_content?{query}",
        headers={"Authorization": AUTH},
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        payload = json.loads(response.read().decode("utf-8"))
    if payload.get("status") != 1:
        raise RuntimeError(f"read {name} failed")
    content = str((payload.get("data") or {}).get("content") or "")
    return json.loads(content) if content else {}


def cpanel_save(name: str, data: dict) -> None:
    content = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    body = urllib.parse.urlencode({"dir": DATA_DIR, "file": name, "content": content}).encode()
    request = urllib.request.Request(
        f"https://{HOST}:2083/execute/Fileman/save_file_content",
        data=body,
        headers={"Authorization": AUTH, "Content-Type": "application/x-www-form-urlencoded"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        payload = json.loads(response.read().decode("utf-8"))
    if payload.get("status") != 1:
        raise RuntimeError(f"save {name} failed")


def main() -> None:
    if MODE not in {"inspect", "revoke"}:
        raise SystemExit("REVOKE_MODE must be inspect or revoke")
    if not TARGETS:
        raise SystemExit("REVOKE_AGENT_IDS is empty")

    store = cpanel_read("simorgh-agents.json")
    state = cpanel_read("state.json")
    agents = store.setdefault("agents", {})
    commands = store.setdefault("commands", {})
    revoked = store.setdefault("revoked_agents", {})
    requests = state.setdefault("requests", {})
    jobs = state.setdefault("jobs", {})
    now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

    report = {
        "mode": MODE,
        "targets": {},
        "agents_before": len(agents),
        "commands_removed": 0,
        "requests_failed": 0,
        "jobs_failed": 0,
        "secret_exposed": False,
    }
    for agent_id in TARGETS:
        agent = agents.get(agent_id)
        report["targets"][agent_id] = {
            "existed": isinstance(agent, dict),
            "was_online": bool(
                isinstance(agent, dict)
                and not agent.get("removed_at")
                and (lambda stamp: stamp > 0 and time.time() - stamp <= 45)(
                    __import__("datetime").datetime.fromisoformat(
                        str(agent.get("last_heartbeat") or "").replace("Z", "+00:00")
                    ).timestamp()
                    if str(agent.get("last_heartbeat") or "")
                    else 0
                )
            ),
            "was_bridge_enabled": bool(isinstance(agent, dict) and agent.get("bridge_enabled")),
            "had_token": bool(isinstance(agent, dict) and agent.get("api_token_hash")),
        }

    if MODE == "revoke":
        for agent_id in TARGETS:
            revoked[agent_id] = {
                "revoked_at": now,
                "reason": "operator requested permanent removal",
            }
            agents.pop(agent_id, None)
        for command_id, command in list(commands.items()):
            if str((command or {}).get("agent_id") or "") in TARGETS:
                commands.pop(command_id, None)
                report["commands_removed"] += 1
        for request_id, request in list(requests.items()):
            if not isinstance(request, dict):
                continue
            owned = {
                str(request.get("assigned_agent_id") or ""),
                str(request.get("pinned_agent_id") or ""),
                str(request.get("claimed_by") or ""),
            }
            if not owned.intersection(TARGETS):
                continue
            if str(request.get("status") or "") not in {"pending", "claimed"}:
                continue
            request["status"] = "failed"
            request["error"] = "Agent permanently removed by operator"
            request["answered_at"] = now
            request["failed_at"] = now
            request["assigned_agent_id"] = ""
            request["claimed_by"] = ""
            request["lease_expires_at"] = None
            requests[request_id] = request
            report["requests_failed"] += 1
            job_id = str(request.get("job_id") or "")
            job = jobs.get(job_id)
            if isinstance(job, dict) and str(job.get("status") or "") not in {"completed", "failed"}:
                job["status"] = "failed"
                job["progress"] = 1
                job["stage"] = "failed"
                job["message"] = "Agent permanently removed by operator"
                job["error"] = "Agent permanently removed by operator"
                job["updated_at"] = now
                jobs[job_id] = job
                report["jobs_failed"] += 1

        store["agents"] = agents
        store["commands"] = commands
        store["revoked_agents"] = revoked
        state["requests"] = requests
        state["jobs"] = jobs
        cpanel_save("simorgh-agents.json", store)
        cpanel_save("state.json", state)
        verify = cpanel_read("simorgh-agents.json")
        report["verified"] = all(
            target not in (verify.get("agents") or {})
            and target in (verify.get("revoked_agents") or {})
            for target in TARGETS
        )
        report["agents_after"] = len(verify.get("agents") or {})

    output = Path("/tmp/simorgh-agent-revoke-report.json")
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        failure = {
            "ok": False,
            "error": f"{type(exc).__name__}: {exc}",
            "secret_exposed": False,
        }
        Path("/tmp/simorgh-agent-revoke-report.json").write_text(
            json.dumps(failure, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        print(json.dumps(failure, ensure_ascii=False, indent=2))
        raise