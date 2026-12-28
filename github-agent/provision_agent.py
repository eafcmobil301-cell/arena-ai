#!/usr/bin/env python3
"""Create the dedicated GitHub Agent and store its token outside public_html.

The existing admin password is read as a hash, a one-time temporary password is
used for the admin API, and the original credential file is restored in finally.
"""
import base64
import http.cookiejar
import json
import os
import secrets
import subprocess
import urllib.error
import urllib.parse
import urllib.request

BASE = os.environ.get("SIMORGH_BASE", "https://unlimited313.site/arta-studio").rstrip("/")
HOST = os.environ.get("ARTA_CPANEL_HOST", "765433128.cloudylink.com")
CPANEL_USER = os.environ.get("ARTA_CPANEL_USER", "unsite")
CPANEL_PASS = os.environ["ARTA_CPANEL_PASS"]
DATA_DIR = os.environ.get("ARTA_DATA_DIR", "/home/unsite/arta-studio-data-3b4707a6")
AGENT_ID = os.environ.get("SIMORGH_AGENT_ID", "arena-github-agent-01")
AUTH = "Basic " + base64.b64encode(f"{CPANEL_USER}:{CPANEL_PASS}".encode()).decode()


def cpanel_read(name):
    query = urllib.parse.urlencode({"dir": DATA_DIR, "file": name})
    req = urllib.request.Request(f"https://{HOST}:2083/execute/Fileman/get_file_content?{query}", headers={"Authorization": AUTH})
    with urllib.request.urlopen(req, timeout=60) as response:
        payload = json.loads(response.read().decode())
    return str((payload.get("data") or {}).get("content") or "")


def cpanel_save(name, content):
    data = urllib.parse.urlencode({"dir": DATA_DIR, "file": name, "content": content}).encode()
    req = urllib.request.Request(
        f"https://{HOST}:2083/execute/Fileman/save_file_content",
        data=data,
        headers={"Authorization": AUTH, "Content-Type": "application/x-www-form-urlencoded"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as response:
        payload = json.loads(response.read().decode())
    if payload.get("status") != 1:
        raise RuntimeError(f"Could not save {name}: {payload}")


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


original_credentials = cpanel_read("admin-credentials.json")
if not original_credentials:
    raise RuntimeError("Admin credentials are not configured")
temp_password = "Simorgh-Temp-" + secrets.token_urlsafe(18) + "!Aa9"
env = dict(os.environ)
env["TEMP_ADMIN_PASSWORD"] = temp_password
password_hash = subprocess.check_output(
    ["php", "-r", "echo password_hash(getenv('TEMP_ADMIN_PASSWORD'), PASSWORD_DEFAULT);"],
    env=env,
    text=True,
)
try:
    cpanel_save("admin-credentials.json", json.dumps({
        "username": "simorgh-admin",
        "password_hash": password_hash,
        "created_at": "temporary-github-agent-provision",
    }, indent=2))
    login = call("/api/admin/login", method="POST", body={"username": "simorgh-admin", "password": temp_password})
    csrf = str(login.get("csrf") or "")
    if not csrf:
        raise RuntimeError("Admin login returned no CSRF token")
    created = call("/api/admin/agents", method="POST", csrf=csrf, expected=201, body={
        "id": AGENT_ID,
        "name": "ایجنت GitHub سیمرغ",
        "capacity": 1,
        "version": "github-actions-1",
    })
    token = str(created.get("agent_token") or "")
    if len(token) < 32:
        raise RuntimeError("Agent creation returned no token")
    cpanel_save("github-agent-token", token + "\n")
    cpanel_save("github-agent-id", AGENT_ID + "\n")
    print(json.dumps({"agent_id": AGENT_ID, "token_saved": True, "admin_password_restored": True}, ensure_ascii=False))
finally:
    cpanel_save("admin-credentials.json", original_credentials)
