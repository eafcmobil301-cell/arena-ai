#!/usr/bin/env python3
"""Create real user meetings that deliver one direct order to each Agent."""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from real_worker_e2e import Client  # noqa: E402

MESSAGE = os.environ.get("ORDER_MESSAGE", "").strip()
TARGETS = [
    item.strip()
    for item in os.environ.get("ORDER_TARGETS", "").split(",")
    if item.strip()
]
REPORT_PATH = Path("/tmp/agent-direct-order-report.json")


def main() -> None:
    if not MESSAGE:
        raise SystemExit("ORDER_MESSAGE is empty")
    if not TARGETS:
        raise SystemExit("ORDER_TARGETS is empty")
    client = Client()
    user = client.register("agent-order")
    orders = []
    for agent_id in TARGETS:
        _, payload, _ = client.call(
            "/api/meetings",
            method="POST",
            expected=201,
            body={"type": "agent", "agent_id": agent_id, "message": MESSAGE},
        )
        meeting = payload.get("meeting") if isinstance(payload.get("meeting"), dict) else {}
        message = payload.get("message") if isinstance(payload.get("message"), dict) else {}
        request_id = str(message.get("request_id") or "")
        conversation_id = str(meeting.get("agent_conversation_id") or "")
        job = {}
        if request_id and conversation_id:
            _, conversation_payload, _ = client.call(f"/api/conversations/{conversation_id}")
            messages = conversation_payload.get("messages") if isinstance(conversation_payload.get("messages"), list) else []
            user_message = next((item for item in messages if str(item.get("request_id") or "") == request_id), {})
            job_id = str(user_message.get("job_id") or "")
            if job_id:
                _, job_payload, _ = client.call(f"/api/jobs/{job_id}")
                job = job_payload.get("job") if isinstance(job_payload.get("job"), dict) else {}
        orders.append({
            "agent_id": agent_id,
            "meeting_id": meeting.get("id"),
            "request_id": request_id,
            "message_id": message.get("id"),
            "job_id": job.get("id"),
            "job_status": job.get("status"),
            "job_progress": job.get("progress"),
            "job_stage": job.get("stage"),
            "job_assigned_agent_id": job.get("assigned_agent_id"),
            "job_message": job.get("message"),
            "job_error": job.get("error"),
        })
    _, agents_payload, _ = client.call("/api/agents/available")
    agents = agents_payload.get("agents") if isinstance(agents_payload.get("agents"), list) else []
    report = {
        "ok": True,
        "orders": orders,
        "agents": [
            {
                "id": agent.get("id"),
                "online": agent.get("online"),
                "status": agent.get("status"),
            }
            for agent in agents
            if agent.get("id") in TARGETS
        ],
        "test_user_id": (user.get("user") or {}).get("id"),
        "secret_exposed": False,
    }
    REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()