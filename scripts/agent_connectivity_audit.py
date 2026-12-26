#!/usr/bin/env python3
"""List production Agents and send one real, targeted chat Job to each online Agent."""
from __future__ import annotations

import base64
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from real_worker_e2e import Client, BASE  # noqa: E402

HOST = os.environ.get("ARTA_CPANEL_HOST", "765433128.cloudylink.com")
CPANEL_USER = os.environ.get("ARTA_CPANEL_USER", "unsite")
CPANEL_PASS = os.environ["ARTA_CPANEL_PASS"]
DATA_DIR = os.environ.get("ARTA_DATA_DIR", "/home/unsite/arta-studio-data-3b4707a6")
AUTH = "Basic " + base64.b64encode(f"{CPANEL_USER}:{CPANEL_PASS}".encode()).decode()
OUT = Path("/tmp/agent-connectivity-audit.json")
MODE = os.environ.get("AUDIT_MODE", "test")


def cpanel_read(name: str):
    query = urllib.parse.urlencode({"dir": DATA_DIR, "file": name})
    req = urllib.request.Request(
        f"https://{HOST}:2083/execute/Fileman/get_file_content?{query}",
        headers={"Authorization": AUTH},
    )
    with urllib.request.urlopen(req, timeout=60) as response:
        payload = json.loads(response.read().decode())
    if payload.get("status") != 1:
        raise RuntimeError(f"read {name}: {str(payload)[:500]}")
    content = str((payload.get("data") or {}).get("content") or "")
    return json.loads(content) if content else {}


def cpanel_save(name: str, data: dict) -> None:
    content = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    body = urllib.parse.urlencode({"dir": DATA_DIR, "file": name, "content": content}).encode()
    req = urllib.request.Request(
        f"https://{HOST}:2083/execute/Fileman/save_file_content",
        data=body,
        headers={"Authorization": AUTH, "Content-Type": "application/x-www-form-urlencoded"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as response:
        payload = json.loads(response.read().decode())
    if payload.get("status") != 1:
        raise RuntimeError(f"save {name}: {str(payload)[:500]}")


def online(agent: dict) -> bool:
    if agent.get("removed_at"):
        return False
    try:
        stamp = datetime.fromisoformat(str(agent.get("last_heartbeat") or "").replace("Z", "+00:00")).timestamp()
    except ValueError:
        return False
    return stamp > 0 and time.time() - stamp <= 45


def target_user(user_id: str, agent_id: str) -> None:
    identity = cpanel_read("simorgh-identity.json")
    user = (identity.get("users") or {}).get(user_id)
    if not user:
        raise RuntimeError(f"test user {user_id} not found")
    user["assigned_agent_id"] = agent_id
    identity["users"][user_id] = user
    cpanel_save("simorgh-identity.json", identity)


def test_agent(agent: dict) -> dict:
    agent_id = str(agent.get("id") or "")
    client = Client()
    user = client.register("agent-audit")
    user_id = str((user.get("user") or {}).get("id") or "")
    target_user(user_id, agent_id)
    _, created, _ = client.call("/api/conversations", method="POST", expected=201, body={
        "model": "simorgh-1",
        "title": "آزمون اتصال " + agent_id,
    })
    conversation_id = str((created.get("conversation") or {}).get("id") or "")
    _, sent, _ = client.call(
        f"/api/conversations/{conversation_id}/messages",
        method="POST",
        expected=201,
        body={
            "content": f"این یک آزمون اتصال واقعی برای {agent_id} است. در یک جملهٔ کوتاه فارسی پاسخ بده و شناسهٔ {agent_id} را در پاسخت بیاور.",
            "file_ids": [],
        },
    )
    request_id = str(sent.get("request_id") or "")
    job_id = str((sent.get("job") or {}).get("id") or "")
    deadline = time.time() + 210
    job = {}
    while time.time() < deadline:
        _, payload, _ = client.call(f"/api/jobs/{job_id}")
        job = payload.get("job") or {}
        if job.get("status") in {"completed", "failed"}:
            break
        time.sleep(2)
    result = job.get("result") or {}
    answer = str(result.get("answer") or "")
    worker_id = str(result.get("worker_id") or "")
    _, detail, _ = client.call(f"/api/conversations/{conversation_id}")
    assistants = [
        m for m in (detail.get("messages") or [])
        if m.get("role") == "assistant" and m.get("request_id") == request_id
    ]
    stored = len(assistants) == 1 and str(assistants[0].get("content") or "") == answer
    return {
        "agent_id": agent_id,
        "name": agent.get("name"),
        "job_id": job_id,
        "request_id": request_id,
        "conversation_id": conversation_id,
        "job_status": job.get("status"),
        "worker_id": worker_id,
        "answered": bool(answer.strip()) and job.get("status") == "completed",
        "same_conversation": stored,
        "answer": answer[:1000],
        "error": job.get("error"),
        "ok": bool(answer.strip()) and job.get("status") == "completed" and worker_id == agent_id and stored,
    }


def main() -> None:
    store = cpanel_read("simorgh-agents.json")
    agents = list((store.get("agents") or {}).values())
    online_agents = [a for a in agents if online(a)]
    report = {
        "base": BASE,
        "checked_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "agents_total": len(agents),
        "online_agents": [
            {
                "id": a.get("id"),
                "name": a.get("name"),
                "last_heartbeat": a.get("last_heartbeat"),
                "capacity": a.get("capacity"),
                "active_jobs": a.get("active_jobs"),
            }
            for a in online_agents
        ],
        "tests": [],
    }
    if MODE == "activity":
        state = cpanel_read("state.json")
        jobs = sorted((state.get("jobs") or {}).values(), key=lambda j: str(j.get("created_at") or ""), reverse=True)[:12]
        requests = state.get("requests") or {}
        report["recent_jobs"] = []
        for job in jobs:
            request = requests.get(str(job.get("request_id") or ""), {})
            result = job.get("result") or {}
            report["recent_jobs"].append({
                "job_id": job.get("id"),
                "request_id": job.get("request_id"),
                "conversation_id": request.get("conversation_id"),
                "status": job.get("status"),
                "created_at": job.get("created_at"),
                "updated_at": job.get("updated_at"),
                "assigned_agent_id": request.get("assigned_agent_id"),
                "claimed_by": request.get("claimed_by"),
                "worker_id": (job.get("result") or {}).get("worker_id"),
                "answer": str(result.get("answer") or "")[:1500],
                "error": job.get("error"),
            })
        report["ok"] = True
        OUT.write_text(json.dumps(report, ensure_ascii=False, indent=2))
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return
    if MODE == "status":
        report["ok"] = bool(online_agents)
        OUT.write_text(json.dumps(report, ensure_ascii=False, indent=2))
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return
    for agent in online_agents:
        try:
            report["tests"].append(test_agent(agent))
        except Exception as exc:
            report["tests"].append({
                "agent_id": agent.get("id"),
                "ok": False,
                "error": f"{type(exc).__name__}: {exc}",
            })
    report["ok"] = bool(online_agents) and all(t.get("ok") for t in report["tests"])
    OUT.write_text(json.dumps(report, ensure_ascii=False, indent=2))
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
