#!/usr/bin/env python3
"""Download a public GoFile file using the current website-token protocol."""
from __future__ import annotations

import argparse
import hashlib
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

USER_AGENT = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36")
LANGUAGE = "en-US"
SALTS = ("12af056dacea0b", "9844d94d963d30")
QUERY = {
    "contentFilter": "",
    "page": 1,
    "pageSize": 1000,
    "sortField": "createTime",
    "sortDirection": -1,
}


def request_json(url: str, *, headers: dict | None = None, data: bytes | None = None, method: str | None = None) -> tuple[int, dict]:
    req = urllib.request.Request(url, data=data, headers=headers or {}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=60) as response:
            raw = response.read()
            status = response.status
    except urllib.error.HTTPError as exc:
        raw = exc.read()
        status = exc.code
    try:
        payload = json.loads(raw.decode("utf-8", errors="replace"))
    except json.JSONDecodeError:
        payload = {"raw": raw.decode("utf-8", errors="replace")[:500]}
    return status, payload


def website_token(account_token: str, window_offset: int, salt: str) -> str:
    window = int(time.time() // 14400) + window_offset
    raw = f"{USER_AGENT}::{LANGUAGE}::{account_token}::{window}::{salt}"
    return hashlib.sha256(raw.encode()).hexdigest()


def headers_for(account_token: str, website: str) -> dict:
    return {
        "Authorization": "Bearer " + account_token,
        "X-Website-Token": website,
        "X-BL": LANGUAGE,
        "User-Agent": USER_AGENT,
        "Accept": "*/*",
        "Origin": "https://gofile.io",
        "Referer": "https://gofile.io/",
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("content_id")
    parser.add_argument("output", type=Path)
    parser.add_argument("--report", type=Path, required=True)
    parser.add_argument("--suffix", default=".apk", help="File suffix to select; empty selects the first file")
    args = parser.parse_args()
    report = {"content_id": args.content_id, "downloaded": False, "attempts": []}
    account_status, account = request_json(
        "https://api.gofile.io/accounts",
        headers={"Content-Type": "application/json", "User-Agent": USER_AGENT},
        data=b"{}",
        method="POST",
    )
    token = str((account.get("data") or {}).get("token") or "")
    report["account_http"] = account_status
    if not token:
        report["error"] = "Could not create GoFile guest account: " + json.dumps(account, ensure_ascii=False)[:500]
        args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2))
        raise SystemExit(1)

    content = {}
    for salt in SALTS:
        for offset in (0, -1):
            website = website_token(token, offset, salt)
            headers = headers_for(token, website)
            url = f"https://api.gofile.io/contents/{args.content_id}?" + urllib.parse.urlencode(QUERY)
            status, payload = request_json(url, headers=headers)
            report["attempts"].append({"salt": salt, "window_offset": offset, "http": status, "status": payload.get("status")})
            if payload.get("status") == "ok":
                content = payload
                break
            if payload.get("status") == "error-rateLimit":
                time.sleep(8)
        if content:
            break
    if not content:
        report["error"] = "GoFile content request failed"
        args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2))
        raise SystemExit(2)

    data = content.get("data") or {}
    children = data.get("children") or {}
    rows = list(children.values()) if isinstance(children, dict) else children
    suffix = args.suffix.lower()
    selected = next((
        row for row in rows
        if not suffix or str(row.get("name", "")).lower().endswith(suffix)
    ), None)
    if not selected:
        report["error"] = f"No file ending in {args.suffix or '(any)'} in GoFile folder"
        args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2))
        raise SystemExit(3)
    url = str(selected.get("link") or selected.get("directLink") or "")
    if not url:
        report["error"] = "GoFile did not return a download URL"
        args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2))
        raise SystemExit(4)
    req = urllib.request.Request(url, headers=headers_for(token, website))
    with urllib.request.urlopen(req, timeout=180) as response:
        content_bytes = response.read()
    args.output.write_bytes(content_bytes)
    report.update({
        "downloaded": True,
        "file_name": str(selected.get("name") or ""),
        "bytes": len(content_bytes),
        "sha256": hashlib.sha256(content_bytes).hexdigest(),
    })
    args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2))
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
