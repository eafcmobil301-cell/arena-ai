#!/usr/bin/env python3
"""Verify the permanent cPanel Worker answers an authenticated app Job."""
import hashlib
import hmac
import http.cookiejar
import json
import os
import secrets
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from real_worker_e2e import agent_key, clear_test_backlog

BASE = os.environ.get("SIMORGH_BASE", "https://unlimited313.site/arta-studio").rstrip("/")
EXPECTED_WORKER = os.environ.get("EXPECTED_WORKER", "simorgh-worker-cpanel-01")
PROMPT = "سه راه عملی برای کاهش مصرف برق در خانه بگو و برای هرکدام یک جمله توضیح بده."
report = {"base": BASE, "expected_worker": EXPECTED_WORKER, "transport": "app API → production dispatcher → permanent cPanel Worker → real LLM", "checks": {}}


def main() -> None:
    report["checks"]["stale_test_requests_cleared"] = clear_test_backlog()
    key = agent_key()
    token = hmac.new(key.encode(), str(int(time.time() // 30)).encode(), hashlib.sha256).hexdigest()
    try:
        with urllib.request.urlopen(BASE + "/worker-tick.php?token=" + token + "&probe=candidates", timeout=75) as response:
            report["checks"]["cpanel_brain_candidates"] = json.loads(response.read().decode())
    except Exception as exc:
        report["checks"]["cpanel_brain_candidates"] = {"error": f"{type(exc).__name__}: {exc}"}
    jar = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
    csrf = ""

    def call(path, *, method="GET", body=None, expected=200):
        nonlocal csrf
        headers = {"Cache-Control": "no-store"}
        data = None
        if body is not None:
            data = json.dumps(body, ensure_ascii=False).encode()
            headers["Content-Type"] = "application/json"
        if csrf and method != "GET":
            headers["X-CSRF-Token"] = csrf
        req = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
        try:
            with opener.open(req, timeout=60) as response:
                raw, status = response.read(), response.status
        except urllib.error.HTTPError as exc:
            raw, status = exc.read(), exc.code
        text = raw.decode("utf-8", errors="replace")
        try:
            payload = json.loads(text) if text else {}
        except json.JSONDecodeError:
            payload = {}
        if status != expected:
            raise RuntimeError(f"{method} {path} HTTP {status}: {text[:1000]}")
        return payload

    email = f"simorgh-cpanel-worker-{int(time.time())}-{secrets.token_hex(3)}@example.com"
    password = "Simorgh-" + secrets.token_hex(12) + "!"
    auth = call("/api/auth/register", method="POST", expected=201, body={
        "name": "آزمون Worker دائمی سیمرغ", "email": email, "password": password,
    })
    csrf = str(auth.get("csrf") or "")
    user = auth.get("user") or {}
    if not csrf or not user.get("id"):
        raise RuntimeError("Registration failed")
    report["test_account"] = {"email": email, "password": password}
    report["checks"]["registration"] = {"http": 201, "user_id": user["id"]}

    created = call("/api/conversations", method="POST", expected=201, body={
        "model": "simorgh-1", "title": "آزمون Worker دائمی cPanel",
    })
    conversation_id = str((created.get("conversation") or {}).get("id") or "")
    sent = call(f"/api/conversations/{conversation_id}/messages", method="POST", expected=201, body={
        "content": PROMPT, "file_ids": [],
    })
    request_id = str(sent.get("request_id") or "")
    job_id = str((sent.get("job") or {}).get("id") or "")
    if not conversation_id or not request_id or not job_id:
        raise RuntimeError("Message did not create conversation/request/Job")
    report["checks"]["message"] = {"conversation_id": conversation_id, "request_id": request_id, "job_id": job_id}

    deadline = time.time() + 300
    job = {}
    while time.time() < deadline:
        job = (call(f"/api/jobs/{job_id}").get("job") or {})
        if job.get("status") in {"completed", "failed"}:
            break
        time.sleep(3)
    if job.get("status") != "completed":
        raise RuntimeError("Permanent Worker Job did not complete: " + json.dumps(job, ensure_ascii=False)[:2500])
    result = job.get("result") or {}
    worker_id = str(result.get("worker_id") or "")
    answer = str(result.get("answer") or "")
    if not answer.strip() or worker_id != EXPECTED_WORKER:
        raise RuntimeError("Unexpected Worker/answer: " + json.dumps(job, ensure_ascii=False)[:2500])
    detail = call(f"/api/conversations/{conversation_id}")
    messages = detail.get("messages") or []
    users = [m for m in messages if m.get("role") == "user" and m.get("request_id") == request_id]
    assistants = [m for m in messages if m.get("role") == "assistant" and m.get("request_id") == request_id]
    if len(users) != 1 or len(assistants) != 1 or assistants[0].get("content") != answer:
        raise RuntimeError("Answer not stored exactly once in originating conversation")
    if (result.get("bridge") or {}).get("status") != "answered":
        raise RuntimeError("Missing Worker bridge completion marker")
    report["checks"].update({
        "worker_online_and_answered": True,
        "same_conversation": True,
        "worker_id": worker_id,
        "answer_characters": len(answer),
        "answer": answer,
    })
    report["ok"] = True
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        report["ok"] = False
        report["error"] = f"{type(exc).__name__}: {exc}"
        print(json.dumps(report, ensure_ascii=False, indent=2))
        print("CPANEL_WORKER_CHECK_FAILED:", exc, file=sys.stderr)
        raise
    finally:
        out = Path(os.environ.get("CPANEL_WORKER_REPORT", "/tmp/cpanel-worker-report.json"))
        out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
