#!/usr/bin/env python3
"""Carry Simorgh meeting commands through encrypted GitHub Issues.

The tool-using Agent reads ``SIMORGH-CMD-*`` Issues with the same Monitor used
for chat Jobs, then answers with ``simorgh_agent_reply.py``.  This relay is only
transport: it claims commands assigned to this Agent, publishes them, and
returns real Agent answers to the meeting command endpoint.
"""
from __future__ import annotations

import json
import os
import re
import sys
import time
import urllib.error
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from agent_relay_crypto import decrypt_payload, encrypt_payload  # noqa: E402
from simorgh_agent_relay import (  # noqa: E402
    AGENT_CAPACITY,
    AGENT_ID,
    AGENT_MANAGER,
    AGENT_NAME,
    REPO,
    bridge,
    close_issue,
    configured_agent_key,
    gh_api,
    log,
)

COMMAND_PREFIX = "SIMORGH-CMD-"
RELAY_PREFIX = "SIMORGH_RELAY_V1 "
POLL_SECONDS = max(5.0, float(os.environ.get("SIMORGH_MEETING_POLL_SECONDS", "5") or "5"))
_STATE_SLUG = re.sub(r"[^A-Za-z0-9_.-]+", "-", AGENT_ID) or "agent"
STATE_PATH = Path(os.environ.get(
    "SIMORGH_MEETING_RELAY_STATE",
    f"/tmp/simorgh_meeting_relay_state_{_STATE_SLUG}.json",
))


def load_state() -> dict:
    try:
        value = json.loads(STATE_PATH.read_text())
        return value if isinstance(value, dict) else {}
    except Exception:
        return {"issues": {}, "answered": []}


def save_state(state: dict) -> None:
    STATE_PATH.write_text(json.dumps(state))


def recover_open_commands(state: dict, agent_key: str) -> None:
    issues = gh_api(f"repos/{REPO}/issues?state=open&per_page=100")
    for issue in issues if isinstance(issues, list) else []:
        title = str(issue.get("title") or "")
        if not title.startswith(COMMAND_PREFIX):
            continue
        command_id = title.removeprefix(COMMAND_PREFIX)
        try:
            payload = decrypt_payload(str(issue.get("body") or ""), agent_key)
        except Exception:
            continue
        if str(payload.get("assigned_agent_id") or "") not in {"", AGENT_ID}:
            continue
        state["issues"][command_id] = int(issue.get("number") or 0)
        save_state(state)


def publish_command(command: dict, agent_key: str) -> int:
    command_id = str(command.get("id") or "")
    payload = command.get("payload") if isinstance(command.get("payload"), dict) else {}
    encrypted = encrypt_payload({
        "kind": "meeting_command",
        "command_id": command_id,
        # simorgh_agent_reply.py uses this field as the correlation id.
        "request_id": command_id,
        "message": str(command.get("content") or ""),
        "type": str(command.get("type") or ""),
        "meeting_id": str(payload.get("meeting_id") or ""),
        "assigned_agent_id": AGENT_ID,
        "agent_id": AGENT_ID,
        "history": [],
        "messages": [],
    }, agent_key)
    issue = gh_api(f"repos/{REPO}/issues", method="POST", fields={
        "title": f"{COMMAND_PREFIX}{command_id}",
        "body": encrypted,
    })
    number = int(issue.get("number") or 0)
    log(f"published meeting command {command_id} as issue #{number} for {AGENT_ID}")
    return number


def answer_from_comments(comments: list, command_id: str, agent_key: str) -> str:
    answer = ""
    for comment in comments:
        body = str(comment.get("body") or "").strip()
        if not body.startswith(RELAY_PREFIX):
            continue
        try:
            payload = decrypt_payload(body, agent_key)
        except Exception:
            continue
        if str(payload.get("request_id") or "") == command_id and payload.get("answer"):
            answer = str(payload.get("answer") or "").strip()
    return answer


def main() -> None:
    agent_key = configured_agent_key()
    state = load_state()
    state.setdefault("issues", {})
    state.setdefault("answered", [])
    recover_open_commands(state, agent_key)
    log(f"Simorgh meeting relay connected; agent={AGENT_ID}; waiting for meeting commands")

    while True:
        try:
            heartbeat = {
                "agent_id": AGENT_ID,
                "name": AGENT_NAME,
                "capacity": AGENT_CAPACITY,
                "active_jobs": 0,
                "bridge_enabled": True,
                "version": "simorgh-meeting-relay-1",
                "metadata": {"transport": "github-issue-meeting", "manager": AGENT_MANAGER},
            }
            if AGENT_MANAGER:
                heartbeat["is_manager"] = True
            bridge("/api/agent-bridge/heartbeat", agent_key, method="POST", payload=heartbeat)

            commands = bridge(
                f"/api/agent-bridge/commands?agent_id={AGENT_ID}&claim=1",
                agent_key,
            ).get("commands") or []
            for command in commands:
                command_id = str(command.get("id") or "")
                if not command_id or command_id in state["issues"]:
                    continue
                if str(command.get("agent_id") or "") != AGENT_ID:
                    continue
                state["issues"][command_id] = publish_command(command, agent_key)
                save_state(state)

            for command_id, issue_number in list(state["issues"].items()):
                if command_id in state["answered"] or not issue_number:
                    continue
                try:
                    comments = gh_api(f"repos/{REPO}/issues/{issue_number}/comments?per_page=100")
                    answer = answer_from_comments(
                        comments if isinstance(comments, list) else [],
                        command_id,
                        agent_key,
                    )
                    if not answer:
                        continue
                    response = bridge(
                        f"/api/agent-bridge/commands/{command_id}/respond",
                        agent_key,
                        method="POST",
                        payload={"agent_id": AGENT_ID, "response": answer},
                    )
                    command = response.get("command") if isinstance(response.get("command"), dict) else {}
                    if str(command.get("status") or "") != "completed":
                        raise RuntimeError("Simorgh did not complete the meeting command")
                    state["answered"].append(command_id)
                    save_state(state)
                    close_issue(issue_number, "meeting delivery-confirmed")
                    log(f"delivered meeting answer for {command_id} and closed issue #{issue_number}")
                except urllib.error.HTTPError as exc:
                    log(f"meeting command {command_id} HTTP {exc.code}")
                except Exception as exc:
                    log(f"meeting command {command_id} relay failed: {type(exc).__name__}: {exc}")
        except urllib.error.HTTPError as exc:
            log(f"meeting relay HTTP {exc.code}")
        except Exception as exc:
            log(f"meeting relay loop failed: {type(exc).__name__}: {exc}")
        time.sleep(POLL_SECONDS)


if __name__ == "__main__":
    main()