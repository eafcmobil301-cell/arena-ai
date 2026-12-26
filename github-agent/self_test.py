#!/usr/bin/env python3
"""Prove the GitHub-hosted Connector answers a real app Job."""
import json
import os
import time
import urllib.request
from pathlib import Path

from app_client import BASE, Client

AGENT_ID = os.environ.get("SIMORGH_AGENT_ID", "arena-github-agent-01")
TOKEN = os.environ.get("SIMORGH_AGENT_TOKEN", "")
if not TOKEN:
    raise SystemExit("SIMORGH_AGENT_TOKEN is not configured")
REPORT_PATH = Path("/tmp/github-agent-selftest.json")
report = {"agent_id": AGENT_ID, "transport": "GitHub Actions PHP Connector", "checks": {}, "ok": False}


def save_report(stage):
    report["stage"] = stage
    REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2))


def agent_status():
    req = urllib.request.Request(BASE + "/api/agent/status", headers={
        "X-Simorgh-Agent-Id": AGENT_ID,
        "X-Simorgh-Agent-Token": TOKEN,
        "Authorization": "Bearer " + TOKEN,
    })
    with urllib.request.urlopen(req, timeout=30) as response:
        return json.loads(response.read().decode())


save_report("wait_agent_online")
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
save_report("register_test_account")

client = Client()
user = client.register("github")
report["test_account"] = {"email": user["email"]}
save_report("create_conversation")
_, created, _ = client.call("/api/conversations", method="POST", expected=201, body={
    "model": "simorgh-1",
    "title": "آزمون ایجنت GitHub سیمرغ",
})
conversation_id = created["conversation"]["id"]
report["checks"]["message"] = {"conversation_id": conversation_id}
save_report("send_message")
_, sent, _ = client.call(f"/api/conversations/{conversation_id}/messages", method="POST", expected=201, body={
    "content": "در دو جملهٔ کوتاه فارسی بگو چرا استفاده از لامپ LED مصرف برق را کم می‌کند.",
    "file_ids": [],
})
request_id = str(sent.get("request_id") or "")
job_id = str((sent.get("job") or {}).get("id") or "")
report["checks"]["message"].update({"request_id": request_id, "job_id": job_id})
save_report("wait_job")
if not request_id or not job_id:
    raise RuntimeError("Message did not create a real request/Job")

deadline = time.time() + 240
job = {}
while time.time() < deadline:
    job = (client.call(f"/api/jobs/{job_id}")[1].get("job") or {})
    if job.get("status") in {"completed", "failed"}:
        break
    time.sleep(2)
report["job_status"] = job.get("status")
result = job.get("result") or {}
answer = str(result.get("answer") or "")
worker_id = str(result.get("worker_id") or "")
report["checks"].update({
    "worker_id": worker_id,
    "answer": answer,
    "answer_characters": len(answer),
})
save_report("verify_job")
if job.get("status") != "completed" or not answer.strip():
    raise RuntimeError("GitHub Agent Job failed: " + json.dumps(job, ensure_ascii=False)[:2000])
save_report("verify_conversation")
_, detail, _ = client.call(f"/api/conversations/{conversation_id}")
messages = detail.get("messages") or []
assistants = [m for m in messages if m.get("role") == "assistant" and m.get("request_id") == request_id]
if len(assistants) != 1 or assistants[0].get("content") != answer:
    raise RuntimeError("Answer was not stored exactly once in the originating conversation")
report["checks"]["same_conversation"] = True
save_report("verify_worker")
if worker_id != AGENT_ID:
    raise RuntimeError(f"Expected {AGENT_ID}, but {worker_id} answered")
report["ok"] = True
save_report("completed")
print(json.dumps(report, ensure_ascii=False, indent=2))
