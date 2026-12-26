"""Search adapters with honest provider status and local-first music search."""

from __future__ import annotations

import html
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

USER_AGENT = "Simorgh-Studio/1.0 (+local creative agent)"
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


def google_credentials() -> tuple[str, str] | None:
    key = os.environ.get("GOOGLE_API_KEY") or os.environ.get("GOOGLE_SEARCH_API_KEY")
    cx = os.environ.get("GOOGLE_CSE_ID") or os.environ.get("GOOGLE_SEARCH_ENGINE_ID")
    return (key, cx) if key and cx else None


def search_provider_status() -> dict:
    if google_credentials():
        return {"provider": "google", "configured": True}
    if os.environ.get("ARTA_SEARXNG_URL"):
        return {"provider": "searxng", "configured": True}
    if os.environ.get("BRAVE_SEARCH_API_KEY"):
        return {"provider": "brave", "configured": True}
    return {
        "provider": "google-public",
        "configured": False,
        "google_attempted": True,
        "fallbacks": ["wikipedia", "wikimedia-commons", "github"],
        "note": (
            "برای هر ویدیو جست‌وجوی مستقیم Google انجام می‌شود. برای نتایج رسمی و پایدار "
            "GOOGLE_API_KEY و GOOGLE_CSE_ID را تنظیم کن؛ در نبود آن، منبع‌های جایگزین "
            "Wikipedia/Wikimedia و GitHub با وضعیت جداگانه استفاده می‌شوند."
        ),
    }


def google_search(query: str, limit: int = 6, *, images: bool = False) -> dict:
    credentials = google_credentials()
    if not credentials:
        return {
            "query": query,
            "provider": "google",
            "configured": False,
            "results": [],
            "note": "برای جست‌وجوی Google، GOOGLE_API_KEY و GOOGLE_CSE_ID لازم است.",
        }
    key, cx = credentials
    params = {
        "key": key,
        "cx": cx,
        "q": query,
        "num": max(1, min(limit, 10)),
        "safe": "active",
    }
    if images:
        params["searchType"] = "image"
        params["rights"] = "cc_publicdomain,cc_attribute,cc_sharealike"
    url = "https://www.googleapis.com/customsearch/v1?" + urllib.parse.urlencode(params)
    try:
        payload = _get_json(url, timeout=20)
        results = []
        for item in payload.get("items", [])[:limit]:
            image = item.get("image") or {}
            results.append(
                {
                    "title": item.get("title") or "بدون عنوان",
                    "url": item.get("link"),
                    "snippet": item.get("snippet") or "",
                    "source": "Google Images" if images else "Google",
                    "kind": "image" if images else "web",
                    "page_url": image.get("contextLink") or item.get("link"),
                    "thumbnail": image.get("thumbnailLink"),
                    "width": image.get("width"),
                    "height": image.get("height"),
                    "license": "Google usage-rights filter",
                }
            )
        return {
            "query": query,
            "provider": "google-images" if images else "google",
            "configured": True,
            "results": results,
        }
    except Exception as exc:
        return {
            "query": query,
            "provider": "google",
            "configured": True,
            "results": [],
            "error": str(exc)[:300],
        }



def google_public_search(query: str, limit: int = 6) -> dict:
    """Best-effort, keyless Google web search with an honest failure status.

    Google may serve a consent/CAPTCHA page or block data-center traffic.  The
    caller must treat an empty result as a real failure rather than presenting
    local knowledge as a Google result.
    """
    query = query.strip()
    if not query:
        return {"query": query, "provider": "google-public", "results": []}
    language = "fa" if re.search(r"[؀-ۿ]", query) else "en"
    url = "https://www.google.com/search?" + urllib.parse.urlencode(
        {
            "q": query,
            "num": max(1, min(limit, 10)),
            "hl": language,
            "safe": "active",
            "gbv": "1",
        }
    )
    try:
        request = urllib.request.Request(
            url,
            headers={
                "User-Agent": (
                    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
                    "(KHTML, like Gecko) Chrome/126.0 Safari/537.36"
                ),
                "Accept": "text/html,application/xhtml+xml",
                "Accept-Language": "fa,en;q=0.8" if language == "fa" else "en-US,en;q=0.9",
                # A consent cookie avoids treating the GDPR interstitial as an
                # organic-result page.  It is static and contains no user data.
                "Cookie": "CONSENT=YES+cb; SOCS=CAI",
            },
        )
        with urllib.request.urlopen(request, timeout=10) as response:
            page = response.read(900_000).decode("utf-8", errors="replace")
        if re.search(r"captcha|unusual traffic|consent\.google|Our systems have detected", page, re.I):
            return {
                "query": query,
                "provider": "google-public",
                "results": [],
                "error": "Google returned a consent or anti-automation page.",
            }
        snippet_blocks = re.findall(
            r'<div[^>]*class="[^"]*(?:VwiC3b|lEBKkf|s3v9rd)[^"]*"[^>]*>(.*?)</div>',
            page,
            flags=re.I | re.S,
        )
        snippets = [_strip_html(block) for block in snippet_blocks]
        results: list[dict] = []
        seen: set[str] = set()
        # Organic result anchors usually contain an <h3>.  Keep the parser
        # intentionally small and never execute anything from the page.
        pattern = re.compile(r'<a\b[^>]*href="([^"]+)"[^>]*>(.*?)</a>', re.I | re.S)
        for href, body in pattern.findall(page):
            if "<h3" not in body.lower():
                continue
            href = href.replace("&amp;", "&")
            if href.startswith("/url?"):
                parsed = urllib.parse.parse_qs(urllib.parse.urlparse(href).query)
                target = (parsed.get("q") or parsed.get("url") or [""])[0]
            elif href.startswith("https://") and "google." not in urllib.parse.urlparse(href).netloc:
                target = href
            else:
                continue
            if not target.startswith("https://") or target in seen:
                continue
            title = _strip_html(re.sub(r"<h3[^>]*>", "", body, flags=re.I))
            title = re.sub(r"\s+", " ", title).strip()
            if not title:
                continue
            seen.add(target)
            snippet = snippets[len(results)] if len(results) < len(snippets) else ""
            results.append(
                {
                    "title": title[:180],
                    "url": target,
                    "snippet": snippet[:400],
                    "source": "Google",
                    "kind": "web",
                }
            )
            if len(results) >= limit:
                break
        return {
            "query": query,
            "provider": "google-public",
            "configured": True,
            "results": results,
        }
    except Exception as exc:
        return {
            "query": query,
            "provider": "google-public",
            "configured": True,
            "results": [],
            "error": str(exc)[:300],
        }

def public_web_fallback(query: str, limit: int = 6) -> dict:
    """Complementary keyless web results when Google is unreachable.

    This is deliberately a separate provider.  It never labels these rows as
    Google results; the research card keeps both attempts visible.
    """
    query = query.strip()
    if not query:
        return {"query": query, "provider": "web-fallback", "results": []}
    endpoints = (
        ("duckduckgo", "https://html.duckduckgo.com/html/?" + urllib.parse.urlencode({"q": query})),
        ("bing", "https://www.bing.com/search?" + urllib.parse.urlencode({"q": query, "count": limit})),
    )
    for provider, url in endpoints:
        try:
            request = urllib.request.Request(
                url,
                headers={
                    "User-Agent": (
                        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
                        "(KHTML, like Gecko) Chrome/126.0 Safari/537.36"
                    ),
                    "Accept": "text/html,application/xhtml+xml",
                    "Accept-Language": "fa,en;q=0.8",
                },
            )
            with urllib.request.urlopen(request, timeout=10) as response:
                page = response.read(900_000).decode("utf-8", errors="replace")
            results: list[dict] = []
            seen: set[str] = set()
            if provider == "duckduckgo":
                blocks = re.findall(r'<div[^>]*class="[^"]*result[^"]*"[^>]*>(.*?)</div>\s*</div>', page, re.I | re.S)
                for block in blocks:
                    link = re.search(r'<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>(.*?)</a>', block, re.I | re.S)
                    if not link:
                        continue
                    href = link.group(1).replace("&amp;", "&")
                    if "uddg=" in href:
                        href = urllib.parse.parse_qs(urllib.parse.urlparse(href).query).get("uddg", [""])[0]
                    if not href.startswith("https://") or href in seen:
                        continue
                    seen.add(href)
                    snippet_match = re.search(r'class="[^"]*result__snippet[^"]*"[^>]*>(.*?)</(?:a|div)>', block, re.I | re.S)
                    results.append({
                        "title": _strip_html(link.group(2))[:180],
                        "url": href,
                        "snippet": _strip_html(snippet_match.group(1) if snippet_match else "")[:400],
                        "source": "DuckDuckGo",
                        "kind": "web",
                    })
                    if len(results) >= limit:
                        break
            else:
                blocks = re.findall(r'<li[^>]*class="b_algo"[^>]*>(.*?)</li>', page, re.I | re.S)
                for block in blocks:
                    link = re.search(r'<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>(.*?)</a>', block, re.I | re.S)
                    if not link:
                        continue
                    href = link.group(1).replace("&amp;", "&")
                    if not href.startswith("https://") or href in seen:
                        continue
                    seen.add(href)
                    snippet_match = re.search(r'<p[^>]*>(.*?)</p>', block, re.I | re.S)
                    results.append({
                        "title": _strip_html(link.group(2))[:180],
                        "url": href,
                        "snippet": _strip_html(snippet_match.group(1) if snippet_match else "")[:400],
                        "source": "Bing",
                        "kind": "web",
                    })
                    if len(results) >= limit:
                        break
            if results:
                return {"query": query, "provider": provider, "results": results}
        except Exception as exc:
            last_error = str(exc)[:300]
            continue
    return {"query": query, "provider": "web-fallback", "results": [], "error": locals().get("last_error", "")}


def google_public_image_search(query: str, limit: int = 6) -> dict:
    """Best-effort Google Images references without using a credential.

    Google's public image HTML changes frequently.  The parser only extracts
    the image URL and source page from ``imgres`` links; callers must treat
    these as references and check the source licence before reuse.
    """
    query = query.strip()
    if not query:
        return {"query": query, "provider": "google-public-images", "results": []}
    language = "fa" if re.search(r"[؀-ۿ]", query) else "en"
    url = "https://www.google.com/search?" + urllib.parse.urlencode(
        {
            "q": query,
            "tbm": "isch",
            "num": max(1, min(limit, 10)),
            "hl": language,
            "safe": "active",
        }
    )
    try:
        request = urllib.request.Request(
            url,
            headers={
                "User-Agent": (
                    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
                    "(KHTML, like Gecko) Chrome/126.0 Safari/537.36"
                ),
                "Accept": "text/html,application/xhtml+xml",
                "Accept-Language": "fa,en;q=0.8" if language == "fa" else "en-US,en;q=0.9",
                "Cookie": "CONSENT=YES+cb; SOCS=CAI",
            },
        )
        with urllib.request.urlopen(request, timeout=10) as response:
            page = response.read(900_000).decode("utf-8", errors="replace")
        if re.search(r"captcha|unusual traffic|consent\.google|Our systems have detected", page, re.I):
            return {
                "query": query,
                "provider": "google-public-images",
                "results": [],
                "error": "Google returned a consent or anti-automation page.",
            }
        results: list[dict] = []
        seen: set[str] = set()
        for match in re.finditer(r"/imgres\?([^\"'<>]+)", page, re.I):
            params = urllib.parse.parse_qs(match.group(1).replace("&amp;", "&"))
            image_url = (params.get("imgurl") or [""])[0]
            page_url = (params.get("imgrefurl") or [""])[0]
            if not image_url.startswith("https://") or image_url in seen:
                continue
            seen.add(image_url)
            results.append(
                {
                    "title": "Google image reference",
                    "url": image_url,
                    "page_url": page_url or image_url,
                    "source": "Google Images",
                    "kind": "image",
                    "license": "check-source-license",
                }
            )
            if len(results) >= limit:
                break
        # Newer result pages expose direct image URLs in metadata instead of
        # imgres anchors.  Only HTTPS URLs with an image extension are kept.
        if not results:
            for raw in re.findall(r'https?:[^"<> ]+?\.(?:jpg|jpeg|png|webp)', page, re.I):
                image_url = raw.replace("\\/", "/")
                if image_url in seen:
                    continue
                seen.add(image_url)
                results.append(
                    {
                        "title": "Google image reference",
                        "url": image_url,
                        "page_url": image_url,
                        "source": "Google Images",
                        "kind": "image",
                        "license": "check-source-license",
                    }
                )
                if len(results) >= limit:
                    break
        return {
            "query": query,
            "provider": "google-public-images",
            "configured": True,
            "results": results,
        }
    except Exception as exc:
        return {
            "query": query,
            "provider": "google-public-images",
            "results": [],
            "error": str(exc)[:300],
        }


def web_search(query: str, limit: int = 6) -> dict:
    query = query.strip()
    if not query:
        return {"query": query, "provider": "none", "results": []}
    limit = max(1, min(limit, 12))
    if google_credentials():
        return google_search(query, limit)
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

    # Keyless Google is attempted for general web search as well.  The caller
    # still receives a separate provider/status and no local note is presented
    # as a Google result.
    public = google_public_search(query, limit)
    if public.get("results"):
        return public

    # GitHub repository search remains the honest fallback for technical work.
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


def image_search(query: str, limit: int = 6) -> dict:
    """Find reusable still images; Google CSE when configured, Commons otherwise."""
    if google_credentials():
        google = google_search(query, limit, images=True)
        if google.get("results"):
            return google
    return wikimedia_image_search(query, limit)


def wikimedia_image_search(query: str, limit: int = 6) -> dict:
    params = urllib.parse.urlencode(
        {
            "action": "query",
            "format": "json",
            "generator": "search",
            "gsrsearch": f"filetype:bitmap {query}",
            "gsrnamespace": 6,
            "gsrlimit": max(1, min(limit, 12)),
            "prop": "imageinfo",
            "iiprop": "url|extmetadata",
            "iiurlwidth": 1600,
        }
    )
    try:
        payload = _get_json(f"https://commons.wikimedia.org/w/api.php?{params}", timeout=20)
        pages = (payload.get("query") or {}).get("pages") or {}
        results = []
        for page in sorted(pages.values(), key=lambda item: item.get("index", 999)):
            info = (page.get("imageinfo") or [{}])[0]
            metadata = info.get("extmetadata") or {}
            url = info.get("thumburl") or info.get("url")
            if not url:
                continue
            suffix = Path(urllib.parse.urlparse(url).path).suffix.lower()
            if suffix not in {".jpg", ".jpeg", ".png", ".webp"}:
                continue
            results.append(
                {
                    "title": str(page.get("title") or "").removeprefix("File:"),
                    "url": url,
                    "thumbnail": info.get("thumburl") or url,
                    "page_url": info.get("descriptionurl"),
                    "snippet": _strip_html((metadata.get("ImageDescription") or {}).get("value")),
                    "source": "Wikimedia Commons",
                    "kind": "image",
                    "license": (metadata.get("LicenseShortName") or {}).get("value") or "check-source-license",
                    "artist": _strip_html((metadata.get("Artist") or {}).get("value")),
                }
            )
        return {"query": query, "provider": "wikimedia-commons", "results": results[:limit]}
    except Exception as exc:
        return {"query": query, "provider": "wikimedia-commons", "results": [], "error": str(exc)[:300]}


def _strip_html(value: object) -> str:
    text = re.sub(r"<[^>]+>", " ", str(value or ""))
    text = html.unescape(text)
    return re.sub(r"\s+", " ", text).strip()[:300]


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
        scored.append((score, {**item, "source": "Simorgh Original", "kind": "music", "local": True}))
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
