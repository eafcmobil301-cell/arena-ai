"""Small, self-contained app client for the GitHub Agent self-test."""
from __future__ import annotations

import http.cookiejar
import json
import os
import secrets
import time
import urllib.error
import urllib.request

BASE = os.environ.get("SIMORGH_BASE", "https://unlimited313.site/arta-studio").rstrip("/")


class Client:
    def __init__(self) -> None:
        self.jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))
        self.csrf = ""
        self._sensitive_values: set[str] = set()

    def call(self, path: str, *, method: str = "GET", body: dict | None = None,
             expected: int | tuple[int, ...] = 200, csrf: bool = True) -> tuple[int, dict, str]:
        headers = {"Cache-Control": "no-store"}
        data = None
        if body is not None:
            data = json.dumps(body, ensure_ascii=False).encode()
            headers["Content-Type"] = "application/json"
        if csrf and self.csrf and method != "GET":
            headers["X-CSRF-Token"] = self.csrf
        req = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
        try:
            with self.opener.open(req, timeout=60) as response:
                raw = response.read()
                status = response.status
        except urllib.error.HTTPError as exc:
            raw = exc.read()
            status = exc.code
        text = raw.decode("utf-8", errors="replace")
        try:
            payload = json.loads(text) if text else {}
        except json.JSONDecodeError:
            payload = {}
        allowed = (expected,) if isinstance(expected, int) else expected
        if status not in allowed:
            safe_text = text
            for value in self._sensitive_values:
                safe_text = safe_text.replace(value, "[REDACTED]")
            raise RuntimeError(f"{method} {path} HTTP {status}: {safe_text[:1000]}")
        return status, payload, text

    def register(self, label: str) -> dict:
        email = f"simorgh-real-worker-{label}-{int(time.time())}-{secrets.token_hex(3)}@example.com"
        password = "Simorgh-" + secrets.token_hex(12) + "!"
        self._sensitive_values.add(password)
        _, payload, _ = self.call("/api/auth/register", method="POST", expected=201, csrf=False, body={
            "name": "کاربر آزمون Worker واقعی",
            "email": email,
            "password": password,
        })
        self.csrf = str(payload.get("csrf") or "")
        if not self.csrf:
            raise RuntimeError("Registration returned no CSRF token")
        self._sensitive_values.add(self.csrf)
        # Credentials stay in memory and must never enter evidence or logs.
        return {"email": email, "user": payload.get("user")}
