#!/usr/bin/env python3
"""Create/rotate the dedicated GitHub Agent token using the production admin API."""
import http.cookiejar
import json
import os
import urllib.error
import urllib.request

BASE = os.environ.get("SIMORGH_BASE", "https://unlimited313.site/arta-studio").rstrip("/")
USERNAME = os.environ.get("SIMORGH_ADMIN_USERNAME", "simorgh-admin")
PASSWORD = os.environ["SIMORGH_ADMIN_PASSWORD"]
AGENT_ID = os.environ.get("SIMORGH_AGENT_ID", "arena-github-agent-01")
jar = http.cookiejar.CookieJar()
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))


def call(path, *, method="GET", body=None, csrf="", expected=200):
    headers = {"Content-Type": "application/json", "Cache-Control": "no-store"}
    if csrf:
        headers["X-CSRF-Token"] = csrf
    data = json.dumps(body, ensure_ascii=False).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
    try:
        with opener.open(req, timeout=60) as response:
            raw, status = response.read(), response.status
    except urllib.error.HTTPError as exc:
        raw, status = exc.read(), exc.code
    payload = json.loads(raw.decode("utf-8", errors="replace") or "{}")
    if status != expected:
        raise RuntimeError(f"{method} {path} HTTP {status}: {raw[:500]!r}")
    return payload


login = call("/api/admin/login", method="POST", expected=200, body={"username": USERNAME, "password": PASSWORD})
csrf = str(login.get("csrf") or "")
if not csrf:
    raise RuntimeError("Admin login returned no CSRF token")
created = call("/api/admin/agents", method="POST", expected=201, csrf=csrf, body={
    "id": AGENT_ID,
    "name": "ایجنت GitHub سیمرغ",
    "capacity": 1,
    "version": "github-actions-1",
})
token = str(created.get("agent_token") or "")
if len(token) < 32:
    raise RuntimeError("Agent creation returned no token")
with open("/tmp/simorgh-agent-token", "w", encoding="utf-8") as handle:
    handle.write(token)
with open("/tmp/simorgh-agent-id", "w", encoding="utf-8") as handle:
    handle.write(AGENT_ID)
print(json.dumps({"agent_id": AGENT_ID, "created": True, "token_saved": True}, ensure_ascii=False))
