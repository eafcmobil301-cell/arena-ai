"""Searchable stock photo/video providers with real downloadable media.

The director uses these adapters before it uses any bundled reference.  A
result is only useful when it has a source page, a license and a downloadable
file; no provider is allowed to masquerade an unrelated local image as a
search hit.
"""

from __future__ import annotations

import io
import json
import mimetypes
import os
import re
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

from PIL import Image

from .config import OUTPUT_DIR
from .search_service import USER_AGENT, _SafeAudioRedirect, is_safe_remote_url


def _json(url: str, *, headers: dict | None = None, timeout: int = 18) -> dict:
    request = urllib.request.Request(
        url,
        headers={"User-Agent": USER_AGENT, "Accept": "application/json", **(headers or {})},
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read(4_000_000).decode("utf-8", errors="replace"))


def provider_status() -> dict:
    providers = []
    if os.environ.get("PEXELS_API_KEY"):
        providers.append("pexels")
    if os.environ.get("PIXABAY_API_KEY"):
        providers.append("pixabay")
    # These adapters do not need a key.  Availability still depends on the
    # network; an empty result is reported instead of being filled with
    # unrelated defaults.
    providers.extend(["openverse", "wikimedia-commons", "internet-archive"])
    return {
        "providers": providers,
        "pexels_configured": bool(os.environ.get("PEXELS_API_KEY")),
        "pixabay_configured": bool(os.environ.get("PIXABAY_API_KEY")),
        "video_search": True,
        "stock_video_api": bool(os.environ.get("PEXELS_API_KEY") or os.environ.get("PIXABAY_API_KEY")),
        "keyless_video_api": "Internet Archive",
        "download": True,
    }


def _pexels_photos(query: str, limit: int) -> list[dict]:
    key = os.environ.get("PEXELS_API_KEY")
    if not key:
        return []
    url = "https://api.pexels.com/v1/search?" + urllib.parse.urlencode(
        {"query": query, "per_page": max(1, min(limit, 20)), "orientation": "landscape"}
    )
    payload = _json(url, headers={"Authorization": key})
    results = []
    for item in payload.get("photos") or []:
        src = item.get("src") or {}
        image_url = src.get("large2x") or src.get("large") or src.get("original")
        if not image_url:
            continue
        results.append(
            {
                "id": f"pexels-photo-{item.get('id')}",
                "title": item.get("alt") or f"Pexels photograph · {query}",
                "kind": "image",
                "media_type": "image",
                "url": image_url,
                "thumbnail": src.get("medium") or image_url,
                "page_url": item.get("url"),
                "source": "Pexels",
                "author": item.get("photographer"),
                "license": "Pexels License",
                "download_url": image_url,
                "width": item.get("width"),
                "height": item.get("height"),
            }
        )
    return results


def _pexels_videos(query: str, limit: int) -> list[dict]:
    key = os.environ.get("PEXELS_API_KEY")
    if not key:
        return []
    url = "https://api.pexels.com/videos/search?" + urllib.parse.urlencode(
        {"query": query, "per_page": max(1, min(limit, 15)), "orientation": "landscape"}
    )
    payload = _json(url, headers={"Authorization": key})
    results = []
    for item in payload.get("videos") or []:
        files = [
            entry for entry in (item.get("video_files") or [])
            if str(entry.get("file_type") or "").endswith("mp4") and entry.get("link")
        ]
        files.sort(key=lambda entry: (abs(int(entry.get("width") or 0) - 1280), int(entry.get("width") or 0)))
        chosen = next((entry for entry in files if int(entry.get("width") or 0) <= 1920), files[0] if files else None)
        if not chosen:
            continue
        results.append(
            {
                "id": f"pexels-video-{item.get('id')}",
                "title": f"{(item.get('user') or {}).get('name') or 'Pexels video'} · {query}",
                "kind": "video",
                "media_type": "video",
                "url": chosen.get("link"),
                "download_url": chosen.get("link"),
                "thumbnail": item.get("image"),
                "page_url": item.get("url"),
                "source": "Pexels",
                "author": (item.get("user") or {}).get("name"),
                "license": "Pexels License",
                "duration": item.get("duration"),
                "width": item.get("width"),
                "height": item.get("height"),
            }
        )
    return results


def _pixabay_photos(query: str, limit: int) -> list[dict]:
    key = os.environ.get("PIXABAY_API_KEY")
    if not key:
        return []
    url = "https://pixabay.com/api/?" + urllib.parse.urlencode(
        {"key": key, "q": query, "image_type": "photo", "per_page": max(3, min(limit, 20)), "safesearch": "true"}
    )
    payload = _json(url)
    results = []
    for item in payload.get("hits") or []:
        image_url = item.get("largeImageURL") or item.get("webformatURL")
        if not image_url:
            continue
        results.append(
            {
                "id": f"pixabay-photo-{item.get('id')}",
                "title": item.get("tags") or f"Pixabay photograph · {query}",
                "kind": "image",
                "media_type": "image",
                "url": image_url,
                "thumbnail": item.get("webformatURL") or image_url,
                "page_url": item.get("pageURL"),
                "source": "Pixabay",
                "author": item.get("user"),
                "license": "Pixabay Content License",
                "download_url": image_url,
                "width": item.get("imageWidth"),
                "height": item.get("imageHeight"),
            }
        )
    return results


def _pixabay_videos(query: str, limit: int) -> list[dict]:
    key = os.environ.get("PIXABAY_API_KEY")
    if not key:
        return []
    url = "https://pixabay.com/api/videos/?" + urllib.parse.urlencode(
        {"key": key, "q": query, "per_page": max(3, min(limit, 20)), "safesearch": "true"}
    )
    payload = _json(url)
    results = []
    for item in payload.get("hits") or []:
        videos = item.get("videos") or {}
        versions = [videos[name] for name in ("medium", "small", "large", "tiny") if isinstance(videos.get(name), dict)]
        chosen = next((entry for entry in versions if entry.get("url") and int(entry.get("width") or 0) <= 1920), None)
        if not chosen:
            chosen = next((entry for entry in versions if entry.get("url")), None)
        if not chosen:
            continue
        results.append(
            {
                "id": f"pixabay-video-{item.get('id')}",
                "title": item.get("tags") or f"Pixabay video · {query}",
                "kind": "video",
                "media_type": "video",
                "url": chosen.get("url"),
                "download_url": chosen.get("url"),
                "thumbnail": item.get("picture_id") and f"https://i.vimeocdn.com/video/{item.get('picture_id')}_640x360.jpg",
                "page_url": item.get("pageURL"),
                "source": "Pixabay",
                "author": item.get("user"),
                "license": "Pixabay Content License",
                "duration": item.get("duration"),
                "width": chosen.get("width") or item.get("width"),
                "height": chosen.get("height") or item.get("height"),
            }
        )
    return results


def _openverse_images(query: str, limit: int) -> list[dict]:
    url = "https://api.openverse.org/v1/images/?" + urllib.parse.urlencode(
        {"q": query, "page_size": max(1, min(limit, 20)), "license_type": "commercial"}
    )
    payload = _json(url)
    results = []
    for item in payload.get("results") or []:
        image_url = item.get("url")
        if not image_url:
            continue
        results.append(
            {
                "id": f"openverse-{item.get('id')}",
                "title": item.get("title") or "Openverse image",
                "kind": "image",
                "media_type": "image",
                "url": image_url,
                "thumbnail": item.get("thumbnail") or image_url,
                "page_url": item.get("foreign_landing_url") or item.get("detail_url"),
                "source": item.get("source") or "Openverse",
                "author": item.get("creator"),
                "license": item.get("license") or "check-source-license",
                "download_url": image_url,
                "width": item.get("width"),
                "height": item.get("height"),
            }
        )
    return results


def _wikimedia_images(query: str, limit: int) -> list[dict]:
    from .search_service import wikimedia_image_search

    payload = wikimedia_image_search(query, limit)
    return [
        {
            **item,
            "id": f"wikimedia-{index}-{abs(hash(item.get('url')))}",
            "kind": "image",
            "media_type": "image",
            "download_url": item.get("url"),
            "page_url": item.get("page_url") or item.get("url"),
        }
        for index, item in enumerate(payload.get("results") or [])
        if item.get("url")
    ]


def _archive_videos(query: str, limit: int) -> list[dict]:
    params = urllib.parse.urlencode(
        [
            ("q", f"({query}) AND mediatype:movies"),
            ("fl[]", "identifier"),
            ("fl[]", "title"),
            ("fl[]", "description"),
            ("rows", max(1, min(limit, 8))),
            ("page", 1),
            ("output", "json"),
        ]
    )
    payload = _json("https://archive.org/advancedsearch.php?" + params, timeout=22)
    results = []
    for doc in ((payload.get("response") or {}).get("docs") or []):
        identifier = str(doc.get("identifier") or "")
        if not identifier:
            continue
        results.append(
            {
                "id": f"archive-{identifier}",
                "identifier": identifier,
                "title": doc.get("title") or identifier,
                "kind": "video",
                "media_type": "video",
                "page_url": f"https://archive.org/details/{urllib.parse.quote(identifier)}",
                "source": "Internet Archive",
                "license": "check-source-license",
                "download_url": None,
                "thumbnail": f"https://archive.org/services/img/{urllib.parse.quote(identifier)}",
                "needs_resolution": True,
            }
        )
    return results


def resolve_download(item: dict) -> dict:
    """Resolve an Internet Archive item to a bounded MP4/WebM file."""
    candidate = str(item.get("download_url") or item.get("url") or item.get("page_url") or "")
    if not item.get("needs_resolution"):
        match = re.match(r"https://archive\.org/details/([^/?#]+)", candidate)
        if not match:
            return item
        item = {**item, "identifier": urllib.parse.unquote(match.group(1)), "needs_resolution": True}
    identifier = str(item.get("identifier") or "")
    if not identifier:
        return item
    try:
        payload = _json(f"https://archive.org/metadata/{urllib.parse.quote(identifier)}", timeout=22)
    except Exception:
        return item
    candidates = []
    for entry in payload.get("files") or []:
        name = str(entry.get("name") or "")
        if not name.lower().endswith((".mp4", ".webm", ".m4v")):
            continue
        size = int(float(entry.get("size") or 0))
        if size <= 0 or size > 90 * 1024 * 1024:
            continue
        candidates.append((0 if name.lower().endswith(".mp4") else 1, size, name))
    if not candidates:
        return item
    candidates.sort(key=lambda value: (value[0], value[1]))
    name = candidates[0][2]
    url = f"https://archive.org/download/{urllib.parse.quote(identifier)}/{urllib.parse.quote(name)}"
    return {**item, "url": url, "download_url": url, "needs_resolution": False, "filename": name}


def _relevant(item: dict, query: str) -> bool:
    """Reject a result that shares no meaningful term with the requested subject."""
    haystack = " ".join(
        str(item.get(key) or "") for key in ("title", "snippet", "author", "source")
    ).casefold()
    if not haystack.strip():
        return False
    words = [
        word for word in re.split(r"[^\w\u0600-\u06ff]+", query.casefold())
        if len(word) >= 3 and word not in {"video", "photo", "image", "فیلم", "عکس", "تصویر", "ویدیو", "the", "and", "for"}
    ]
    if not words:
        return True
    return any(word in haystack for word in words)


def search_stock_media(query: str, media_type: str = "image", limit: int = 8) -> dict:
    """Search real downloadable media, never a topic-mismatched local default."""
    query = " ".join(str(query or "").split())[:180]
    media_type = "video" if media_type in {"video", "videos"} else "image"
    if not query:
        return {"provider": "none", "results": [], "query": query, "media_type": media_type}
    errors: list[str] = []
    results: list[dict] = []
    keyed = False
    try:
        if media_type == "image":
            if os.environ.get("PEXELS_API_KEY"):
                keyed = True
                results.extend(_pexels_photos(query, limit))
            if os.environ.get("PIXABAY_API_KEY"):
                keyed = True
                results.extend(_pixabay_photos(query, limit))
            if not results and not keyed:
                for provider in (_openverse_images, _wikimedia_images):
                    try:
                        results.extend(provider(query, limit))
                    except Exception as exc:
                        errors.append(f"{provider.__name__}: {type(exc).__name__}")
                    if results:
                        break
        else:
            if os.environ.get("PEXELS_API_KEY"):
                keyed = True
                results.extend(_pexels_videos(query, limit))
            if os.environ.get("PIXABAY_API_KEY"):
                keyed = True
                results.extend(_pixabay_videos(query, limit))
            if not results and not keyed:
                try:
                    results.extend(_archive_videos(query, limit))
                except Exception as exc:
                    errors.append(f"internet-archive: {type(exc).__name__}")
    except Exception as exc:
        # Provider errors intentionally omit request URLs: Pixabay puts its
        # key in the query string and must never leak into UI/job logs.
        errors.append(type(exc).__name__)
    # The provider performed the query against its own index.  Trust that
    # relevance decision instead of replacing a legitimate hit with a local
    # "default" asset.  This also avoids dropping Pexels videos whose useful
    # metadata lives in the search index rather than the display title.
    return {
        "provider": ", ".join(dict.fromkeys(str(item.get("source") or "stock") for item in results)) or "none",
        "query": query,
        "media_type": media_type,
        "results": results[:limit],
        "unfiltered_count": len(results),
        "errors": errors,
        "status": provider_status(),
    }


def download_remote_media(
    url: str,
    *,
    destination_dir: Path | None = None,
    media_type: str = "image",
    max_bytes: int | None = None,
) -> Path:
    """Download a public HTTPS media URL into the Simorgh output registry."""
    if not is_safe_remote_url(url):
        raise ValueError("نشانی رسانه امن نیست")
    destination_dir = destination_dir or OUTPUT_DIR
    destination_dir.mkdir(parents=True, exist_ok=True)
    limit = max_bytes or (100 * 1024 * 1024 if media_type == "video" else 15 * 1024 * 1024)
    request = urllib.request.Request(
        url,
        headers={"User-Agent": USER_AGENT, "Accept": "video/*,image/*,*/*;q=0.5"},
    )
    opener = urllib.request.build_opener(_SafeAudioRedirect)
    data = bytearray()
    with opener.open(request, timeout=35) as response:
        content_type = str(response.headers.get("Content-Type") or "").lower()
        if media_type == "video" and content_type and not any(
            token in content_type for token in ("video/", "octet-stream", "binary", "mp4", "mpeg", "quicktime")
        ):
            raise ValueError("منبع به‌جای ویدیو، یک صفحه یا فایل غیررسانه‌ای برگرداند")
        length = int(response.headers.get("Content-Length") or 0)
        if length and length > limit:
            raise ValueError("حجم فایل از سقف مجاز بیشتر است")
        while True:
            chunk = response.read(256 * 1024)
            if not chunk:
                break
            data.extend(chunk)
            if len(data) > limit:
                raise ValueError("حجم فایل از سقف مجاز بیشتر است")
    if not data:
        raise ValueError("فایل دانلودشده خالی است")
    if media_type == "image":
        source = Image.open(io.BytesIO(data))
        source.load()
        if source.width < 320 or source.height < 240:
            raise ValueError("کیفیت تصویر برای ویدیو کافی نیست")
        if source.mode not in {"RGB", "RGBA"}:
            source = source.convert("RGBA" if "transparency" in source.info else "RGB")
        if source.mode == "RGBA":
            background = Image.new("RGBA", source.size, (245, 245, 242, 255))
            background.alpha_composite(source)
            source = background.convert("RGB")
        source.thumbnail((1920, 1920), Image.Resampling.LANCZOS)
        path = destination_dir / f"simorgh-stock-{uuid.uuid4().hex[:12]}.jpg"
        source.save(path, "JPEG", quality=91, optimize=True)
        return path
    extension = ".mp4"
    if "webm" in content_type:
        extension = ".webm"
    elif "quicktime" in content_type:
        extension = ".mov"
    else:
        suffix = Path(urllib.parse.urlparse(url).path).suffix.lower()
        if suffix in {".mp4", ".webm", ".mov", ".m4v"}:
            extension = suffix
    path = destination_dir / f"simorgh-stock-{uuid.uuid4().hex[:12]}{extension}"
    path.write_bytes(data)
    return path

def collect_render_assets(query: str, *, max_images: int = 4, max_videos: int = 1) -> dict:
    """Search configured stock APIs and download usable render assets.

    Keyless image/video APIs are used when no commercial stock key is set.
    Callers can request only videos (max_images=0) to avoid duplicate image
    downloads when research has already gathered still references.
    """
    image_search = (
        search_stock_media(query, "image", max(4, max_images))
        if max_images > 0
        else {"results": [], "errors": []}
    )
    video_search = (
        search_stock_media(query, "video", max(2, max_videos))
        if max_videos > 0
        else {"results": [], "errors": []}
    )
    images: list[dict] = []
    for item in image_search.get("results") or []:
        if max_images <= 0 or len(images) >= max_images:
            break
        try:
            path = download_remote_media(
                str(item.get("download_url") or item.get("url") or ""),
                media_type="image",
            )
            images.append({**item, "path": str(path), "filename": path.name, "used_in_video": True})
        except Exception:
            continue
    videos: list[dict] = []
    for item in video_search.get("results") or []:
        if max_videos <= 0 or len(videos) >= max_videos:
            break
        try:
            resolved = resolve_download(item)
            path = download_remote_media(
                str(resolved.get("download_url") or resolved.get("url") or ""),
                media_type="video",
            )
            videos.append({**resolved, "path": str(path), "filename": path.name, "used_in_video": True})
        except Exception:
            continue
    return {
        "images": images,
        "videos": videos,
        "image_results": image_search.get("results") or [],
        "video_results": video_search.get("results") or [],
        "errors": [*(image_search.get("errors") or []), *(video_search.get("errors") or [])],
        "query": query,
        "provider": ", ".join(
            dict.fromkeys(
                str(item.get("source") or "stock")
                for item in [*(image_search.get("results") or []), *(video_search.get("results") or [])]
            )
        ),
    }
