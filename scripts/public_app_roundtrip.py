#!/usr/bin/env python3
"""Production end-to-end test through the same authenticated API used by Simorgh.

Registers a fresh test account, creates a conversation, sends an app-authored
message, waits for the connected assistant/Worker, and verifies that the answer
appears in that same conversation with the original request ID.  Also checks
model gating and server-side export formats.
"""
from __future__ import annotations

import argparse
import http.cookiejar
import json
import secrets
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", default="https://unlimited313.site/arta-studio")
    parser.add_argument("--message", required=True)
    parser.add_argument("--expected-answer", required=True)
    parser.add_argument("--timeout", type=int, default=720)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    base = args.base.rstrip("/")
    started = time.time()
    report: dict = {
        "base": base,
        "message": args.message,
        "expected_answer": args.expected_answer,
        "checks": {},
    }

    jar = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))

    def call(path: str, *, method: str = "GET", body: dict | None = None,
             csrf: str = "", expected: int | tuple[int, ...] = 200) -> tuple[int, dict, str, dict]:
        headers = {"Cache-Control": "no-store"}
        data = None
        if body is not None:
            data = json.dumps(body, ensure_ascii=False).encode("utf-8")
            headers["Content-Type"] = "application/json"
        if csrf:
            headers["X-CSRF-Token"] = csrf
        request = urllib.request.Request(base + path, data=data, headers=headers, method=method)
        try:
            with opener.open(request, timeout=45) as response:
                raw = response.read()
                status = response.status
                response_headers = dict(response.headers.items())
        except urllib.error.HTTPError as exc:
            raw = exc.read()
            status = exc.code
            response_headers = dict(exc.headers.items())
        text = raw.decode("utf-8", errors="replace")
        try:
            payload = json.loads(text) if text else {}
        except json.JSONDecodeError:
            payload = {}
        allowed = (expected,) if isinstance(expected, int) else expected
        if status not in allowed:
            raise RuntimeError(f"{method} {path} returned HTTP {status}: {text[:1000]}")
        return status, payload, text, response_headers

    email = f"simorgh-e2e-{int(time.time())}-{secrets.token_hex(3)}@example.com"
    password = "Simorgh-E2E-" + secrets.token_hex(8) + "!"
    status, auth, _, _ = call("/api/auth/register", method="POST", expected=201, body={
        "name": "Simorgh E2E Test",
        "email": email,
        "password": password,
    })
    csrf = str(auth.get("csrf") or "")
    user = auth.get("user") or {}
    if not csrf or not user.get("id"):
        raise RuntimeError("Registration did not return a user and CSRF token")
    report["checks"]["registration"] = {"http": status, "user_id": user["id"], "email": email}

    _, me, _, _ = call("/api/auth/me")
    report["checks"]["session"] = {"authenticated": bool(me.get("authenticated")), "same_user": (me.get("user") or {}).get("id") == user["id"]}
    if not report["checks"]["session"]["authenticated"] or not report["checks"]["session"]["same_user"]:
        raise RuntimeError("Authenticated session did not persist")

    _, models_payload, _, _ = call("/api/models")
    models = {item.get("id"): item for item in models_payload.get("models") or []}
    report["checks"]["models"] = {
        "simorgh_1_limit": (models.get("simorgh-1") or {}).get("limit"),
        "pro_limit": (models.get("simorgh-1-pro") or {}).get("limit"),
        "pro_max_allowed": (models.get("simorgh-1-pro-max") or {}).get("allowed"),
        "window_seconds": models_payload.get("window_seconds"),
    }
    if report["checks"]["models"] != {
        "simorgh_1_limit": 18,
        "pro_limit": 10,
        "pro_max_allowed": False,
        "window_seconds": 43200,
    }:
        raise RuntimeError("Model catalog or free-account Pro Max gate is incorrect")

    pro_status, pro_payload, _, _ = call("/api/conversations", method="POST", csrf=csrf,
                                          body={"model": "simorgh-1-pro-max"}, expected=403)
    report["checks"]["pro_max_direct_access"] = {"http": pro_status, "detail": pro_payload.get("detail")}

    _, created, _, _ = call("/api/conversations", method="POST", csrf=csrf, expected=201,
                            body={"model": "simorgh-1", "title": "Simorgh E2E"})
    conversation = created.get("conversation") or {}
    conversation_id = str(conversation.get("id") or "")
    if not conversation_id:
        raise RuntimeError("Conversation was not created")
    report["checks"]["conversation"] = {"id": conversation_id, "model": conversation.get("model")}

    _, sent, _, _ = call(f"/api/conversations/{conversation_id}/messages", method="POST", csrf=csrf,
                         expected=201, body={"content": args.message, "file_ids": []})
    request_id = str(sent.get("request_id") or "")
    job_id = str((sent.get("job") or {}).get("id") or "")
    if not request_id or not job_id:
        raise RuntimeError("Message did not create a request and Job")
    report["checks"]["message"] = {
        "http": 201,
        "request_id": request_id,
        "job_id": job_id,
        "usage": sent.get("usage"),
    }

    job = {}
    final_status = ""
    deadline = time.time() + max(30, args.timeout)
    while time.time() < deadline:
        _, job_payload, _, _ = call(f"/api/jobs/{job_id}")
        job = job_payload.get("job") or {}
        final_status = str(job.get("status") or "")
        if final_status in {"completed", "failed"}:
            break
        time.sleep(5)
    report["checks"]["job"] = {
        "status": final_status,
        "elapsed_seconds": round(time.time() - started, 1),
        "result": job.get("result"),
        "error": job.get("error"),
    }
    if final_status != "completed":
        raise RuntimeError(f"Job did not complete: {json.dumps(job, ensure_ascii=False)[:2000]}")
    result = job.get("result") or {}
    if str(result.get("answer") or "") != args.expected_answer:
        raise RuntimeError("Job answer did not match the assistant/Worker answer")
    if (result.get("bridge") or {}).get("status") != "answered":
        raise RuntimeError("Job lacks the answered bridge marker")

    _, detail, _, _ = call(f"/api/conversations/{conversation_id}")
    messages = detail.get("messages") or []
    users = [m for m in messages if m.get("role") == "user" and m.get("request_id") == request_id]
    assistants = [m for m in messages if m.get("role") == "assistant" and m.get("request_id") == request_id]
    same_conversation = (
        len(users) == 1 and len(assistants) == 1
        and users[0].get("conversation_id") == conversation_id
        and assistants[0].get("conversation_id") == conversation_id
        and assistants[0].get("content") == args.expected_answer
    )
    report["checks"]["same_conversation"] = {
        "ok": same_conversation,
        "conversation_id": conversation_id,
        "request_id": request_id,
        "message_count": len(messages),
        "user_message_id": users[0].get("id") if users else "",
        "assistant_message_id": assistants[0].get("id") if assistants else "",
        "assistant_answer": assistants[0].get("content") if assistants else "",
    }
    if not same_conversation:
        raise RuntimeError("The answer is not in the original app conversation")

    exports = {}
    for fmt in ("md", "txt", "json"):
        _, _, text, headers = call(f"/api/conversations/{conversation_id}/export?format={fmt}")
        exports[fmt] = {
            "content_type": headers.get("Content-Type", ""),
            "contains_answer": args.expected_answer in text,
            "bytes": len(text.encode("utf-8")),
        }
    report["checks"]["exports"] = exports
    if not all(item["contains_answer"] for item in exports.values()):
        raise RuntimeError("An export format did not contain the answer")

    report["ok"] = True
    report["elapsed_seconds"] = round(time.time() - started, 1)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"APP_ROUNDTRIP_FAILED: {type(exc).__name__}: {exc}", file=sys.stderr)
        raise