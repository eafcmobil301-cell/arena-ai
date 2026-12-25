"""Persian/English command understanding and deterministic tool planning.

This local planner is intentionally transparent: it never pretends to have run
a tool.  It turns the user's request into an explicit plan that the job runner
executes and reports step by step.
"""

from __future__ import annotations

import re
from typing import Any

from .search_service import detect_mood
from .text_utils import clean_text, normalize_digits

GITHUB_URL_RE = re.compile(r"https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+(?:\.git)?/?", re.I)


def _number(value: str) -> float:
    return float(normalize_digits(value).replace(",", ".").strip("."))


def _extract_aspect(text: str) -> str | None:
    compact = text.replace(" ", "")
    if any(token in compact for token in ("9:16", "9/16", "۹:۱۶")) or any(
        word in text for word in ("عمودی", "ریلز", "اینستاگرام", "تیک‌تاک", "تیک تاک", "vertical")
    ):
        return "9:16"
    if "4:5" in compact or "۴:۵" in compact:
        return "4:5"
    if "1:1" in compact or "۱:۱" in compact or "مربعی" in text or "مربع" in text:
        return "1:1"
    if any(token in compact for token in ("16:9", "16/9", "۱۶:۹")) or any(
        word in text for word in ("افقی", "یوتیوب", "landscape")
    ):
        return "16:9"
    return None


def _extract_time_range(text: str, duration: float = 0.0) -> tuple[float | None, float | None]:
    normalized = normalize_digits(text)
    clock = r"(\d+(?::\d{1,2})?(?:\.\d+)?)"
    range_match = re.search(
        rf"(?:از|from)\s*(?:ثانیه\s*)?{clock}\s*(?:تا|to|[-–])\s*(?:ثانیه\s*)?{clock}",
        normalized,
        re.I,
    )
    if range_match:
        return _clock_seconds(range_match.group(1)), _clock_seconds(range_match.group(2))
    first_match = re.search(r"(\d+(?:\.\d+)?)\s*(?:ثانیه|s)\s*(?:اول|ابتدا|beginning)", normalized, re.I)
    if first_match:
        return 0.0, _number(first_match.group(1))
    last_match = re.search(r"(\d+(?:\.\d+)?)\s*(?:ثانیه|s)\s*(?:آخر|انتها|پایان)", normalized, re.I)
    if last_match and duration > 0:
        amount = _number(last_match.group(1))
        return max(0.0, duration - amount), duration
    end_match = re.search(rf"تا\s*(?:ثانیه\s*)?{clock}", normalized, re.I)
    if end_match:
        return 0.0, _clock_seconds(end_match.group(1))
    start_match = re.search(rf"(?:از|from)\s*(?:ثانیه\s*)?{clock}", normalized, re.I)
    if start_match:
        return _clock_seconds(start_match.group(1)), None
    return None, None


def _clock_seconds(value: str) -> float:
    if ":" in value:
        parts = value.split(":")
        if len(parts) == 2:
            return int(parts[0]) * 60 + float(parts[1])
        if len(parts) == 3:
            return int(parts[0]) * 3600 + int(parts[1]) * 60 + float(parts[2])
    return _number(value)


def _extract_quoted(text: str) -> str | None:
    match = re.search(r"[«\"']([^»\"']{1,120})[»\"']", text)
    return match.group(1).strip() if match else None


def _extract_after_label(text: str, labels: tuple[str, ...]) -> str | None:
    label_pattern = "|".join(re.escape(label) for label in labels)
    match = re.search(rf"(?:{label_pattern})\s*[:：]\s*(.+)$", text, re.I | re.S)
    if match:
        value = match.group(1).strip()
        if value:
            return value[:500]
    quoted = _extract_quoted(text)
    if quoted and any(label in text.lower() for label in labels):
        return quoted
    return None


def _extract_duration(text: str, default: float = 4.0) -> float:
    match = re.search(r"(\d+(?:[.,]\d+)?)\s*(?:ثانیه|s)\b", normalize_digits(text), re.I)
    if not match:
        return default
    return min(12.0, max(2.0, _number(match.group(1))))


def _extract_palette(text: str) -> str:
    if any(word in text for word in ("طلایی", "gold", "کهربایی")):
        return "gold"
    if any(word in text for word in ("اقیانوس", "آبی", "فیروزه", "ocean")):
        return "ocean"
    if any(word in text for word in ("غروب", "نارنجی", "قرمز", "sunset")):
        return "sunset"
    return "violet"


def build_plan(message: str, *, has_media: bool = False, media_info: dict | None = None) -> dict[str, Any]:
    text = clean_text(message)
    lowered = text.lower()
    media_info = media_info or {}
    duration = float(media_info.get("duration") or 0.0)

    github_match = GITHUB_URL_RE.search(text)
    if github_match:
        url = github_match.group(0).rstrip("/")
        return {
            "intent": "github_import",
            "reply": "آدرس GitHub را شناختم. مخزن را فقط دریافت و بررسی می‌کنم؛ هیچ کدی را خودکار اجرا یا نصب نمی‌کنم.",
            "steps": [{"tool": "github.import", "label": "دریافت امن مخزن از GitHub"}],
            "url": url,
            "requires_media": False,
        }

    is_greeting = not text or bool(re.fullmatch(r"(?:سلام|درود|hello|hi|hey|چطوری|راهنما|help)[!！؟?\s]*", lowered))
    if is_greeting or "چه کارهایی" in lowered or "چه کار" in lowered:
        return {
            "intent": "chat",
            "reply": (
                "سلام! من آرتا هستم. یک ویدیو آپلود کن و بگو چه تغییری می‌خواهی؛ مثلاً: «۹:۱۶ کن، سکوت‌ها را حذف کن و سرعت ۱.۲». "
                "برای ساخت موشن هم می‌توانی بگویی: «یک موشن ۴ ثانیه‌ای با عنوان «آرتا» بساز»."
            ),
            "steps": [],
            "requires_media": False,
        }

    motion_requested = any(word in lowered for word in ("موشن", "موشن‌گرافیک", "موشن گرافیک", "motion", "intro", "اینترو"))
    is_image = bool(media_info.get("is_image"))
    aspect = _extract_aspect(text)
    start, end = _extract_time_range(text, duration)
    silence = "سکوت" in text or "silence" in lowered
    gif_requested = "gif" in lowered or "گیف" in text
    audio_only = any(word in lowered for word in ("فقط صدا", "استخراج صدا", "extract audio", "mp3"))
    thumbnail = any(word in text for word in ("تامبنیل", "کاور", "پوستر", "تصویر شاخص")) or "thumbnail" in lowered
    grayscale = "سیاه و سفید" in text or "سیاه‌وسفید" in text or "grayscale" in lowered
    mute = any(word in text for word in ("بی‌صدا", "بی صدا", "بدون صدا", "حذف صدا", "صدا را حذف"))
    compress = any(word in text for word in ("فشرده", "کم‌حجم", "کم حجم", "compress"))
    fade = any(word in lowered for word in ("محو شدن", "fade in", "fade out", "fade"))

    media_kind = media_info.get("kind")
    has_visual = has_media and media_kind in {None, "video", "image"}
    has_audio_media = has_media and (media_kind == "audio" or bool(media_info.get("has_audio")))
    build_words = any(word in lowered for word in ("بساز", "درست کن", "تولید", "create", "make", "generate", "design"))
    music_words = any(word in lowered for word in ("آهنگ", "موسیقی", "music", "song", "soundtrack", "موزیک"))
    search_words = any(word in lowered for word in ("سرچ", "جستجو", "جست‌وجو", "search", "پیدا کن", "پیدا کن"))
    media_reference = any(
        word in lowered
        for word in (
            "این ویدیو", "این کلیپ", "این فایل", "این عکس", "این تصویر", "اینو", "این را",
            "روی این", "به این", "از این", "با این", "همین فایل", "همین ویدیو", "attached",
            "this video", "this clip", "this file", "this image",
        )
    )
    director_requested = (
        not media_reference
        and build_words
        and any(word in lowered for word in ("ویدیو", "ویدئو", "کلیپ", "موشن", "معرفی", "showreel", "video"))
        and (
            any(
                word in lowered
                for word in (
                    "معرفی",
                    "قابلیت",
                    "خودت",
                    "خودکار",
                    "چندصحنه",
                    "چند صحنه",
                    "استوری",
                    "روایت",
                    "خفن",
                    "حرفه‌ای",
                    "professional",
                    "autonomous",
                    "direct",
                )
            )
            or "موشن" not in lowered
        )
    )
    logo_requested = build_words and any(word in lowered for word in ("لوگو", "logo", "نشان"))
    explicit_graphic = any(
        word in lowered for word in ("عکس", "تصویر", "پوستر", "بنر", "image", "poster", "banner")
    )
    new_cover = "کاور" in text and (not has_media or "کاور جدید" in text or "کاور تازه" in text)
    image_requested = (
        (not has_media or not media_reference)
        and build_words
        and (explicit_graphic or new_cover)
        and not logo_requested
    )
    listen_requested = has_audio_media and any(
        word in lowered for word in ("گوش", "شنیدن", "تحلیل صدا", "آنالیز صدا", "ریتم", "تمپو", "بلندی", "bpm")
    )

    if director_requested:
        duration_match = re.search(r"(\d+(?:[.,]\d+)?)\s*(?:ثانیه|s)\b", normalize_digits(text), re.I)
        total_duration = _number(duration_match.group(1)) if duration_match else None
        return {
            "intent": "direct_video",
            "reply": "خودم ایده را به استوری‌بورد، صحنه‌ها، موشن، ترانزیشن و موسیقی تبدیل می‌کنم؛ نیازی به تعیین تک‌تک صحنه‌ها نیست.",
            "steps": [
                {"tool": "director.storyboard", "label": "طراحی خودکار روایت و صحنه‌ها"},
                {"tool": "motion.scenes", "label": "انیمیشن چندصحنه‌ای و ترانزیشن"},
                {"tool": "music.generate", "label": "ساخت موسیقی اورجینال متناسب"},
                {"tool": "ffmpeg.encode", "label": "رندر نهایی و ساخت کاور"},
            ],
            "director": {
                "prompt": text,
                "aspect": aspect or "16:9",
                "total_duration": total_duration,
                "sound": not mute,
            },
            "requires_media": False,
        }

    if logo_requested:
        logo_name = _extract_quoted(text)
        if not logo_name:
            name_match = re.search(r"(?:برای|به اسم|named|name)\s+([^،,.؛;]{2,50})", text, re.I)
            logo_name = name_match.group(1).strip() if name_match else "ARTA"
            logo_name = re.sub(r"\s+(?:با|بساز|درست کن|و شعار).*$", "", logo_name).strip() or "ARTA"
        slogan_match = re.search(r"(?:شعار|slogan)\s*[:：]?\s*(.+?)(?:\s+بساز|\s+درست کن|$)", text, re.I)
        slogan = slogan_match.group(1).strip() if slogan_match else ""
        symbol = "code" if any(word in lowered for word in ("کد", "code", "تکنولوژی")) else "play" if any(word in lowered for word in ("ویدیو", "play")) else "wave" if any(word in lowered for word in ("موج", "wave", "موسیقی")) else "spark"
        return {
            "intent": "logo_generate",
            "reply": f"برای «{logo_name}» یک هویت بصری شامل نشان، لوگوی افقی و فایل SVG می‌سازم.",
            "steps": [
                {"tool": "logo.design", "label": "طراحی نشان هندسی و تایپوگرافی"},
                {"tool": "image.export", "label": "خروجی SVG، PNG شفاف و کارت پیش‌نمایش"},
            ],
            "logo": {
                "name": logo_name[:60],
                "slogan": slogan,
                "palette": _extract_palette(text),
                "symbol": symbol,
            },
            "requires_media": False,
        }

    if image_requested:
        return {
            "intent": "image_generate",
            "reply": "دو واریانت تصویری از این ایده می‌سازم؛ خروجی‌های PNG را می‌توانی مقایسه و دانلود کنی.",
            "steps": [
                {"tool": "image.generate", "label": "طراحی ترکیب‌بندی و نورپردازی"},
                {"tool": "image.export", "label": "رندر دو واریانت باکیفیت"},
            ],
            "image": {
                "prompt": text,
                "aspect": aspect or "16:9",
                "palette": _extract_palette(text),
                "style": "minimal" if "مینیمال" in text else "geometric" if "هندسی" in text else "neon",
                "count": 2,
            },
            "requires_media": False,
        }

    if listen_requested:
        return {
            "intent": "listen_audio",
            "reply": "به فایل گوش می‌دهم و بلندی، نسبت سکوت، رنگ صدا، تمپو و شکل موج را اندازه می‌گیرم.",
            "steps": [
                {"tool": "audio.decode", "label": "خواندن سیگنال صوتی"},
                {"tool": "audio.listen", "label": "تحلیل انرژی، طیف، سکوت و BPM"},
                {"tool": "image.export", "label": "رسم شکل موج"},
            ],
            "requires_media": True,
        }

    if music_words and has_visual:
        return {
            "intent": "music_add",
            "reply": "حال‌وهوای موسیقی را از دستورت تشخیص می‌دهم، کتابخانه را جست‌وجو می‌کنم و بهترین گزینه را با صدای ویدیو میکس می‌کنم.",
            "steps": [
                {"tool": "music.search", "label": "جست‌وجوی موسیقی متناسب"},
                {"tool": "music.generate", "label": "ساخت جایگزین اورجینال در صورت نبود گزینه"},
                {"tool": "audio.mix", "label": "میکس و تنظیم بلندی با ویدیو"},
            ],
            "music": {"query": text, "mood": detect_mood(text)},
            "requires_media": True,
        }

    if music_words and (search_words or not build_words):
        return {
            "intent": "music_search",
            "reply": "کتابخانهٔ موسیقی و منابع متصل را جست‌وجو می‌کنم؛ نتایج محلی قابل استفاده در ویدیو هستند.",
            "steps": [{"tool": "music.search", "label": "جست‌وجوی موسیقی و بررسی منابع"}],
            "music": {"query": text, "mood": detect_mood(text)},
            "requires_media": False,
        }

    if music_words and build_words:
        return {
            "intent": "music_generate",
            "reply": "یک قطعهٔ اورجینال و بدون نمونهٔ دارای حق‌نشر برای این حال‌وهوا می‌سازم.",
            "steps": [{"tool": "music.generate", "label": "طراحی ریتم، هارمونی و سازبندی"}],
            "music": {"query": text, "mood": detect_mood(text), "duration": 30},
            "requires_media": False,
        }

    if search_words:
        query = re.sub(r"^(?:لطفا\s+)?(?:در\s+)?(?:اینترنت|web|وب)?\s*(?:سرچ|جستجو|جست‌وجو|search)\s*(?:کن)?\s*[:：]?\s*", "", text, flags=re.I)
        return {
            "intent": "web_search",
            "reply": "جست‌وجو را انجام می‌دهم و منبع، عنوان و توضیح نتایج را جدا نشان می‌دهم.",
            "steps": [{"tool": "search.web", "label": "جست‌وجو در موتور پیکربندی‌شده یا منابع محلی"}],
            "search": {"query": query.strip() or text},
            "requires_media": False,
        }

    title = _extract_after_label(text, ("عنوان", "تیتر", "title"))
    subtitle_text = _extract_after_label(text, ("زیرنویس", "subtitle", "caption"))
    subtitle_requested = (
        any(word in lowered for word in ("زیرنویس", "subtitle", "caption"))
        and "بدون زیرنویس" not in text
        and "بدون زیر نویس" not in text
    )
    if not title and motion_requested:
        title = _extract_quoted(text) or "آرتا"
    if title:
        # A title command should not accidentally capture a following subtitle command.
        title = re.split(r"\s+(?:و\s+)?(?:زیرنویس|subtitle)\s*[:：]", title, maxsplit=1, flags=re.I)[0].strip()

    speed: float | None = None
    speed_match = re.search(
        r"(?:سرعت|speed)\s*[:：]?\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*(?:برابر|x\b)",
        normalize_digits(text),
        re.I,
    )
    if speed_match:
        speed = min(4.0, max(0.25, _number(next(group for group in speed_match.groups() if group))))
    elif any(word in text for word in ("آرام‌تر", "آروم‌تر", "کندتر", "slow")):
        speed = 0.75
    elif any(word in text for word in ("تندتر", "سریع‌تر", "fast")):
        speed = 1.5

    volume: float | None = None
    volume_match = re.search(r"(?:صدا|volume)\s*[:：]?\s*(\d+(?:[.,]\d+)?)\s*(?:٪|%|درصد)?", normalize_digits(text), re.I)
    if volume_match:
        amount = _number(volume_match.group(1))
        volume = amount / 100 if amount > 3 else amount

    rotate: str | None = None
    if "۹۰" in text or "90 درجه" in normalize_digits(text):
        rotate = "90"
    elif "۱۸۰" in text or "180 درجه" in normalize_digits(text):
        rotate = "180"
    elif "۲۷۰" in text or "270 درجه" in normalize_digits(text):
        rotate = "270"
    elif "چرخش" in text or "rotate" in lowered:
        rotate = "90"

    flip_h = any(word in text for word in ("قرینه", "آینه", "flip"))
    flip_v = "flip vertical" in lowered

    if motion_requested and not has_media and not audio_only and not thumbnail and not gif_requested:
        motion_title = title or "آرتا"
        motion_subtitle = subtitle_text or ""
        motion_duration = _extract_duration(text, 4.0)
        return {
            "intent": "create_motion",
            "reply": f"یک موشن {motion_duration:g} ثانیه‌ای با عنوان «{motion_title}» می‌سازم.",
            "steps": [
                {"tool": "motion.render", "label": "طراحی صحنه و تایپوگرافی متحرک"},
                {"tool": "ffmpeg.encode", "label": "رندر MP4 و ساخت موسیقی متنی"},
            ],
            "motion": {
                "title": motion_title,
                "subtitle": motion_subtitle,
                "aspect": aspect or "16:9",
                "duration": motion_duration,
                "palette": _extract_palette(text),
                "sound": not mute,
            },
            "requires_media": False,
        }

    if motion_requested and has_media and is_image:
        image_duration = _extract_duration(text, 5.0)
        image_options: dict[str, Any] = {
            "aspect": aspect or "16:9",
            "duration": image_duration,
        }
        if title:
            image_options["title"] = title
            image_options["title_duration"] = min(5.0, image_duration)
        if subtitle_text:
            image_options["subtitle_text"] = subtitle_text
        return {
            "intent": "edit_media",
            "reply": f"تصویر را به یک ویدیوی {image_duration:g} ثانیه‌ای با حرکت دوربین تبدیل می‌کنم.",
            "steps": [
                {"tool": "image.animate", "label": "ساخت حرکت دوربین روی تصویر"},
                {"tool": "video.edit", "label": "افزودن لایه‌های گرافیکی و رندر"},
            ],
            "options": image_options,
            "silence": False,
            "audio_only": False,
            "gif": False,
            "thumbnail": False,
            "primary_output": "video",
            "requires_media": True,
        }

    edit_options: dict[str, Any] = {}
    if start is not None:
        edit_options["start"] = start
    if end is not None:
        edit_options["end"] = end
    if aspect:
        edit_options["aspect"] = aspect
    if speed is not None:
        edit_options["speed"] = speed
    if volume is not None:
        edit_options["volume"] = volume
    if mute:
        edit_options["mute"] = True
    if grayscale:
        edit_options["grayscale"] = True
    if compress:
        edit_options["compress"] = True
    if fade:
        edit_options["fade"] = True
    if rotate:
        edit_options["rotate"] = rotate
    if flip_h:
        edit_options["flip_h"] = True
    if flip_v:
        edit_options["flip_v"] = True
    if title:
        edit_options["title"] = title
        edit_options["title_duration"] = min(5.0, max(1.5, duration / 3 if duration else 3.2))
    if subtitle_text:
        edit_options["subtitle_text"] = subtitle_text
    elif subtitle_requested:
        edit_options["burn_subtitle"] = True
    if is_image:
        edit_options["duration"] = _extract_duration(text, 5.0)
        edit_options.setdefault("aspect", "16:9")

    has_edit = bool(edit_options)
    has_any_action = any((has_edit, silence, gif_requested, audio_only, thumbnail))
    if not has_any_action:
        return {
            "intent": "chat",
            "reply": (
                "دستورت را هنوز به یک عملیات مشخص تبدیل نکردم. می‌توانی نسبت تصویر، برش زمانی، سرعت، صدا، سکوت، عنوان، زیرنویس، GIF یا کاور را بگویی."
            ),
            "steps": [],
            "requires_media": has_media,
            "needs_clarification": True,
        }
    if not has_media:
        return {
            "intent": "needs_media",
            "reply": "برای این کار اول یک ویدیو یا تصویر آپلود کن؛ بعد همان دستور را دوباره بفرست.",
            "steps": [],
            "requires_media": True,
            "pending_options": edit_options,
        }

    steps: list[dict] = []
    if is_image:
        steps.append({"tool": "image.animate", "label": "تبدیل تصویر به ویدیو با حرکت دوربین"})
    if silence:
        steps.append({"tool": "audio.silence", "label": "تشخیص و حذف بازه‌های سکوت"})
    if has_edit:
        labels = []
        if start is not None or end is not None:
            labels.append("برش زمانی")
        if aspect:
            labels.append(f"نسبت {aspect}")
        if speed:
            labels.append(f"سرعت {speed:g}×")
        if title:
            labels.append("موشن عنوان")
        if subtitle_text or subtitle_requested:
            labels.append("زیرنویس")
        if mute:
            labels.append("حذف صدا")
        if grayscale:
            labels.append("سیاه‌وسفید")
        if compress:
            labels.append("فشرده‌سازی")
        if rotate:
            labels.append(f"چرخش {rotate}°")
        if not labels:
            labels.append("ویرایش ویدیو")
        steps.append({"tool": "video.edit", "label": " + ".join(labels)})
    if audio_only:
        steps.append({"tool": "audio.extract", "label": "استخراج فایل MP3"})
    if gif_requested:
        steps.append({"tool": "video.gif", "label": "ساخت GIF متحرک"})
    if thumbnail:
        steps.append({"tool": "video.thumbnail", "label": "استخراج و طراحی کاور"})

    primary_output = "audio" if audio_only else "image" if thumbnail and not (has_edit or silence or gif_requested) else "video"
    if gif_requested:
        primary_output = "gif"
    return {
        "intent": "edit_media",
        "reply": f"برنامهٔ اجرا آماده است: {len(steps)} مرحله. بعد از رندر، خروجی همین‌جا پیش‌نمایش می‌شود.",
        "steps": steps,
        "options": edit_options,
        "silence": silence,
        "audio_only": audio_only,
        "gif": gif_requested,
        "thumbnail": thumbnail,
        "primary_output": primary_output,
        "requires_media": True,
    }
