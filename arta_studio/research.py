"""Research and reusable visual assets for autonomous video direction.

The agent gathers factual context and openly licensed/reference imagery before
rendereing.  Google Programmable Search is used when configured; the no-key
path uses Wikipedia and Wikimedia Commons so video generation is never blocked
by a missing credential.
"""

from __future__ import annotations

import concurrent.futures
import io
import json
import os
import re
import urllib.parse
import urllib.request
import uuid
from pathlib import Path
from typing import Callable

from PIL import Image, ImageOps

from .config import OUTPUT_DIR, PACKAGE_DIR
from .creative_brief import subject_brief, topic_category
from .media import _emit_activity
from .text_utils import clean_text
from .search_service import (
    USER_AGENT,
    _SafeAudioRedirect,
    _strip_html,
    google_credentials,
    google_public_image_search,
    google_public_search,
    google_search,
    image_search,
    public_web_fallback,
    is_safe_remote_url,
    search_provider_status,
    web_search,
    wikimedia_image_search,
)

StatusCallback = Callable[[str], None] | None


def _topic(prompt: str, subject: str | None = None) -> str:
    if subject and clean_text(subject):
        cleaned_subject = re.sub(r"^(?:درباره(?:ٔ)?|در\s*مورد|معرفی)\s+", "", clean_text(subject)).strip()
        return cleaned_subject[:120]
    text = clean_text(prompt)
    # Preserve the requested subject while removing the instruction shell.
    marker = re.search(r"(?:درباره(?:ٔ)?|در\s*مورد|about|for)\s+(.+)", text, re.I)
    if marker:
        text = marker.group(1)
    text = re.split(r"[؛;]|\s+(?:اول|بعد|سپس)\s+", text, maxsplit=1)[0]
    filler = {
        "یه", "یک", "ویدیو", "ویدئو", "ویدیویی", "ویدئویی", "کلیپ", "موشن", "موشن‌گرافیک",
        "گرافیک", "بساز", "بسازی", "درست", "کن", "بکن", "کنه", "بذار", "تولید", "می‌خواهم",
        "می‌خوام", "لطفاً", "لطفا", "خفن", "حرفه‌ای", "حرفه", "لوکس", "مینیمال", "معرفی",
        "با", "از", "در", "درباره", "دربارهٔ", "مورد", "رو", "را", "روش", "توش", "تصویرش",
        "تصاویرش", "موضوع", "جست‌وجو", "جستجو", "سرچ", "اول", "create", "make", "generate",
        "video", "motion", "about", "for", "the", "a", "an", "professional",
    }
    words = []
    for raw in re.split(r"\s+", text):
        word = raw.strip(" .،,:؛;!؟?\"'«»()[]{}")
        if not word or word.casefold() in filler:
            continue
        if word.endswith("ی") and word[:-1] in {"ویدیو", "ویدئو", "کلیپ", "موشن"}:
            continue
        words.append(word)
    return " ".join(words)[:120] or "ایدهٔ تو"


def _wiki_request(language: str, params: dict) -> dict:
    query = urllib.parse.urlencode({"format": "json", "utf8": 1, **params})
    request = urllib.request.Request(
        f"https://{language}.wikipedia.org/w/api.php?{query}",
        headers={"User-Agent": USER_AGENT},
    )
    with urllib.request.urlopen(request, timeout=15) as response:
        import json

        return json.loads(response.read().decode("utf-8", errors="replace"))


def wikipedia_research(query: str, limit: int = 4) -> dict:
    languages = ["fa", "en"] if re.search(r"[؀-ۿ]", query) else ["en"]
    for language in languages:
        try:
            payload = _wiki_request(
                language,
                {"action": "query", "list": "search", "srsearch": query, "srlimit": 3},
            )
            hits = (payload.get("query") or {}).get("search") or []
            if not hits:
                continue
            titles = "|".join(str(hit.get("title")) for hit in hits[:2] if hit.get("title"))
            if not titles:
                continue
            details = _wiki_request(
                language,
                {
                    "action": "query",
                    "prop": "extracts",
                    "explaintext": 1,
                    "exintro": 1,
                    "redirects": 1,
                    "titles": titles,
                },
            )
            pages = (details.get("query") or {}).get("pages") or {}
            facts: list[str] = []
            sources: list[dict] = []
            for page in pages.values():
                title = str(page.get("title") or "")
                extract = str(page.get("extract") or "").strip()
                if not extract:
                    continue
                sources.append(
                    {
                        "title": title,
                        "url": f"https://{language}.wikipedia.org/wiki/{urllib.parse.quote(title.replace(' ', '_'))}",
                        "kind": "web",
                        "source": "Wikipedia",
                    }
                )
                for sentence in re.split(r"(?<=[.!?؟])\s+|\n+", extract):
                    sentence = re.sub(r"\s+", " ", sentence).strip()
                    if 24 <= len(sentence) <= 240:
                        facts.append(sentence)
                    if len(facts) >= limit * 2:
                        break
            if facts:
                return {"provider": "wikipedia", "results": sources, "facts": facts[: limit * 2]}
        except Exception:
            continue
    return {"provider": "wikipedia", "results": [], "facts": []}


def _safe_download_image(url: str, destination: Path, max_bytes: int = 7 * 1024 * 1024) -> Path:
    if not is_safe_remote_url(url):
        raise ValueError("نشانی تصویر امن نیست")
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "image/*"})
    opener = urllib.request.build_opener(_SafeAudioRedirect)
    total = 0
    data = bytearray()
    with opener.open(request, timeout=20) as response:
        content_type = response.headers.get("Content-Type", "").lower()
        if content_type and "image" not in content_type and "octet-stream" not in content_type:
            raise ValueError("نوع پاسخ تصویر نیست")
        while True:
            chunk = response.read(256 * 1024)
            if not chunk:
                break
            total += len(chunk)
            if total > max_bytes:
                raise ValueError("حجم تصویر از سقف مجاز بیشتر است")
            data.extend(chunk)
    if not data:
        raise ValueError("تصویر خالی است")
    source = Image.open(io.BytesIO(data))
    source.load()
    if source.width < 320 or source.height < 240:
        raise ValueError("کیفیت تصویر برای ویدیو کافی نیست")
    has_alpha = source.mode in {"RGBA", "LA"} or "transparency" in source.info
    image = source.convert("RGBA" if has_alpha else "RGB")
    image.thumbnail((1800, 1800), Image.Resampling.LANCZOS)
    if image.mode == "RGBA":
        background = Image.new("RGBA", image.size, (245, 245, 242, 255))
        background.alpha_composite(image)
        image = background.convert("RGB")
    destination.parent.mkdir(parents=True, exist_ok=True)
    image.save(destination, format="JPEG", quality=90, optimize=True)
    return destination


def _download_assets(results: list[dict], limit: int) -> list[dict]:
    chosen = []
    seen = set()
    for item in results:
        url = item.get("url")
        if not url or url in seen:
            continue
        seen.add(url)
        chosen.append(item)
        if len(chosen) >= limit:
            break

    def download(item: dict) -> dict | None:
        filename = f"simorgh-research-{uuid.uuid4().hex[:12]}.jpg"
        destination = OUTPUT_DIR / filename
        try:
            _safe_download_image(str(item.get("url")), destination)
            return {
                **item,
                "path": str(destination),
                "filename": filename,
                "source_url": item.get("url"),
            }
        except Exception:
            destination.unlink(missing_ok=True)
            return None

    if not chosen:
        return []
    with concurrent.futures.ThreadPoolExecutor(max_workers=min(4, len(chosen))) as pool:
        downloaded = list(pool.map(download, chosen))
    return [item for item in downloaded if item]


def _short_facts(values: list[str], limit: int = 5) -> list[str]:
    facts: list[str] = []
    seen = set()
    for value in values:
        text = _strip_html(value)
        text = re.sub(r"\s+", " ", text).strip(" .،:؛!؟")
        if not (20 <= len(text) <= 190):
            continue
        key = text[:60]
        if key in seen:
            continue
        seen.add(key)
        facts.append(text)
        if len(facts) >= limit:
            break
    return facts


CATEGORY_VISUAL_QUERIES = {
    "deep_sea": "deep sea bioluminescent creatures dark ocean",
    "app": "mobile app interface navigation smartphone explore tab",
    "coffee": "coffee cafe espresso brewing",
    "bird": "pet bird parrot aviary care",
    "camera": "photography camera darkroom history",
    "desert": "desert sand dunes travel",
    "space": "space galaxy planet observatory",
    "music": "music instruments concert sound",
    "book": "books library reading literature",
    "tech": "technology robotics artificial intelligence",
    "nature": "nature plants garden flowers",
    "food": "food cooking restaurant kitchen",
    "bread": "sourdough bread baking starter loaf",
    "architecture": "architecture building interior design",
    "sport": "sport football training athlete",
    "surf": "Hawaii surfing history waves Duke Kahanamoku",
    "fashion": "fashion clothing textile design",
    "ocean": "ocean underwater coral marine life",
    "ocean_mapping": "multibeam sonar seafloor bathymetry mapping research vessel",
    "animals": "animal wildlife behaviour care",
    "history": "history ancient civilization museum artifact",
    "science": "science laboratory research experiment",
    "health": "health medicine wellness care",
    "business": "business startup marketing strategy",
    "travel": "travel destination journey landscape",
    "art": "art painting sculpture illustration gallery",
    "automotive": "car automotive design electric vehicle",
    "perfume": "agarwood oud amber perfume fragrance",
}



def local_reference_assets(topic: str, category: str, limit: int = 4) -> list[dict]:
    """Return curated, clearly labelled assets when live search is unavailable.

    These files are research references shipped with Simorgh.  They are never
    counted as Google results; live Google attempts and their failures remain
    visible in the research payload.
    """
    manifest_path = PACKAGE_DIR / "assets" / "research" / "manifest.json"
    try:
        payload = json.loads(manifest_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []
    query = str(topic).casefold()
    asset_category = {"surf": "sport", "bread": "food", "ocean_mapping": "ocean"}.get(category, category)
    broad_categories = {
        "bird", "coffee", "camera", "desert", "ocean", "space", "nature",
        "music", "book", "tech", "architecture", "fashion", "science",
        "health", "business", "history", "art", "automotive",
    }
    scored: list[tuple[int, int, dict]] = []
    for item in payload.get("items") or []:
        if not isinstance(item, dict):
            continue
        item_category = str(item.get("category") or "")
        tags = [str(tag).casefold() for tag in (item.get("tags") or [])]
        tag_hits = sum(1 for tag in tags if tag and tag in query)
        score = 0
        if item_category == asset_category:
            score += 5
            if item_category in broad_categories:
                score += 2
        score += tag_hits * 4
        # Broad food/sport/travel libraries must be topically matched rather
        # than showing bread for every restaurant or surfing for every sport.
        if item_category == asset_category and item_category not in broad_categories and not tag_hits:
            continue
        if category == "ocean_mapping" and not tag_hits:
            continue
        # Generic ocean/coral stock is not a truthful illustration for a
        # deep-sea request.  Use the dedicated deep-sea illustration unless a
        # future library contains assets explicitly tagged for this category.
        if category == "deep_sea" and item_category != "deep_sea":
            continue
        if score < 5:
            continue
        path = manifest_path.parent / str(item.get("file") or "")
        if not path.is_file():
            continue
        scored.append(
            (
                score,
                tag_hits,
                {
                    "title": item.get("title") or "Simorgh research reference",
                    "url": item.get("source_url"),
                    "page_url": item.get("source_url"),
                    "source_url": item.get("source_url"),
                    "source": item.get("source") or "Simorgh research library",
                    "license": item.get("license") or "check-source-license",
                    "kind": "image",
                    "path": str(path),
                    "filename": path.name,
                    "local_library": True,
                    "used_in_video": True,
                },
            )
        )
    # When the query has specific vocabulary, do not pad the result with
    # merely broad-category images (coral beside multibeam, for example).
    max_hits = max((entry[1] for entry in scored), default=0)
    if max_hits >= 2:
        scored = [entry for entry in scored if entry[1] >= max_hits]
    scored.sort(key=lambda entry: (-entry[0], str(entry[2].get("title") or "")))
    return [entry[2] for entry in scored[: max(1, limit)]]

def _visual_query(topic: str, category: str) -> str:
    mapped = CATEGORY_VISUAL_QUERIES.get(category)
    if mapped:
        return mapped
    # Preserve the user's own words for unknown subjects.  Replacing an
    # unfamiliar topic with a generic phrase is how unrelated videos end up
    # sharing the same imagery.
    return topic


def research_video(
    prompt: str,
    *,
    subject: str | None = None,
    headline: str | None = None,
    status: StatusCallback = None,
    max_images: int = 4,
) -> dict:
    """Research first, then direct; never disguise local notes as web results.

    Every call attempts Google (official CSE when configured, otherwise the
    keyless public endpoint), gathers text, image and video references, and
    records exactly which sources were available.  Wikipedia/Wikimedia are
    complementary sources, not a substitute presented as Google.
    """
    capability = any(word in prompt for word in ("خودت", "قابلیت", "آرتا", "سیمرغ")) and "معرفی" in prompt
    brain = None
    if not capability:
        try:
            from .brain import creative_direction

            brain = creative_direction(prompt)
        except Exception:
            brain = None
    brain_usable = bool(brain and not brain.get("error") and (brain.get("subject") or brain.get("scenes")))
    if capability:
        topic = "سیمرغ و قابلیت‌های Agent خلاق"
        research_query = "autonomous creative video agent tools"
        visual_query = "artificial intelligence video editing motion graphics"
    else:
        topic = _topic(prompt, subject)
        if brain_usable and not subject and brain.get("subject"):
            topic = clean_text(str(brain.get("subject")))[:120] or topic
        research_query = topic
        visual_query = _visual_query(topic, topic_category(f"{topic} {prompt}"))
        if brain_usable and brain.get("visual_queries"):
            visual_query = str(brain["visual_queries"][0])[:180]
    category = topic_category(f"{topic} {prompt}")
    web_activity_id = uuid.uuid4().hex[:16]
    image_activity_id = uuid.uuid4().hex[:16]
    _emit_activity(
        activity_id=web_activity_id,
        type="search",
        title="جست‌وجوی منابع موضوع",
        message=f"جست‌وجوی «{research_query}»",
        query=research_query,
        status="running",
    )
    _emit_activity(
        activity_id=image_activity_id,
        type="search",
        title="جست‌وجوی تصاویر مرجع",
        message=f"جست‌وجوی تصاویر «{visual_query}»",
        query=visual_query,
        status="running",
    )
    if status:
        status(f"جست‌وجوی Google برای «{research_query}» و گردآوری داده‌های موضوع…")

    google_configured = bool(google_credentials())
    with concurrent.futures.ThreadPoolExecutor(max_workers=7) as pool:
        if google_configured:
            web_future = pool.submit(google_search, research_query, 6)
            image_future = pool.submit(google_search, visual_query, max(4, max_images), images=True)
            video_future = pool.submit(google_search, f"{research_query} video site:youtube.com", 4)
            public_web_future = None
            public_video_future = None
        else:
            # Attempt a real keyless Google request on every video.  If the
            # network/Google blocks it, the failure remains visible.
            web_future = None
            image_future = None
            video_future = None
            public_web_future = pool.submit(google_public_search, research_query, 6)
            public_video_future = pool.submit(
                google_public_search, f"{research_query} video site:youtube.com", 4
            )
        public_image_future = pool.submit(
            google_public_image_search, visual_query, max(4, max_images)
        )
        wiki_future = pool.submit(wikipedia_research, research_query, 5)
        fallback_image_future = pool.submit(image_search, visual_query, max(4, max_images))

        def resolve(future, fallback):
            if future is None:
                return fallback
            try:
                return future.result(timeout=30)
            except Exception as exc:
                return {**fallback, "error": str(exc)[:250]}

        web = resolve(
            web_future,
            {
                "provider": "none",
                "configured": False,
                "results": [],
                "note": "GOOGLE_API_KEY و GOOGLE_CSE_ID تنظیم نشده‌اند.",
            },
        )
        public_web = resolve(public_web_future, {"provider": "google-public", "results": []})
        google_videos = resolve(
            video_future,
            {"provider": "google", "configured": google_configured, "results": []},
        )
        public_videos = resolve(public_video_future, {"provider": "google-public", "results": []})
        public_images = resolve(
            public_image_future, {"provider": "google-public-images", "results": []}
        )
        wiki = resolve(wiki_future, {"provider": "wikipedia", "results": [], "facts": []})
        fallback_images = resolve(fallback_image_future, {"provider": "images", "results": []})
        if google_configured:
            images = resolve(image_future, {"provider": "google-images", "results": []})
            if not images.get("results"):
                images = fallback_images
        else:
            # Public Google image URLs have no licence filter.  Keep them as
            # references and use open/reusable assets for the actual render.
            images = fallback_images

    web_result_count = len(web.get("results") or [])
    _emit_activity(
        activity_id=web_activity_id,
        status="completed",
        output=(
            f"{web_result_count} نتیجه از {web.get('provider') or 'منابع وب'}"
            + (f"؛ {web.get('error')}" if web.get("error") else "")
        ),
    )
    image_result_count = len(images.get("results") or [])
    _emit_activity(
        activity_id=image_activity_id,
        status="completed",
        output=f"{image_result_count} تصویر مرجع از {images.get('provider') or 'منابع تصویری'}",
    )
    for index, item in enumerate((wiki.get("results") or [])[:4]):
        url = str(item.get("url") or "")
        if url.startswith("https://"):
            _emit_activity(
                type="view",
                title="بررسی منبع دانشنامه‌ای",
                message=str(item.get("title") or "ویکی‌پدیا")[:180],
                url=url,
                status="completed",
            )

    # Keyless Google results are real web results, but do not have a license
    # filter for images.  Only their text/video references are used.
    if not google_configured and public_web.get("results"):
        web = public_web
    if not google_videos.get("results") and public_videos.get("results"):
        google_videos = public_videos
    # A configured SearXNG/Brave adapter is a genuine web-search fallback,
    # not a local note.  Keep its provider name in the evidence payload.
    if not web.get("results") and search_provider_status().get("configured"):
        try:
            alternate = web_search(research_query, 6)
            if alternate.get("results"):
                web = alternate
        except Exception:
            pass
    if not web.get("results"):
        try:
            alternate = public_web_fallback(research_query, 6)
            if alternate.get("results"):
                web = alternate
        except Exception:
            pass
    if status:
        status("در حال بررسی منابع و انتخاب تصاویر مناسب برای صحنه‌ها…")
    downloaded = _download_assets(list(images.get("results") or []), max_images)
    if not downloaded and wiki.get("results"):
        # A Wiki page title often yields better Commons imagery than an
        # instruction-like sentence, especially for non-English topics.
        wiki_titles = [
            str(item.get("title") or "").strip()
            for item in (wiki.get("results") or [])[:2]
            if item.get("title")
        ]
        if wiki_titles:
            if status:
                status("در حال تکمیل تصاویر مرجع از عنوان‌های پیداشده…")
            extra_images = image_search(" ".join(wiki_titles), max_images)
            downloaded = _download_assets(list(extra_images.get("results") or []), max_images)
            if downloaded:
                images = extra_images

    stock = {"images": [], "videos": [], "image_results": [], "video_results": []}
    keyed_stock = bool(os.environ.get("PEXELS_API_KEY") or os.environ.get("PIXABAY_API_KEY"))
    try:
        from .stock_media import collect_render_assets

        if status:
            status("در حال جست‌وجوی API رسانه برای تصاویر و ویدیوهای مرتبط…")
        stock = collect_render_assets(
            visual_query,
            max_images=max_images if keyed_stock else 0,
            max_videos=1,
        )
        if stock.get("images"):
            downloaded = list(stock["images"])
            images = {
                "provider": stock.get("provider") or "stock-media",
                "results": stock.get("image_results") or [],
            }
        if status and (stock.get("images") or stock.get("videos")):
            status(
                f"رسانهٔ واقعی پیدا شد: {len(stock.get('images') or [])} تصویر و "
                f"{len(stock.get('videos') or [])} ویدیو"
            )
    except Exception as exc:
        stock = {"images": [], "videos": [], "image_results": [], "video_results": [], "error": str(exc)[:200]}

    for item in downloaded:
        source_url = str(item.get("source_url") or item.get("page_url") or "")
        if source_url.startswith("https://"):
            _emit_activity(
                type="view",
                title="دریافت و بررسی تصویر مرجع",
                message=str(item.get("title") or "تصویر مرجع")[:180],
                url=source_url,
                path=str(item.get("path") or ""),
                status="completed",
            )

    local_library_used = False
    if not downloaded:
        library_assets = local_reference_assets(topic, category, max_images)
        if library_assets:
            downloaded = library_assets
            local_library_used = True
            if status:
                status(
                    f"جست‌وجوی مستقیم در دسترس نبود؛ {len(downloaded)} تصویر مرجع موضوعی "
                    "از کتابخانهٔ شفاف سیمرغ برای صحنه‌ها انتخاب شد."
                )

    web_facts = [
        str(item.get("snippet") or "")
        for item in (web.get("results") or [])
        if item.get("snippet")
    ]
    online_facts = _short_facts([*(wiki.get("facts") or []), *web_facts], 5)
    brief = subject_brief(topic, prompt, online_facts)
    if capability:
        brief = {
            **brief,
            "category": "tech",
            "eyebrow": "SIMORGH / AUTONOMOUS CREATIVE AGENT",
            "lead": "از یک دستور تا خروجی واقعی",
            "facts": [
                "سیمرغ دستور فارسی و انگلیسی را به برنامه‌ای از ابزارهای قابل مشاهده تبدیل می‌کند.",
                "پژوهش، طراحی صحنه، تایپوگرافی، موسیقی و رندر در یک اجرای خودکار انجام می‌شوند.",
                "خروجی نهایی داخل همان پیام ساخته می‌شود و ابزارها و منابع آن قابل بررسی‌اند.",
            ],
            "sources": [],
        }
    if brain_usable and brain.get("scenes"):
        brain_frames = [
            (str(item.get("title") or "")[:90], str(item.get("text") or "")[:220])
            for item in brain["scenes"]
            if item.get("title") and item.get("text")
        ]
        if brain_frames:
            brief = {
                **brief,
                "lead": str(brain.get("art_direction") or brief.get("lead") or topic)[:180],
                "frames": brain_frames,
                "brain_scenes": brain["scenes"],
            }
    category = brief["category"]
    local_notes_used = not online_facts and bool(brief.get("facts"))
    facts = online_facts or list(brief.get("facts") or [])

    online_sources = [*(web.get("results") or []), *(wiki.get("results") or [])]
    video_candidates = list(google_videos.get("results") or [])
    if not video_candidates:
        video_candidates = [
            item
            for item in (web.get("results") or [])
            if any(host in str(item.get("url") or "").lower() for host in ("youtube.com", "youtu.be", "vimeo.com", "aparat.com"))
        ]
    stock_reference_videos = [
        {
            "title": item.get("title") or "ویدیوی استوک",
            "url": item.get("page_url") or item.get("download_url") or item.get("url"),
            "download_url": item.get("download_url") or item.get("url"),
            "thumbnail": item.get("thumbnail"),
            "kind": "video",
            "source": item.get("source") or "stock media",
            "license": item.get("license"),
            "duration": item.get("duration"),
            "local_path": item.get("path"),
            "used_in_video": bool(item.get("path")),
        }
        for item in (stock.get("videos") or [])
        if item.get("page_url") or item.get("download_url") or item.get("url")
    ]
    reference_videos = [
        *stock_reference_videos,
        *[
            {
                "title": item.get("title"),
                "url": item.get("url"),
                "kind": "video",
                "source": item.get("source") or "Google video reference",
                "snippet": item.get("snippet"),
            }
            for item in video_candidates[:4]
            if item.get("url")
        ],
    ]
    image_sources = [
        {
            "title": item.get("title"),
            "url": item.get("page_url") or item.get("source_url"),
            "kind": "image",
            "source": item.get("source"),
            "license": item.get("license"),
            "artist": item.get("artist"),
            "used_in_video": True,
        }
        for item in downloaded
    ]
    google_image_results = (
        list((images.get("results") or []) if google_configured else (public_images.get("results") or []))
    )
    image_reference_sources = [
        {
            "title": item.get("title") or "Google image reference",
            "url": item.get("page_url") or item.get("url"),
            "thumbnail": item.get("thumbnail"),
            "image_url": item.get("url"),
            "kind": "image",
            "source": item.get("source") or "Google Images",
            "license": item.get("license") or "check-source-license",
            "used_in_video": False,
        }
        for item in google_image_results[:6]
        if item.get("page_url") or item.get("url")
    ]
    local_sources = list(brief.get("sources") or []) if local_notes_used else []

    provider_parts: list[str] = []
    google_found = bool(
        (web.get("results") if web.get("provider") in {"google", "google-public"} else [])
        or (google_videos.get("results") if google_videos.get("provider") in {"google", "google-public"} else [])
        or google_image_results
    )
    if google_configured and google_found:
        provider_parts.append("Google")
    elif not google_configured and google_found:
        provider_parts.append("Google (keyless)")
    elif web.get("results"):
        provider_parts.append(str(web.get("provider") or "web"))
    if wiki.get("facts"):
        provider_parts.append("Wikipedia")
    if downloaded:
        provider_parts.append(
            "Simorgh research library"
            if local_library_used
            else str(images.get("provider") or "image references")
        )
    if stock.get("videos"):
        provider_parts.append(str(stock.get("provider") or "stock video"))
    if brain_usable:
        provider_parts.append(f"{brain.get('provider')} · {brain.get('model')}")
    if local_notes_used:
        provider_parts.append("Simorgh capability notes" if capability else "Simorgh editorial notes")
    provider = " + ".join(dict.fromkeys(provider_parts))
    if not provider:
        if capability:
            provider = "Simorgh capability notes"
        elif local_notes_used:
            provider = "Simorgh editorial notes"
        else:
            provider = "no external results"

    note = None
    if not google_configured:
        if google_found:
            note = (
                "جست‌وجوی مستقیم Google انجام شد؛ برای نتایج رسمی، تصاویر دارای فیلتر مجوز "
                "و سقف پایدار می‌توان GOOGLE_API_KEY و GOOGLE_CSE_ID را تنظیم کرد."
            )
        else:
            note = (
                "تلاش جست‌وجوی Google برای متن، تصویر و ویدیو انجام شد، اما در این محیط "
                "نتیجهٔ مستقیم در دسترس نبود. برای فعال‌سازی مطمئن Google، "
                "GOOGLE_API_KEY و GOOGLE_CSE_ID لازم است؛ منبع جایگزین هر بخش جداگانه مشخص شده است."
            )
    elif not google_found:
        note = "جست‌وجوی Google نتیجهٔ قابل استفاده نداشت؛ وضعیت منابع جایگزین در همین کارت مشخص است."
    if local_library_used:
        suffix = (
            "تصاویر این اجرا از کتابخانهٔ مرجع موضوعی سیمرغ (منابع Wikimedia Commons)"
            " استفاده شده‌اند؛ این تصاویر نتیجهٔ جست‌وجوی زندهٔ Google نیستند."
        )
        note = f"{note} {suffix}" if note else suffix
    if brain and brain.get("error"):
        suffix = "مغز API در این اجرا پاسخ نداد؛ برنامه‌ریز محلی استفاده شد و هیچ پاسخ ساختگی به‌جای API ثبت نشد."
        note = f"{note} {suffix}" if note else suffix
    if not downloaded:
        if image_reference_sources:
            suffix = (
                "ارجاع‌های تصویری Google جمع‌آوری شد؛ تصویر قابل استفاده با مجوز مناسب "
                "دانلود نشد و در ویدیو از تصویرسازی موضوعی استفاده شد."
            )
        else:
            suffix = "تصویر مرجع قابل دانلود پیدا نشد؛ تصویرسازی برداری مخصوص موضوع ساخته شد."
        note = f"{note} {suffix}" if note else suffix

    return {
        "query": topic,
        "search_query": research_query,
        "visual_query": visual_query,
        "category": category,
        "provider": provider,
        "facts": facts,
        "sources": [
            *online_sources[:6],
            *reference_videos,
            *image_sources,
            *image_reference_sources,
            *local_sources,
        ],
        "images": downloaded,
        "image_references": image_reference_sources,
        "reference_videos": reference_videos,
        "video_assets": list(stock.get("videos") or []),
        "stock_image_results": list(stock.get("image_results") or []),
        "stock_video_results": list(stock.get("video_results") or []),
        "media_provider": stock.get("provider"),
        "brain": (
            {
                "provider": brain.get("provider"),
                "model": brain.get("model"),
                "used": brain_usable,
                "error": brain.get("error"),
            }
            if brain
            else {"provider": "local-deterministic", "used": False}
        ),
        "image_provider": "Simorgh research library" if local_library_used else images.get("provider"),
        "local_library_used": local_library_used,
        "web_result_count": len(web.get("results") or []),
        "google_configured": google_configured,
        "google_attempted": True,
        "google_direct_error": (
            public_web.get("error") or public_videos.get("error") or public_images.get("error")
        ),
        "google_direct_results": len(public_web.get("results") or []),
        "google_direct_image_results": len(public_images.get("results") or []),
        "google_direct_video_results": len(public_videos.get("results") or []),
        "search_queries": [
            {"kind": "web", "query": research_query, "provider": "Google"},
            {"kind": "images", "query": visual_query, "provider": "Google Images"},
            {"kind": "video", "query": f"{research_query} video site:youtube.com", "provider": "Google"},
        ],
        "local_notes_used": local_notes_used,
        "brief": brief,
        "note": note,
        "headline": headline,
    }
