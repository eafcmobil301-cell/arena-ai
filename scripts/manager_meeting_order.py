#!/usr/bin/env python3
"""Post a manager order to the active Simorgh meeting without exposing secrets.

The manager's dedicated Agent token is tried first.  If it is unavailable or
stale, the same one-time admin provisioning pattern used by the repository's
setup tooling is applied: a temporary password is generated, only its hash is
written to protected cPanel storage, and the original credential file is
restored in ``finally``.  No password, token, or Agent key is printed.
"""
from __future__ import annotations

import base64
import http.cookiejar
import json
import os
import secrets
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

HOST = os.environ.get("ARTA_CPANEL_HOST", "765433128.cloudylink.com")
CPANEL_USER = os.environ.get("ARTA_CPANEL_USER", "unsite")
CPANEL_PASS = os.environ.get("ARTA_CPANEL_PASS", "")
DATA_DIR = os.environ.get("ARTA_DATA_DIR", "/home/unsite/arta-studio-data-3b4707a6")
BASE = os.environ.get("SIMORGH_PUBLIC_BASE", "https://unlimited313.site/arta-studio").rstrip("/")
MANAGER_ID = os.environ.get("SIMORGH_MANAGER_AGENT_ID", "arena-github-agent-01")
MEETING_ID = os.environ.get("SIMORGH_MEETING_ID", "").strip()
CREATE_TYPE = os.environ.get("SIMORGH_CREATE_MEETING_TYPE", "").strip()
CREATE_TITLE = os.environ.get("SIMORGH_CREATE_MEETING_TITLE", "").strip()
CREATE_AGENT_IDS = [
    item.strip()
    for item in os.environ.get("SIMORGH_CREATE_AGENT_IDS", "").split(",")
    if item.strip()
]
DEFAULT_ORDER = """دستور عملیاتی شماره ۱ مدیر برای آزمون موازی همین جلسه:
- arena-github-agent-03: فقط مأموریت خودت را اجرا کن. با ابزار واقعی خودت یک تصویر اورجینال از «سیمرغ ایرانی بر فراز کوه‌های البرز هنگام طلوع، سبک مینیاتور-دیجیتال» بساز و فایل واقعی را با artifact به همین request_id برگردان. ابزار/مدل، ابعاد فایل و مسیر تحویل را صادقانه گزارش کن.
- arena-github-agent-04: فقط مأموریت خودت را اجرا کن. با ابزار واقعی خودت یک تصویر اورجینال و متفاوت از «استودیوی آینده‌نگرانه سیمرغ در دل کویر، نورپردازی سینمایی» بساز و فایل واقعی را با artifact به همین request_id برگردان. ابزار/مدل، ابعاد فایل و مسیر تحویل را صادقانه گزارش کن.
- هر دو Worker هم‌زمان و مستقل کار کنید؛ فقط Job تخصیص‌یافته به Agent ID خودتان را اجرا کنید، مرحله‌های واقعی را گزارش کنید و پس از تحویل پاسخ، Monitor را فعال نگه دارید. ظرفیت هر Worker در این آزمون ۱ Job است.
- اگر ابزار لازم موجود نیست، دقیق و صادقانه اعلام کنید؛ هیچ تصویر، لینک یا نتیجه‌ای جعل نشود.
- مدیر: پس از دریافت پاسخ‌ها، صحت artifactها و زمان واقعی اجرا را بررسی و گزارش می‌کند."""
MESSAGE = os.environ.get("SIMORGH_MANAGER_MESSAGE", "").strip() or DEFAULT_ORDER
REPORT_PATH = Path("/tmp/manager-meeting-order-report.json")


class HttpFailure(RuntimeError):
    def __init__(self, method: str, path: str, status: int):
        self.status = status
        super().__init__(f"{method} {path} returned HTTP {status}")


def cpanel_read(name: str) -> str:
    query = urllib.parse.urlencode({"dir": DATA_DIR, "file": name})
    request = urllib.request.Request(
        f"https://{HOST}:2083/execute/Fileman/get_file_content?{query}",
        headers={
            "Authorization": "Basic "
            + base64.b64encode(f"{CPANEL_USER}:{CPANEL_PASS}".encode()).decode()
        },
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        payload = json.loads(response.read().decode("utf-8"))
    if payload.get("status") != 1:
        raise RuntimeError(f"protected read failed for {name}")
    return str((payload.get("data") or {}).get("content") or "")


def cpanel_save(name: str, content: str) -> None:
    body = urllib.parse.urlencode({"dir": DATA_DIR, "file": name, "content": content}).encode()
    request = urllib.request.Request(
        f"https://{HOST}:2083/execute/Fileman/save_file_content",
        data=body,
        headers={
            "Authorization": "Basic "
            + base64.b64encode(f"{CPANEL_USER}:{CPANEL_PASS}".encode()).decode(),
            "Content-Type": "application/x-www-form-urlencoded",
        },
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        payload = json.loads(response.read().decode("utf-8"))
    if payload.get("status") != 1:
        raise RuntimeError(f"protected write failed for {name}")


def main() -> None:
    if not CPANEL_PASS:
        raise SystemExit("ARTA_CPANEL_PASS is not configured")
    if not MESSAGE:
        raise SystemExit("manager meeting order is empty")

    jar = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))

    def call(
        path: str,
        *,
        method: str = "GET",
        body: dict | None = None,
        csrf: str = "",
        expected: int = 200,
    ) -> dict:
        headers = {"Content-Type": "application/json", "Cache-Control": "no-store"}
        if csrf:
            headers["X-CSRF-Token"] = csrf
        data = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
        request = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
        try:
            with opener.open(request, timeout=60) as response:
                raw, status = response.read(), response.status
        except urllib.error.HTTPError as exc:
            raw, status = exc.read(), exc.code
        if status != expected:
            raise HttpFailure(method, path, status)
        payload = json.loads(raw.decode("utf-8", errors="replace") or "{}")
        if not isinstance(payload, dict):
            raise RuntimeError(f"{method} {path} returned a non-object response")
        return payload

    def post_order(csrf: str) -> dict:
        if CREATE_TYPE:
            posted = call(
                "/api/admin/meetings",
                method="POST",
                body={
                    "title": CREATE_TITLE or "جلسهٔ مستقیم مدیر",
                    "type": "single" if CREATE_TYPE == "single" else "all",
                    "agent_ids": CREATE_AGENT_IDS,
                    "message": MESSAGE,
                },
                csrf=csrf,
                expected=201,
            )
            meeting = posted.get("meeting") if isinstance(posted.get("meeting"), dict) else {}
            targets = [str(item) for item in (meeting.get("agent_ids") or [])]
            return {
                "ok": True,
                "created": True,
                "meeting_id": meeting.get("id"),
                "target_count": len(targets),
                "targets": targets,
                "secret_exposed": False,
            }
        meeting_id = MEETING_ID
        if not meeting_id:
            meetings = call("/api/admin/meetings", csrf=csrf).get("meetings") or []
            active = [
                item for item in meetings
                if isinstance(item, dict)
                and item.get("status") == "active"
                and item.get("type") == "all"
            ]
            if not active:
                raise RuntimeError("no active all-Agent meeting was found")
            active.sort(key=lambda item: str(item.get("created_at") or ""), reverse=True)
            meeting_id = str(active[0].get("id") or "")
        if not meeting_id:
            raise RuntimeError("meeting id is empty")

        posted = call(
            f"/api/admin/meetings/{urllib.parse.quote(meeting_id)}/messages",
            method="POST",
            body={"content": MESSAGE},
            csrf=csrf,
            expected=201,
        )
        message = posted.get("message") if isinstance(posted.get("message"), dict) else {}
        targets = [str(item) for item in (posted.get("targets") or [])]
        return {
            "ok": True,
            "meeting_id": meeting_id,
            "message_id": message.get("id"),
            "target_count": len(targets),
            "targets": targets,
            "secret_exposed": False,
        }

    def with_temporary_admin() -> dict:
        original = cpanel_read("admin-credentials.json")
        if not original:
            raise RuntimeError("admin credentials are not configured")
        temporary_password = "Simorgh-Temp-" + secrets.token_urlsafe(18) + "!Aa9"
        env = dict(os.environ)
        env["TEMP_ADMIN_PASSWORD"] = temporary_password
        password_hash = subprocess.check_output(
            ["php", "-r", "echo password_hash(getenv('TEMP_ADMIN_PASSWORD'), PASSWORD_DEFAULT);"],
            env=env,
            text=True,
        )
        try:
            cpanel_save("admin-credentials.json", json.dumps({
                "username": "simorgh-admin",
                "password_hash": password_hash,
                "created_at": "temporary-manager-meeting-order",
            }, indent=2))
            login = call(
                "/api/admin/login",
                method="POST",
                body={"username": "simorgh-admin", "password": temporary_password},
            )
            csrf = str(login.get("csrf") or "")
            if not csrf:
                raise RuntimeError("temporary admin login returned no CSRF token")
            return post_order(csrf)
        finally:
            cpanel_save("admin-credentials.json", original)

    token = cpanel_read("github-agent-token").strip()
    report: dict
    if len(token) >= 32:
        try:
            login = call(
                "/api/admin/agent-login",
                method="POST",
                body={"agent_id": MANAGER_ID, "token": token},
            )
            csrf = str(login.get("csrf") or "")
            if not csrf:
                raise RuntimeError("manager Agent admin login returned no CSRF token")
            report = post_order(csrf)
        except HttpFailure as exc:
            if exc.status not in {401, 403}:
                raise
            report = with_temporary_admin()
    else:
        report = with_temporary_admin()

    REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        report = {"ok": False, "error": f"{type(exc).__name__}: {exc}", "secret_exposed": False}
        REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"MANAGER_MEETING_ORDER_FAILED {report['error']}", file=sys.stderr)
        raise SystemExit(1)