#!/usr/bin/env python3
"""GitHub Actions relay between ARTA's public bridge and the active assistant.

Public GitHub issues carry only authenticated ciphertext.  The relay retrieves
the Agent key from the same protected cPanel data directory used by ARTA and
writes answers back to the original request/Job.
"""
from __future__ import annotations

import base64
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from agent_relay_crypto import decrypt_payload, encrypt_payload  # noqa: E402

HOST = os.environ.get("ARTA_CPANEL_HOST", "765433128.cloudylink.com")
CPANEL_USER = os.environ.get("ARTA_CPANEL_USER", "unsite")
CPANEL_PASS = os.environ.get("ARTA_CPANEL_PASS", "")
DATA_DIR = os.environ.get("ARTA_DATA_DIR", "/home/unsite/arta-studio-data-3b4707a6")
BASE = os.environ.get("ARTA_PUBLIC_BASE", "https://unlimited313.site/arta-studio").rstrip("/")
REPO = os.environ.get("GITHUB_REPOSITORY", "eafcmobil301-cell/arena-ai")
STATE_PATH = Path("/tmp/arta_agent_relay_state.json")


def log(message: str) -> None:
    print(f"[relay] {message}", flush=True)


def cpanel_agent_key() -> str:
    query = urllib.parse.urlencode({"dir": DATA_DIR, "file": "agent-key"})
    request = urllib.request.Request(
        f"https://{HOST}:2083/execute/Fileman/get_file_content?{query}",
        headers={"Authorization": "Basic " + base64.b64encode(f"{CPANEL_USER}:{CPANEL_PASS}".encode()).decode()},
    )
    with urllib.request.urlopen(request, timeout=45) as response:
        data = json.loads(response.read().decode("utf-8"))
    key = str((data.get("data") or {}).get("content") or "").strip()
    if data.get("status") != 1 or len(key) < 32:
        raise RuntimeError("Could not retrieve the ARTA Agent key from protected hosting storage")
    return key


def bridge(path: str, key: str, *, method: str = "GET", payload: dict | None = None) -> dict:
    body = None if payload is None else json.dumps(payload, ensure_ascii=False).encode("utf-8")
    request = urllib.request.Request(
        BASE + path,
        data=body,
        method=method,
        headers={
            "X-ARTA-Agent-Key": key,
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
        },
    )
    with urllib.request.urlopen(request, timeout=45) as response:
        return json.loads(response.read().decode("utf-8"))


def gh_api(path: str, *, method: str = "GET", fields: dict | None = None) -> dict | list:
    command = ["gh", "api", path]
    if method != "GET":
        command += ["-X", method]
    for key, value in (fields or {}).items():
        command += ["-f", f"{key}={value}"]
    result = subprocess.run(command, capture_output=True, text=True, check=False)
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or "GitHub API request failed")
    return json.loads(result.stdout or "{}")


def load_state() -> dict:
    try:
        value = json.loads(STATE_PATH.read_text())
        return value if isinstance(value, dict) else {}
    except Exception:
        return {"issues": {}, "answered": []}


def save_state(state: dict) -> None:
    STATE_PATH.write_text(json.dumps(state))


def main() -> None:
    if not CPANEL_PASS:
        raise SystemExit("ARTA_CPANEL_PASS is not configured")
    agent_key = cpanel_agent_key()
    state = load_state()
    state.setdefault("issues", {})
    state.setdefault("answered", [])
    log("connected to protected ARTA storage; waiting for app requests")

    while True:
        try:
            bridge("/api/agent-bridge/heartbeat", agent_key, method="POST", payload={})
            inbox = bridge("/api/agent-bridge/inbox", agent_key)
            pending = inbox.get("requests") or []
            for item in pending:
                request_id = str(item.get("id") or "")
                if not request_id or request_id in state["issues"]:
                    continue
                encrypted = encrypt_payload({
                    "request_id": request_id,
                    "message": str(item.get("message") or ""),
                    "created_at": str(item.get("created_at") or ""),
                    "file_id": item.get("file_id"),
                    "subtitle_file_id": item.get("subtitle_file_id"),
                }, agent_key)
                issue = gh_api(f"repos/{REPO}/issues", method="POST", fields={
                    "title": f"ARTA-REQ-{request_id}",
                    "body": encrypted,
                })
                state["issues"][request_id] = int(issue["number"])
                save_state(state)
                log(f"published encrypted request {request_id} as issue #{issue['number']}")

            # Recover issue numbers if the runner was restarted.
            if not state["issues"]:
                open_issues = gh_api(f"repos/{REPO}/issues?state=open&per_page=100")
                for issue in open_issues if isinstance(open_issues, list) else []:
                    title = str(issue.get("title") or "")
                    if title.startswith("ARTA-REQ-"):
                        state["issues"][title.removeprefix("ARTA-REQ-")] = int(issue["number"])
                save_state(state)

            for request_id, issue_number in list(state["issues"].items()):
                if request_id in state["answered"]:
                    continue
                comments = gh_api(f"repos/{REPO}/issues/{issue_number}/comments?per_page=100")
                answer_payload = None
                for comment in comments if isinstance(comments, list) else []:
                    body = str(comment.get("body") or "").strip()
                    if not body.startswith("ARTA_RELAY_V1 "):
                        continue
                    try:
                        candidate = decrypt_payload(body, agent_key)
                    except Exception:
                        continue
                    if str(candidate.get("request_id") or "") == request_id and candidate.get("answer"):
                        answer_payload = candidate
                if not answer_payload:
                    continue
                answer = str(answer_payload.get("answer") or "").strip()
                result = answer_payload.get("result") if isinstance(answer_payload.get("result"), dict) else {}
                bridge(f"/api/agent-bridge/requests/{request_id}/claim", agent_key, method="POST", payload={})
                response = bridge(
                    f"/api/agent-bridge/requests/{request_id}/respond",
                    agent_key,
                    method="POST",
                    payload={"answer": answer, "result": result},
                )
                request = response.get("request") or {}
                if request.get("status") != "completed":
                    raise RuntimeError("ARTA did not mark the request completed")
                state["answered"].append(request_id)
                save_state(state)
                gh_api(f"repos/{REPO}/issues/{issue_number}/comments", method="POST", fields={
                    "body": "ARTA_RELAY_V1 delivery-confirmed",
                })
                gh_api(f"repos/{REPO}/issues/{issue_number}", method="PATCH", fields={"state": "closed"})
                log(f"delivered answer for {request_id} and closed issue #{issue_number}")
                if answer_payload.get("stop") is True:
                    log("stop signal received; relay exiting")
                    return
        except urllib.error.HTTPError as exc:
            log(f"HTTP {exc.code} while polling: {exc.read().decode('utf-8', errors='replace')[:300]}")
        except Exception as exc:
            log(f"{type(exc).__name__}: {exc}")
        time.sleep(12)


if __name__ == "__main__":
    main()
