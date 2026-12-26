#!/usr/bin/env python3
"""Live end-to-end checks for Simorgh Studio, app generation and paper trading."""
from __future__ import annotations

import http.cookiejar
import json
import os
import time
import urllib.error
import urllib.request
import uuid
import zipfile
from io import BytesIO
from typing import Any

BASE = os.environ.get("PUBLIC_BASE", "https://unlimited313.site/arta-studio").rstrip("/")
REPORT: dict[str, Any] = {"base": BASE, "checks": {}, "errors": []}


def client() -> urllib.request.OpenerDirector:
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))


def call(opener, method: str, path: str, body: dict | None = None, csrf: str = "", raw: bool = False):
    headers = {"Accept": "*/*"}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    if csrf and method != "GET":
        headers["X-CSRF-Token"] = csrf
    request = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
    try:
        with opener.open(request, timeout=90) as response:
            payload = response.read()
            status = response.status
            response_headers = dict(response.headers)
    except urllib.error.HTTPError as error:
        payload = error.read()
        status = error.code
        response_headers = dict(error.headers)
    if raw:
        return status, payload, response_headers
    try:
        parsed = json.loads(payload)
    except Exception:
        parsed = {"raw": payload[:300].decode(errors="replace")}
    return status, parsed, response_headers


def register(label: str):
    opener = client()
    email = f"simorgh-studio-{label}-{uuid.uuid4().hex[:10]}@example.com"
    status, data, _ = call(opener, "POST", "/api/auth/register", {
        "name": f"Studio {label}", "email": email, "password": "Simorgh-Test-123!",
    })
    assert status == 201, (label, status, data)
    return opener, data["csrf"], email, data["user"]["id"]


def main() -> None:
    opener, csrf, email, user_id = register("a")
    REPORT["test_account"] = {"email": email, "password": "Simorgh-Test-123!", "user_id": user_id}

    status, data, _ = call(opener, "POST", "/api/studio/generate", {
        "type": "image", "prompt": "کوهستان بنفش و طلوع خورشید",
    }, csrf)
    assert status == 201, (status, data)
    image = data["file"]
    REPORT["checks"]["image_generation"] = {"job": data["job"]["id"], "file": image["id"]}
    status, png, headers = call(opener, "GET", image["url"].removeprefix("/arta-studio"), raw=True)
    assert status == 200 and png[:8] == b"\x89PNG\r\n\x1a\n" and len(png) > 1000, (status, len(png))
    REPORT["checks"]["image_download"] = {"bytes": len(png), "type": headers.get("Content-Type")}

    status, data, _ = call(opener, "POST", "/api/studio/generate", {
        "type": "audio", "prompt": "موج آرام و بافت مینیمال",
    }, csrf)
    assert status == 201, (status, data)
    status, wav, _ = call(opener, "GET", data["file"]["url"].removeprefix("/arta-studio"), raw=True)
    assert status == 200 and wav[:4] == b"RIFF" and wav[8:12] == b"WAVE", (status, len(wav))
    REPORT["checks"]["audio_generation"] = {"bytes": len(wav), "duration_seconds": 6}

    status, data, _ = call(opener, "POST", "/api/studio/generate", {
        "type": "video", "prompt": "نورهای متحرک نئونی",
    }, csrf)
    assert status == 201, (status, data)
    status, avi, _ = call(opener, "GET", data["file"]["url"].removeprefix("/arta-studio"), raw=True)
    assert status == 200 and avi[:4] == b"RIFF" and avi[8:12] == b"AVI " and avi.count(b"00dc") >= 60, (status, len(avi))
    REPORT["checks"]["video_generation"] = {"bytes": len(avi), "frames": 30}

    status, data, _ = call(opener, "POST", "/api/apps/generate", {
        "name": "آزمون سیمرغ", "description": "اپ آزمون تولید واقعی", "template": "tasks", "color": "#7c3aed",
    }, csrf)
    assert status == 201, (status, data)
    app = data["app"]
    status, preview, _ = call(opener, "GET", app["preview_url"].removeprefix("/arta-studio"), raw=True)
    assert status == 200 and b"serviceWorker" in preview, status
    status, bundle, _ = call(opener, "GET", app["download_url"].removeprefix("/arta-studio"), raw=True)
    assert status == 200 and zipfile.ZipFile(BytesIO(bundle)).testzip() is None, status
    REPORT["checks"]["app_generation"] = {"id": app["id"], "files": app["files"], "zip_bytes": len(bundle)}

    market = None
    for attempt in range(3):
        status, market, _ = call(opener, "GET", "/api/market/prices")
        if status == 200 and market.get("prices"):
            break
        time.sleep(3)
    assert status == 200 and market and market.get("prices"), (status, market)
    REPORT["checks"]["market_prices"] = {"source": market.get("source"), "count": len(market["prices"])}
    status, analysis, _ = call(opener, "GET", "/api/market/analysis?symbol=BTC")
    assert status == 200 and analysis.get("analysis", {}).get("points"), (status, analysis)
    REPORT["checks"]["market_analysis"] = {
        "trend": analysis["analysis"]["trend"], "rsi": analysis["analysis"]["rsi_14"],
        "source": analysis["analysis"]["source"],
    }
    status, order, _ = call(opener, "POST", "/api/market/orders", {
        "symbol": "BTC", "side": "buy", "quantity": 0.001,
    }, csrf)
    assert status == 201, (status, order)
    REPORT["checks"]["paper_order"] = {"id": order["order"]["id"], "price": order["order"]["price"], "mode": order["order"]["mode"]}
    status, portfolio, _ = call(opener, "GET", "/api/market/portfolio")
    assert status == 200 and portfolio["portfolio"]["positions"], (status, portfolio)
    REPORT["checks"]["portfolio"] = {"equity": portfolio["portfolio"]["equity"]}

    other, other_csrf, other_email, _ = register("b")
    status, _, _ = call(other, "GET", image["url"].removeprefix("/arta-studio"), raw=True)
    assert status == 404, ("cross-user file", status)
    status, _, _ = call(other, "GET", app["download_url"].removeprefix("/arta-studio"), raw=True)
    assert status == 404, ("cross-user app", status)
    status, other_conversations, _ = call(other, "GET", "/api/conversations")
    assert status == 200 and other_conversations["conversations"] == [], (status, other_conversations)
    REPORT["checks"]["isolation"] = {"other_user": other_email, "file": 404, "app": 404, "conversations": 0}

    print(json.dumps(REPORT, ensure_ascii=False, indent=2))
    with open(os.environ.get("STUDIO_REPORT", "/tmp/studio-report.json"), "w", encoding="utf-8") as handle:
        json.dump(REPORT, handle, ensure_ascii=False, indent=2)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        REPORT["errors"].append(str(error))
        print(json.dumps(REPORT, ensure_ascii=False, indent=2))
        with open(os.environ.get("STUDIO_REPORT", "/tmp/studio-report.json"), "w", encoding="utf-8") as handle:
            json.dump(REPORT, handle, ensure_ascii=False, indent=2)
        raise