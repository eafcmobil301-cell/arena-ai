"""Search adapters with honest provider status and local-first music search."""

from __future__ import annotations

import ipaddress
import json
import os
import re
import socket
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Iterable

from .music_synth import MOODS

USER_AGENT = "ARTA-Studio/0.2 (+local creative agent)"
AUDIO_EXTENSIONS = {".mp3", ".wav", ".ogg", ".m4a", ".aac", ".flac", ".opus"}


def _direct_audio_url(url: str | None) -> str | None:
    """Return a URL only when it points directly to an audio file (no page ripping)."""
    if not url:
        return None
    try:
        suffix = Path(urllib.parse.urlparse(url).path).suffix.lower()
    except Exception:
        return None
    return url if suffix in AUDIO_EXTENSIONS else None


def _get_json(url: str, *, headers: dict | None = None, timeout: int = 15) -> dict:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, **(headers or {})})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8", errors="replace"))


def search_provider_status() -> dict:
    if os.environ.get("ARTA_SEARXNG_URL"):
        return {"provider": "searxng", "configured": True}
    if os.environ.get("BRAVE_SEARCH_API_KEY"):
        return {"provider": "brave", "configured": True}
    return {
        "provider": "local+github",
        "configured": False,
        "note": "جست‌وجوی وب عمومی برای فعال‌شدن به ARTA_SEARXNG_URL یا BRAVE_SEARCH_API_KEY نیاز دارد؛ جست‌وجوی GitHub و کتابخانهٔ محلی فعال است.",
    }


def web_search(query: str, limit: int = 6) -> dict:
    query = query.strip()
    if not query:
        return {"query": query, "provider": "none", "results": []}
    limit = max(1, min(limit, 12))
    if os.environ.get("ARTA_SEARXNG_URL"):
        base = os.environ["ARTA_SEARXNG_URL"].rstrip("/")
        url = f"{base}/search?{urllib.parse.urlencode({'q': query, 'format': 'json', 'language': 'fa'})}"
        try:
            payload = _get_json(url, timeout=20)
            results = [
                {
                    "title": item.get("title") or "بدون عنوان",
                    "url": item.get("url"),
                    "snippet": item.get("content") or "",
                    "source": item.get("engine") or "SearXNG",
                    "kind": "web",
                    "audio_url": _direct_audio_url(item.get("url")),
                }
                for item in payload.get("results", [])[:limit]
                if item.get("url")
            ]
            return {"query": query, "provider": "searxng", "results": results}
        except Exception as exc:
            return {"query": query, "provider": "searxng", "results": [], "error": str(exc)[:300]}
    if os.environ.get("BRAVE_SEARCH_API_KEY"):
        url = f"https://api.search.brave.com/res/v1/web/search?{urllib.parse.urlencode({'q': query, 'count': limit})}"
        try:
            payload = _get_json(
                url,
                headers={
                    "Accept": "application/json",
                    "X-Subscription-Token": os.environ["BRAVE_SEARCH_API_KEY"],
                },
                timeout=20,
            )
            results = [
                {
                    "title": item.get("title") or "بدون عنوان",
                    "url": item.get("url"),
                    "snippet": item.get("description") or "",
                    "source": "Brave",
                    "kind": "web",
                    "audio_url": _direct_audio_url(item.get("url")),
                }
                for item in (payload.get("web") or {}).get("results", [])[:limit]
                if item.get("url")
            ]
            return {"query": query, "provider": "brave", "results": results}
        except Exception as exc:
            return {"query": query, "provider": "brave", "results": [], "error": str(exc)[:300]}

    # A useful, actually available fallback in this sandbox: GitHub repository search.
    github_terms = (
        "github", "گیت‌هاب", "گیت هاب", "repo", "مخزن", "کد", "python", "javascript",
        "library", "framework", "ابزار", "کتابخانه", "ادیت", "تدوین", "موشن", "motion",
        "ffmpeg", "remotion", "editor", "video editing", "audio", "music", "آهنگ", "موسیقی",
    )
    if any(word in query.lower() for word in github_terms):
        return github_search(query, limit)
    return {
        "query": query,
        "provider": "local",
        "results": [],
        "note": search_provider_status()["note"],
    }


def github_search(query: str, limit: int = 6) -> dict:
    cleaned = re.sub(r"(github|گیت‌هاب|گیت هاب|repo|مخزن|کد|search|سرچ|پیدا کن)", " ", query, flags=re.I)
    cleaned = " ".join(cleaned.split()) or query
    url = "https://api.github.com/search/repositories?" + urllib.parse.urlencode(
        {"q": cleaned, "sort": "stars", "order": "desc", "per_page": max(1, min(limit, 10))}
    )
    try:
        payload = _get_json(url, headers={"Accept": "application/vnd.github+json"}, timeout=20)
        results = [
            {
                "title": item.get("full_name"),
                "url": item.get("html_url"),
                "snippet": item.get("description") or "بدون توضیح",
                "source": "GitHub",
                "kind": "repository",
                "stars": item.get("stargazers_count", 0),
                "language": item.get("language"),
            }
            for item in payload.get("items", [])[:limit]
        ]
        return {"query": query, "provider": "github", "results": results}
    except Exception as exc:
        return {"query": query, "provider": "github", "results": [], "error": str(exc)[:300]}


def detect_mood(query: str) -> str:
    lowered = query.lower()
    if any(word in lowered for word in ("آرام", "relax", "calm", "نرم", "piano", "پیانو")):
        return "calm"
    if any(word in lowered for word in ("حماس", "epic", "cinematic", "cinematic", "trailer", "ترسناک")):
        return "epic"
    if any(word in lowered for word in ("فضا", "ambient", "chill", "meditation", "مدیتیشن")):
        return "ambient"
    return "energy"


def search_music(query: str, catalog: Iterable[dict], local_audio: Iterable[dict] = (), limit: int = 8) -> dict:
    lowered = query.lower()
    mood = detect_mood(query)
    scored: list[tuple[float, dict]] = []
    catalog = list(catalog)
    catalog_paths = {item.get("path") for item in catalog if item.get("path")}
    for item in catalog:
        score = 0.0
        if item.get("mood") == mood:
            score += 5
        haystack = " ".join(
            [str(item.get("title", "")), str(item.get("mood", "")), " ".join(item.get("tags", []))]
        ).lower()
        for word in re.split(r"\s+", lowered):
            if len(word) > 1 and word in haystack:
                score += 2
        scored.append((score, {**item, "source": "ARTA Original", "kind": "music", "local": True}))
    for item in local_audio:
        if item.get("path") in catalog_paths:
            continue
        name = str(item.get("name", ""))
        score = 1.0
        for word in re.split(r"\s+", lowered):
            if len(word) > 1 and word.lower() in name.lower():
                score += 3
        scored.append(
            (
                score,
                {
                    "id": item.get("id"),
                    "title": name,
                    "path": item.get("path"),
                    "source": "Uploaded audio",
                    "kind": "music",
                    "local": True,
                    "duration": (item.get("media") or {}).get("duration"),
                    "license": "user-provided",
                },
            )
        )
    scored.sort(key=lambda pair: pair[0], reverse=True)
    local_results = [item for score, item in scored if score > 0][:limit]

    remote_results: list[dict] = []
    jamendo_client = os.environ.get("JAMENDO_CLIENT_ID")
    if jamendo_client:
        params = urllib.parse.urlencode(
            {
                "client_id": jamendo_client,
                "format": "json",
                "limit": limit,
                "search": query,
                "include": "musicinfo",
                "audioformat": "mp32",
            }
        )
        try:
            payload = _get_json(f"https://api.jamendo.com/v3.0/tracks/?{params}", timeout=20)
            for item in payload.get("results", []):
                remote_results.append(
                    {
                        "id": f"jamendo-{item.get('id')}",
                        "title": item.get("name"),
                        "artist": item.get("artist_name"),
                        "url": item.get("shareurl"),
                        "audio_url": item.get("audiodownload") or item.get("audio"),
                        "source": "Jamendo",
                        "kind": "music",
                        "local": False,
                        "duration": item.get("duration"),
                        "license": item.get("license_ccurl") or "check-license",
                    }
                )
        except Exception:
            pass

    web = web_search(f"{query} music free license", limit=4) if not remote_results else {"results": []}
    return {
        "query": query,
        "mood": mood,
        "provider": "jamendo" if remote_results else "local",
        "results": [*remote_results, *local_results, *web.get("results", [])][:limit],
        "web_results": web.get("results", []),
        "note": None if remote_results else "از موسیقی‌های اورجینال داخلی استفاده شد؛ برای نتایج موسیقی اینترنتی JAMENDO_CLIENT_ID یا موتور جست‌وجو را تنظیم کن.",
    }


def is_safe_remote_url(url: str) -> bool:
    try:
        parsed = urllib.parse.urlparse(url)
        if parsed.scheme != "https" or not parsed.hostname:
            return False
        if parsed.hostname in {"localhost", "127.0.0.1", "0.0.0.0"}:
            return False
        addresses = socket.getaddrinfo(parsed.hostname, 443, type=socket.SOCK_STREAM)
        for address in addresses:
            ip = ipaddress.ip_address(address[4][0])
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
                return False
        return True
    except Exception:
        return False


class _SafeAudioRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not is_safe_remote_url(newurl):
            raise ValueError("مقصد تغییرمسیر دانلود امن نیست.")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def download_audio(url: str, destination: Path, max_bytes: int = 30 * 1024 * 1024) -> Path:
    if not is_safe_remote_url(url):
        raise ValueError("نشانی دانلود امن نیست.")
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    opener = urllib.request.build_opener(_SafeAudioRedirect)
    with opener.open(request, timeout=30) as response:
        content_type = response.headers.get("Content-Type", "")
        if content_type and not any(kind in content_type.lower() for kind in ("audio", "mpeg", "ogg", "octet-stream")):
            raise ValueError(f"نوع فایل صوتی نیست: {content_type}")
        total = 0
        with destination.open("wb") as handle:
            while True:
                chunk = response.read(256 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > max_bytes:
                    raise ValueError("حجم فایل موسیقی از سقف مجاز بیشتر است.")
                handle.write(chunk)
    if total == 0:
        raise ValueError("فایل موسیقی خالی است.")
    return destination
