#!/usr/bin/env python3
"""Prove the GitHub-hosted Connector answers a real app Job."""
import json
import os
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from real_worker_e2e import Client, BASE  # noqa: E402

AGENT_ID = os.environ.get("SIMORGH_AGENT_ID", "arena-github-agent-01")
TOKEN = os.environ.get("SIMORGH_AGENT_TOKEN", "")
if not TOKEN:
    raise SystemExit("SIMORGH_AGENT_TOKEN is not configured")
report = {"agent_id": AGENT_ID, "transport": "GitHub Actions PHP Connector", "checks": {}}
def agent_status():
    req = urllib.request.Request(BASE + "/api/agent/status", headers={
        "X-Simorgh-Agent-Id": AGENT_ID,
        "X-Simorgh-Agent-Token": TOKEN,
        "Authorization": "Bearer " + TOKEN,
    })
    with urllib.request.urlopen(req, timeout=30) as response:
        return json.loads(response.read().decode())


deadline = time.time() + 60
status = {}
while time.time() < deadline:
    try:
        status = agent_status()
        if (status.get("agent") or {}).get("online"):
            break
    except Exception as exc:
        status = {"error": f"{type(exc).__name__}: {exc}"}
    time.sleep(2)
if not (status.get("agent") or {}).get("online"):
    raise RuntimeError("GitHub Agent did not come online: " + json.dumps(status, ensure_ascii=False)[:1000])
report["checks"]["agent_online"] = True

client = Client()
user = client.register("github")
report["test_account"] = {"email": user["email"], "password": user["password"]}
_, created, _ = client.call("/api/conversations", method="POST", expected=201, body={
    "model": "simorgh-1",
    "title": "آزمون ایجنت GitHub سیمرغ",
})
conversation_id = created["conversation"]["id"]
# This workflow tests the local PHP Connector, not the external tool-using
# Agent Bridge.  Pin the route so an online Bridge cannot capture the self-test
# and leave this Connector waiting forever.
_, sent, _ = client.call(f"/api/conversations/{conversation_id}/messages", method="POST", expected=201, body={
    "content": "در دو جملهٔ کوتاه فارسی بگو چرا استفاده از لامپ LED مصرف برق را کم می‌کند.",
    "file_ids": [],
    "route": "worker",
})
request_id = str(sent.get("request_id") or "")
job_id = str((sent.get("job") or {}).get("id") or "")
report["checks"]["message"] = {"conversation_id": conversation_id, "request_id": request_id, "job_id": job_id}

deadline = time.time() + 240
job = {}
while time.time() < deadline:
    job = (client.call(f"/api/jobs/{job_id}")[1].get("job") or {})
    if job.get("status") in {"completed", "failed"}:
        break
    time.sleep(2)
result = job.get("result") or {}
answer = str(result.get("answer") or "")
worker_id = str(result.get("worker_id") or "")
if job.get("status") != "completed" or not answer.strip():
    raise RuntimeError("GitHub Agent Job failed: " + json.dumps(job, ensure_ascii=False)[:2000])
if not worker_id:
    raise RuntimeError("The Worker pool completed the Job without a worker_id")
report["checks"]["worker_pool_answered"] = True
report["checks"]["answering_worker_id"] = worker_id
_, detail, _ = client.call(f"/api/conversations/{conversation_id}")
messages = detail.get("messages") or []
assistants = [m for m in messages if m.get("role") == "assistant" and m.get("request_id") == request_id]
if len(assistants) != 1 or assistants[0].get("content") != answer:
    raise RuntimeError("Answer was not stored exactly once in the originating conversation")
report["checks"].update({
    "worker_id": worker_id,
    "connector_agent_id": AGENT_ID,
    "same_conversation": True,
    "answer": answer,
    "answer_characters": len(answer),
})
report["ok"] = True
Path("/tmp/github-agent-selftest.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
print(json.dumps(report, ensure_ascii=False, indent=2))
