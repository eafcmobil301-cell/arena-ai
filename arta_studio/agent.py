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


def _normalize_colloquial(text: str) -> str:
    """Normalize common Persian chat spellings without changing the meaning."""
    text = text.replace("ي", "ی").replace("ك", "ک")
    text = re.sub(r"[ًٌٍَُِّْ‏‎]", "", text)
    # می‌سازم/میسازه/میسازع/می‌سازن ... all mean "make/build" here.
    text = re.sub(r"\b(?:می[\s\u200c]*)?ساز(?:م|ی|ه|یم|ید|ند|ع)\b", "بساز", text)
    text = re.sub(r"\b(?:می[\s\u200c]*)?کن(?:م|ی|ه|یم|ید|ند)\b", "کن", text)
    text = re.sub(r"\b(?:می[\s\u200c]*)?خوام\b", "می‌خواهم", text)
    text = re.sub(r"\bمی[\s\u200c]*خواهم\b", "می‌خواهم", text)
    text = re.sub(r"\bجست[\s\u200c]*وجو\b", "جست‌وجو", text)
    text = re.sub(r"\s+", " ", text)
    return text.strip()


def _clean_overlay_value(value: str) -> str | None:
    """Clean a natural-language text fragment while preserving its exact words."""
    def quoted_prefix(text: str) -> str | None:
        match = re.match(r'^[«\"\']([^»\"\']{1,120})[»\"\']', text.strip())
        return match.group(1).strip() if match else None

    value = clean_text(value).strip()
    if not value:
        return None
    direct = quoted_prefix(value)
    if direct:
        return direct
    # A prefix pattern may include the original request; keep only the text
    # closest to the writing instruction.
    value = re.sub(
        r"^.*(?:بساز|بسازی|درست\s*کن|بکن|بذار)\s*[،,؛;]?\s*",
        "",
        value,
    ).strip(" .،:؛!؟\"'«»")
    if not value:
        return None
    direct = quoted_prefix(value)
    if direct:
        return direct

    value = re.sub(r"^(?:اینکه|این|عبارت|کلمه|واژه|لطفا|لطفاً|اسم|نام)\s+", "", value).strip()
    value = re.sub(r"^(?:نوشته|متن)\s+(?:شده\s+)?", "", value).strip()
    value = re.sub(r"^(?:باشه|باشد|بشه|شود|شده|کن|کنی)\s+", "", value).strip()
    direct = quoted_prefix(value)
    if direct:
        return direct

    value = re.sub(
        r"^(?:روی|توی|تو|داخل)\s+(?:ویدیو|ویدئو|کلیپ|موشن|تصویر|فیلم|لوگو)\s+",
        "",
        value,
    ).strip()
    # Drop a trailing instruction such as «آرتا روی ویدیو نوشته باشه».
    value = re.sub(
        r"\s+(?:روی|توی|تو|داخل)\s+(?:ویدیو|ویدئو|کلیپ|موشن|تصویر|فیلم|لوگو)\s*"
        r"(?:نوشته\s*)?(?:باشه|باشد|بشه|شود|شده|کن|کنی|بکن)?$",
        "",
        value,
    ).strip()
    value = re.sub(r"\s+(?:رو|را)\s+معرفی\s*.*$", "", value).strip()
    value = re.split(
        r"\s+(?:که|تا)\s+(?=.*(?:معرفی|بساز|درست|بکن|بذار|بنویس|اضافه))",
        value,
        maxsplit=1,
        flags=re.I,
    )[0].strip()
    value = re.sub(
        r"\s+(?:نوشته|حک|درج)\s*(?:باشه|باشد|بشه|شود|شده|کن|کنی|بکن)?$",
        "",
        value,
    ).strip()
    value = re.sub(
        r"\s+(?:باشه|باشد|بشه|شود|شده|کن|کنی|کنه|بکن|بساز|درست\s*کن|می‌خواهم|می‌خوام|لطفاً|بده)$",
        "",
        value,
    ).strip()
    value = re.sub(r"\s+و\s+(?:یه|یک)\s+.*$", "", value).strip()

    # If a conjunction starts another requested action, only the first part is
    # the requested on-screen text. Preserve ordinary names such as «کتاب و قهوه».
    conjunction = re.search(r"\s+(?:و|،|,)\s+(.+)$", value)
    if conjunction and re.search(
        r"(?:معرفی|بساز|درست|بکن|بذار|بنویس|اضافه|بگیر|بچین|استفاده|نوشته|باشه)",
        conjunction.group(1),
    ):
        value = value[: conjunction.start()].strip()

    value = value.strip(" .،:؛!؟\"'«»")
    if value in {"باشه", "باشد", "بشه", "شود", "شده", "کن", "کنی", "بساز", "درست کن", "نوشته", "متن"}:
        return None
    return value[:120] if value else None


def _extract_overlay_text(text: str) -> str | None:
    """Extract exact on-video/on-logo text from colloquial Persian or English."""
    location = (
        r"(?<!\w)(?:روی\s+(?:ویدیو|ویدئو|کلیپ|موشن(?:[\s\u200c]*گرافیک)?|تصویر|فیلم|لوگو)"
        r"|روش|رویش|توش|تویش|داخلش|تو\s+(?:ویدیو|کلیپ|موشن)"
        r"|on\s+(?:the\s+)?(?:video|clip|image)|on\s+it)(?!\w)"
    )
    aux = r"(?:باشه|باشد|بشه|شود|شده|کن|کنی|کنه|بکن)"
    write = r"(?:نوشته|حک\s*کن|درج\s*(?:کن|شود|بشه)?|بنویس(?:ه|د|ند)?|می\s*نویس(?:ه|د)?)"
    if not re.search(
        r"(?:نوشته|بنویس|حک\s*کن|درج|متن|عنوان|تیتر|write|text|caption|with\s+.+\s+on\s+it"
        r"|(?:روش|رویش|توش|روی\s+(?:ویدیو|کلیپ|موشن))\s+.+\s+(?:باشه|باشد|بشه))",
        text,
        re.I,
    ):
        return None

    patterns = (
        # Explicit labels: متن: آرتا / title: Simorgh
        r"(?:متن|نوشته|عنوان|تیتر|title|text|caption)\s*[:：]\s*(.+)$",
        # «آرتا روی ویدیو نوشته باشه» — text precedes its location.
        rf"^(.+?)\s+(?:روی\s+(?:ویدیو|ویدئو|کلیپ|موشن|تصویر|فیلم|لوگو))\s+{write}\s*{aux}?",
        # «روی ویدیو آرتا نوشته باشه» / «توش «آرتا» نوشته باشه».
        rf"{location}\s+(?:هم\s+)?(.+?)\s+{write}\s*{aux}?(?=\s|$|[.,،؛!?؟])",
        # «روی ویدیو نوشته باشه آرتا» / «بنویس آرتا روی ویدیو».
        rf"{location}\s*(?:هم\s+)?(?:(?:نوشته|متن|{write})\s*)?(?:{aux}\s*)?[:：\-]?\s*(.+)$",
        # «با متن آرتا» / «با نوشتهٔ آرتا».
        r"(?:با|به)\s+(?:متن|نوشته(?:ٔ|ی)?|عنوان)\s+(.+?)(?=\s+(?:بساز|درست\s*کن|بکن|بذار|می‌خواهم|می‌خوام|لطفاً|بده)|$|[،,.؛;!?؟])",
        # «نوشته باشه آرتا» without an explicit location.
        rf"(?:^|\s)(?:نوشته|متن)\s*(?:{aux})?\s*[:：\-]?\s*(.+)$",
        # English: write/put "ARTA" on the video, or "with ARTA on it".
        r"(?:write|put|add)\s+[\"']?([^\"']+?)[\"']?\s+on\s+(?:the\s+)?(?:video|clip|image|it)\b",
        r"on\s+(?:the\s+)?(?:video|clip|image)\s+(?:write|put|add|show)\s+(.+)$",
        r"with\s+(?:the\s+)?(?:text\s+)?[\"']?([^\"']+?)[\"']?\s+on\s+it\b",
    )
    for pattern in patterns:
        match = re.search(pattern, text, re.I | re.S)
        if not match:
            continue
        value = _clean_overlay_value(match.group(1))
        if value:
            return value
    return None


def _extract_explicit_name(text: str) -> str | None:
    match = re.search(
        r"(?:به\s*نام|به\s*اسم|با\s*نام|named)\s+(.+?)(?=\s+(?:بساز|بسازی|درست\s*کن|بکن)|$|[،,.؛;!?؟])",
        text,
        re.I,
    )
    return _clean_overlay_value(match.group(1)) if match else None


def _extract_logo_name(text: str) -> str | None:
    quoted = _extract_quoted(text)
    if quoted and any(word in text for word in ("لوگو", "نشان", "برند", "logo")):
        return quoted[:60]
    patterns = (
        # Direct constructions first, so a later «برای ...» clause cannot
        # replace the brand name next to «لوگو».
        r"(?:لوگو(?:ی)?|نشان(?:ی)?)\s+(?:برای|جهت)\s+(.+?)(?=\s+(?:به\s*نام|به\s*اسم|با\s*نام|با\s+متن|با\s+نوشته|یک\s+|یه\s+|بساز|بسازی|درست\s*کن|می‌خواهم|می‌خوام|لطفاً)|$|[،,.؛;!?؟])",
        r"(?:لوگو(?:ی)?|نشان(?:ی)?)\s+(?:برای|به\s*نام|به\s*اسم)?\s*(.+?)(?=\s+(?:یک\s+|یه\s+|بساز|بسازی|درست\s*کن|بکن|بذار|با\s|می‌خواهم|می‌خوام|لطفاً|و\s+(?:یک|یه|ویدیو|ویدئو|موشن)|$)|$|[،,.؛;!?؟])",
        r"(?:برای|جهت)\s+(.+?)\s+(?:لوگو|نشان)(?=\s|$)",
        r"(?:برای|جهت)\s+(.+?)(?=\s+(?:بساز|بسازی|درست\s*کن|بکن|بذار|با\s+متن|با\s+نوشته|می‌خواهم|می‌خوام|لطفاً)|$|[،,.؛;!?؟])",
        r"(?:logo|brand\s*mark)\s+(?:for|of)\s+(.+?)(?=\s+(?:and|with|on|for|make|create|design)\b|$|[,.!?])",
    )
    for pattern in patterns:
        match = re.search(pattern, text, re.I)
        if not match:
            continue
        value = match.group(1).strip(" .،:؛!؟\"'«»")
        value = re.sub(r"^(?:و|یا)\s*", "", value).strip()
        value = re.sub(r"^(?:برند|فروشگاه|شرکت|a|an|the)\s+", "", value, flags=re.I).strip()
        value = re.sub(r"\s+(?:به\s*نام|به\s*اسم|با\s*نام)\s+.*$", "", value).strip()
        value = re.sub(r"\s+و\s+(?:بعد|سپس)(?:\s+.*)?$", "", value).strip()
        value = re.sub(r"\s+(?:یک|یه|ویدیو|ویدئو|کلیپ|موشن).*$", "", value).strip()
        if value in {"بساز", "بکن", "کن", "درست", "درست کن", "بسازی", "و", "یا"}:
            continue
        if re.search(r"(?:^|\s)(?:بساز|بکن|بذار|بنویس|روش|رویش)(?:\s|$)", value):
            continue
        if 1 <= len(value) <= 60:
            return value
    return None


def _extract_subject(text: str, logo_name: str | None = None) -> str | None:
    if logo_name:
        return logo_name
    if any(word in text for word in ("خودت", "خودتو", "خودش", "قابلیت‌هات", "قابلیت هات")) and "معرفی" in text:
        return None
    patterns = (
        r"(?:برای|درباره|در\s*مورد)\s+(.+?)(?=\s+(?:که|تا|یک|یه|لوگو|ویدیو|ویدئو|کلیپ|موشن|بساز|بسازی|درست\s*کن|رو|را|روی|روش|توش|معرفی|با\s+متن|با\s+نوشته|می‌خواهم|می‌خوام|لطفاً|بده)|$|[،,.؛;!?؟])",
        r"(?:معرفی|دربارهٔ)\s+(.+?)(?=\s+(?:بساز|بسازی|درست\s*کن|کن|کنه|بکن|با\s+متن|می‌خواهم|می‌خوام|لطفاً|بده)|$|[،,.؛;!?؟])",
        r"(?:[,،؛;]\s*|\s+و\s+)(.+?)\s+(?:رو|را)\s+معرفی\s+(?:کن|کنه|می\s*کنه|بکن)",
        r"^(.+?)\s+(?:رو|را)\s+معرفی\s+(?:کن|کنه|می\s*کنه|بکن)",
        r"(?:for|about)\s+(.+?)(?=\s+(?:and|with|on|to|make|create|design|video|logo)\b|$|[,.!?])",
    )
    for pattern in patterns:
        match = re.search(pattern, text, re.I)
        if not match:
            continue
        value = match.group(1).strip(" .،:؛!؟\"'«»")
        value = re.sub(r"^(?:درباره(?:ٔ)?|در\s*مورد|معرفی)\s+", "", value).strip()
        value = re.sub(
            r"^.*(?:بساز|بسازی|درست\s*کن|بکن|بذار)\s*",
            "",
            value,
        ).strip()
        value = re.sub(r"^(?:برند|فروشگاه|شرکت|a|an|the)\s+", "", value, flags=re.I).strip()
        value = re.sub(r"\s+و\s+(?:بعد|سپس)(?:\s+.*)?$", "", value).strip()
        value = re.sub(
            r"\s+برای\s+(?:اینستاگرام|یوتیوب|تلگرام|تیک‌تاک|توییتر|لینکدین|شبکه‌های\s+اجتماعی)\s*$",
            "",
            value,
        ).strip()
        value = re.sub(r"\s+(?:و|با)$", "", value).strip()
        if value in {"بساز", "بکن", "کن", "کنه", "درست کن", "معرفی"}:
            continue
        if 1 <= len(value) <= 90:
            return value
    return None

def _business_descriptor(text: str, brand: str | None = None) -> str | None:
    """Find the business/subject separately from the exact brand mark.

    In «برای پرنده‌فروشی لوگو بساز ... روش نوشته باشه آرتا» the business is
    «پرنده‌فروشی» while «آرتا» is the requested mark.  The generic subject
    extractor cannot always see that distinction, so this helper looks at the
    noun phrase attached to «برای» and removes instruction words.
    """
    candidates: list[str] = []
    patterns = (
        r"(?:برای|جهت)\s+(.+?)(?=\s+(?:لوگو|ویدیو|ویدئو|کلیپ|موشن|فیلم|تیزر|بساز|بسازی|درست\s*کن|بکن|که|تا|توش|روش|رویش|روی|نوشته)|$|[،,.؛;!?؟])",
        r"(?:لوگو|ویدیو|ویدئو|کلیپ|موشن|فیلم|تیزر)\s+(?:برای|جهت)\s+(.+?)(?=\s+(?:به\s*نام|بساز|بسازی|درست\s*کن|بکن|با\s|یک\s|یه\s|که|تا|توش|روش|رویش|روی|نوشته)|$|[،,.؛;!?؟])",
        r"(?:for|about)\s+(.+?)(?=\s+(?:logo|video|film|and|with|on|make|create|design|that|written)\b|$|[,.!?])",
    )
    for pattern in patterns:
        for match in re.finditer(pattern, text, re.I):
            value = match.group(1).strip(" .،:؛!؟\"'«»")
            value = re.sub(r"^(?:برند|فروشگاه|شرکت|a|an|the)\s+", "", value, flags=re.I).strip()
            value = re.sub(r"\s+(?:رو|را)$", "", value).strip()
            if value:
                candidates.append(value)
    direct = _extract_subject(text)
    if direct:
        candidates.append(direct)
    brand_clean = clean_text(brand or "")
    platforms = {
        "اینستاگرام", "یوتیوب", "تلگرام", "تیک‌تاک", "توییتر", "لینکدین",
        "شبکه‌های اجتماعی", "instagram", "youtube", "telegram", "tiktok",
    }
    for value in candidates:
        value = clean_text(value)
        if not value or value.casefold() in platforms or (brand_clean and value == brand_clean):
            continue
        if re.fullmatch(r"(?:بساز|بکن|درست\s*کن|یک|یه|ویدیو|لوگو)", value):
            continue
        return value[:90]
    return None


def _logo_identity(text: str, overlay_text: str | None) -> tuple[str | None, str]:
    """Return (logo name, business descriptor) without mixing their roles."""
    extracted = _extract_logo_name(text)
    if overlay_text:
        descriptor = _business_descriptor(text, overlay_text)
        if not descriptor and extracted and clean_text(extracted) != clean_text(overlay_text):
            descriptor = extracted
        return clean_text(overlay_text)[:60], clean_text(descriptor or "")[:90]
    return extracted, ""


def _tool_plan(
    tool: str,
    label: str,
    *,
    options: dict | None = None,
    requires_media: bool = True,
    reply: str | None = None,
) -> dict[str, Any]:
    return {
        "intent": "tool_run",
        "reply": reply or f"ابزار {tool} را روی همین صفحه اجرا می‌کنم.",
        "steps": [{"tool": tool, "label": label}],
        "tool": tool,
        "options": options or {},
        "requires_media": requires_media,
    }


def build_plan(
    message: str,
    *,
    has_media: bool = False,
    media_info: dict | None = None,
    _allow_workflow: bool = True,
) -> dict[str, Any]:
    text = _normalize_colloquial(clean_text(message))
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
                "سلام! من سیمرغ هستم. یک ویدیو آپلود کن و بگو چه تغییری می‌خواهی؛ مثلاً: «۹:۱۶ کن، سکوت‌ها را حذف کن و سرعت ۱.۲». "
                "برای ساخت موشن هم می‌توانی بگویی: «یک موشن ۴ ثانیه‌ای با عنوان «سیمرغ» بساز»."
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
    grade_preset = None
    for preset, words in {
        "cinematic": ("سینمایی", "cinematic", "کالر گرید", "color grade"),
        "warm": ("رنگ گرم", "گرم", "warm"),
        "cool": ("رنگ سرد", "سرد", "cool"),
        "noir": ("نوآر", "noir"),
        "vivid": ("رنگ شاد", "اشباع", "vivid"),
    }.items():
        if any(word in lowered for word in words):
            grade_preset = preset
            break
    denoise = any(word in lowered for word in ("نویز", "denoise", "parasite", "پارازیت"))
    normalize_audio = any(
        word in lowered for word in ("نرمالایز", "نرمال", "normalize", "یکسان سازی صدا", "یکسان‌سازی صدا")
    )
    mute = any(word in text for word in ("بی‌صدا", "بی صدا", "بدون صدا", "حذف صدا", "صدا را حذف"))
    compress = any(word in text for word in ("فشرده", "کم‌حجم", "کم حجم", "compress"))
    fade = any(word in lowered for word in ("محو شدن", "fade in", "fade out", "fade"))

    media_kind = media_info.get("kind")
    has_visual = has_media and media_kind in {None, "video", "image"}
    has_audio_media = has_media and (media_kind == "audio" or bool(media_info.get("has_audio")))
    build_words = any(
        word in lowered
        for word in ("بساز", "بکن", "درست کن", "تولید", "بذار", "create", "make", "generate", "design")
    ) or (
        any(word in lowered for word in ("ویدیو", "ویدئو", "کلیپ", "لوگو", "موشن", "پوستر", "تصویر", "بنر", "فیلم", "تیزر", "مستند"))
        and any(word in lowered for word in ("می‌خواهم", "می‌خوام", "بده", "با نوشته", "با متن", "به نام", "لطفاً"))
    )
    music_words = any(word in lowered for word in ("آهنگ", "موسیقی", "music", "song", "soundtrack", "موزیک"))
    search_words = any(
        word in lowered for word in ("سرچ", "جستجو", "جست‌وجو", "search", "find", "پیدا کن", "آنلاین", "اینترنت")
    )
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
        and any(
            word in lowered
            for word in (
                "ویدیو", "ویدئو", "کلیپ", "موشن", "فیلم", "تیزر", "مستند",
                "معرفی", "showreel", "video", "film", "teaser", "documentary",
            )
        )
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
    video_requested = build_words and any(
        word in lowered
        for word in (
            "ویدیو", "ویدئو", "کلیپ", "موشن", "فیلم", "تیزر", "مستند",
            "showreel", "video", "film", "teaser", "documentary",
        )
    )
    search_requested = search_words and any(
        word in lowered for word in ("سرچ", "جستجو", "جست‌وجو", "search", "اینترنت", "آنلاین")
    )
    search_body = re.sub(
        r"^(?:لطفا\s+)?(?:در\s+)?(?:اینترنت|web|وب)?\s*"
        r"(?:سرچ|جستجو|جست‌وجو|search|find|پیدا\s*کن)\s*(?:کن)?\s*[:：]?\s*",
        "",
        lowered,
        flags=re.I,
    ).strip()
    media_noun = r"(?:عکس|تصویر|تصاویر|ویدیو|ویدئو|کلیپ|فیلم|image|images|photo|photos|video|videos|footage)"
    media_search_requested = bool(
        search_words
        and not build_words
        and (
            re.match(rf"{media_noun}\b", search_body, re.I)
            or re.search(rf"{media_noun}\s+(?:از|of|درباره)\b", lowered, re.I)
            or (
                any(word in lowered for word in ("عکس", "تصویر", "image", "photo"))
                and any(word in lowered for word in ("ویدیو", "ویدئو", "کلیپ", "فیلم", "video", "footage"))
            )
            or re.search(rf"(?:find|search|پیدا\s*کن|سرچ).*{media_noun}\s*$", lowered, re.I)
        )
    )
    if media_search_requested:
        search_requested = False
    listen_requested = has_audio_media and any(
        word in lowered for word in ("گوش", "شنیدن", "تحلیل صدا", "آنالیز صدا", "ریتم", "تمپو", "بلندی", "bpm")
    )
    overlay_text = _extract_overlay_text(text) or _extract_explicit_name(text)
    raw_logo_name = _extract_logo_name(text) if logo_requested else None
    logo_name, logo_descriptor = _logo_identity(text, overlay_text) if logo_requested else (None, "")
    # Keep the film subject tied to the user's topic, not the extracted brand
    # name (a logo can carry a different short brand mark).
    descriptor = _business_descriptor(text, overlay_text)
    subject = _extract_subject(text)
    if not subject or (logo_name and clean_text(subject) == clean_text(logo_name)):
        subject = descriptor or subject
    if not subject and logo_descriptor:
        subject = logo_descriptor
    if subject and logo_name and clean_text(subject) == clean_text(logo_name) and logo_descriptor:
        subject = logo_descriptor

    # A sentence can contain several jobs.  Execute them as one visible agent
    # workflow instead of forcing the user to repeat each command separately.
    task_count = sum(
        (
            bool(media_search_requested),
            bool(search_requested),
            bool(logo_requested),
            bool(video_requested),
            bool(image_requested),
        )
    )
    if _allow_workflow and task_count >= 2 and not listen_requested:
        tasks: list[dict] = []
        if media_search_requested:
            wants_image = any(word in lowered for word in ("عکس", "تصویر", "image", "photo"))
            wants_video = any(word in lowered for word in ("ویدیو", "ویدئو", "کلیپ", "فیلم", "video", "footage"))
            tasks.append(
                {
                    "intent": "media_search",
                    "steps": [{"tool": "media.search", "label": "جست‌وجوی تصاویر و ویدیوهای مرتبط"}],
                    "media": {
                        "query": subject or text,
                        "type": "all" if wants_image and wants_video else "video" if wants_video else "image",
                    },
                    "requires_media": False,
                }
            )
        if search_requested:
            prefix = re.match(
                r"^(?:لطفا\s+)?(?:در\s+)?(?:اینترنت|web|وب)?\s*"
                r"(?:سرچ|جستجو|جست‌وجو|search)\s*(?:کن)?\s*[:：]?\s*",
                text,
                re.I,
            )
            if prefix:
                query = text[prefix.end():]
                query = re.split(
                    r"\s+(?:و\s+)?(?:بعد|سپس)\s+|\s+(?:یه|یک)\s+(?:ویدیو|ویدئو|لوگو|پوستر|موشن)|[،,؛;]",
                    query,
                    maxsplit=1,
                    flags=re.I,
                )[0]
            else:
                # In «اول درباره‌اش جست‌وجو کن», the query is the subject of
                # the job, not the words that happen to follow the verb.
                query = subject or ""
                if not query:
                    tail = re.search(
                        r"(?:سرچ|جستجو|جست‌وجو|search)\s*(?:کن)?\s*[:：]?\s*(.+?)(?=\s+(?:و\s+)?(?:روش|بعد|سپس|بساز)|$)",
                        text,
                        re.I,
                    )
                    query = tail.group(1) if tail else ""
            query = query.strip(" .،:؛!؟")
            if query in {"یه", "یک", ""}:
                query = subject or ""
            if not query:
                query = subject or re.sub(r"^(?:لطفا\s+)?(?:در\s+)?(?:اینترنت|web|وب)?\s*", "", text, flags=re.I)
            search_plan = build_plan(
                f"در اینترنت سرچ کن {query.strip() or text}",
                _allow_workflow=False,
            )
            tasks.append(search_plan)
        if logo_requested:
            name = logo_name or raw_logo_name or ("پرنده‌فروشی" if "پرنده" in text else "bird shop" if "bird" in lowered else "Simorgh")
            descriptor = logo_descriptor
            logo_plan = build_plan(f"لوگو برای «{name}» بساز", _allow_workflow=False)
            logo_plan["logo"]["name"] = clean_text(name)[:60]
            if descriptor:
                logo_plan["logo"]["slogan"] = descriptor
            elif overlay_text and clean_text(overlay_text) != clean_text(name):
                logo_plan["logo"]["slogan"] = clean_text(overlay_text)
            if any(word in lowered for word in ("پرنده", "bird", "طوطی", "قناری")):
                logo_plan["logo"]["symbol"] = "bird"
            tasks.append(logo_plan)
        if video_requested:
            video_plan = build_plan("یه ویدیو بساز", _allow_workflow=False)
            video_plan["director"].update(
                {
                    "prompt": text,
                    "aspect": aspect or "16:9",
                    "headline": overlay_text,
                    "subject": subject,
                    "music": (
                        {
                            "query": text,
                            "start": start,
                            "end": end,
                            "use_attached": bool(has_media and media_kind == "audio"),
                            "excerpt": start is not None or end is not None,
                        }
                        if music_words
                        else None
                    ),
                }
            )
            tasks.append(video_plan)
        if image_requested:
            image_plan = build_plan("یک پوستر بساز", _allow_workflow=False)
            image_plan["image"].update(
                {
                    "prompt": text,
                    "aspect": aspect or "16:9",
                    "palette": _extract_palette(text),
                    "style": "minimal" if "مینیمال" in text else "geometric" if "هندسی" in text else "neon",
                }
            )
            tasks.append(image_plan)
        if tasks:
            steps = [step for task in tasks for step in task.get("steps", [])]
            names = [task.get("intent", "task") for task in tasks]
            return {
                "intent": "agent_workflow",
                "reply": f"فهمیدم؛ این دستور {len(tasks)} کار دارد. همه را پشت‌سرهم و در همین صفحه انجام می‌دهم.",
                "steps": steps,
                "tasks": tasks,
                "task_types": names,
                "requires_media": any(task.get("requires_media") for task in tasks),
            }

    if any(word in lowered for word in ("کیت برند", "هویت بصری کامل", "برندینگ کامل", "brand kit")):
        brand_name = _extract_quoted(text) or _extract_subject(text) or "Simorgh"
        return _tool_plan(
            "brand.kit",
            "ساخت لوگو، پوستر و اینتروی هماهنگ",
            options={"name": brand_name, "palette": _extract_palette(text)},
            requires_media=False,
            reply=f"برای «{brand_name}» یک کیت برند کامل می‌سازم؛ لوگو، پوستر و اینترو.",
        )

    cutout_requested = any(word in lowered for word in ("cutout", "background remove")) or (
        any(word in lowered for word in ("پس زمینه", "پس‌زمینه", "background"))
        and any(word in lowered for word in ("حذف", "پاک", "بردار", "بدون"))
    )
    if has_media and media_kind == "image" and cutout_requested:
        return _tool_plan("image.cutout", "حذف پس‌زمینه و ساخت PNG شفاف", options={"tolerance": 42})

    if has_media and media_kind == "image" and any(
        word in lowered for word in ("آپ اسکیل", "آپ‌اسکیل", "بزرگ نمایی", "بزرگ‌نمایی", "upscale", "شارپ")
    ):
        scale = 4 if any(word in lowered for word in ("۴ برابر", "4 برابر", "4x", "چهار برابر")) else 2
        return _tool_plan("image.upscale", f"بزرگ‌نمایی {scale}× تصویر", options={"scale": scale})

    if has_media and media_kind in {"video", "image"} and any(
        word in lowered for word in ("همه سایز", "همهٔ سایز", "همه نسبت", "شبکه های اجتماعی", "شبکه‌های اجتماعی", "social pack")
    ):
        return _tool_plan("social.pack", "ساخت نسخه‌های 16:9، 9:16، 1:1 و 4:5")

    if has_media and media_kind == "video" and any(
        word in lowered for word in ("واترمارک", "watermark")
    ) or (
        has_media and media_kind == "video"
        and "لوگو" in lowered
        and any(word in lowered for word in ("گوشه", "روی ویدیو", "درج"))
    ):
        position = "bottom-left" if "چپ" in text else "top-right" if "بالا" in text else "bottom-right"
        return _tool_plan(
            "video.watermark",
            "درج آخرین تصویر/لوگو روی ویدیو",
            options={"position": position, "opacity": 0.78},
        )

    if has_media and media_kind == "video" and any(
        word in lowered for word in ("برعکس", "معکوس", "reverse")
    ):
        return _tool_plan("video.reverse", "معکوس‌کردن تصویر و صدا")

    if has_media and media_kind == "video" and any(word in lowered for word in ("فریز", "freeze", "توقف فریم")):
        seconds_match = re.search(r"(\d+(?:[.,]\d+)?)\s*ثانیه", normalize_digits(text))
        seconds = _number(seconds_match.group(1)) if seconds_match else 2.0
        return _tool_plan("video.freeze", "ثابت‌کردن فریم پایانی", options={"seconds": seconds})

    if has_media and media_kind == "audio" and any(
        word in lowered for word in ("نویز", "denoise", "parasite", "پارازیت")
    ):
        return _tool_plan("audio.denoise", "کاهش نویز و پارازیت صدا")

    if has_media and media_kind == "audio" and any(
        word in lowered for word in ("نرمال", "normalize", "بلندی صدا", "یکسان سازی")
    ):
        return _tool_plan("audio.normalize", "نرمالایز بلندی صدا")

    if "srt" in lowered and build_words:
        srt_text = _extract_after_label(text, ("متن", "زیرنویس")) or _extract_quoted(text) or overlay_text
        if srt_text:
            srt_text = re.sub(r"\s*(?:بساز|درست کن)\s*$", "", srt_text).strip()
            duration_match = re.search(r"(\d+(?:[.,]\d+)?)\s*ثانیه", normalize_digits(text))
            srt_duration = _number(duration_match.group(1)) if duration_match else 30.0
            return _tool_plan(
                "caption.srt",
                "ساخت فایل زیرنویس زمان‌بندی‌شده",
                options={"text": srt_text, "duration": srt_duration},
                requires_media=False,
            )
        return {
            "intent": "chat",
            "reply": "برای ساخت SRT متن را بعد از «متن:» بنویس؛ مثلاً: «از این متن یک SRT بساز. متن: سلام||خداحافظ»",
            "steps": [],
            "requires_media": False,
            "needs_clarification": True,
        }

    if any(word in lowered for word in ("zip", "زیپ", "بسته بندی", "بسته‌بندی")):
        return _tool_plan(
            "project.bundle",
            "بسته‌بندی فایل‌ها و Manifest در ZIP",
            requires_media=False,
        )

    if director_requested:
        duration_match = re.search(r"(\d+(?:[.,]\d+)?)\s*(?:ثانیه|s)\b", normalize_digits(text), re.I)
        total_duration = _number(duration_match.group(1)) if duration_match else None
        music_request = None
        if music_words:
            music_request = {
                "query": text,
                "start": start,
                "end": end,
                "use_attached": bool(has_media and media_kind == "audio"),
                "excerpt": start is not None or end is not None,
            }
        steps = [
            {"tool": "research.search", "label": "جست‌وجوی موضوع و جمع‌آوری اطلاعات"},
            {"tool": "research.assets", "label": "یافتن تصاویر و ویدیوهای مرتبط"},
            {"tool": "director.storyboard", "label": "طراحی روایت و صحنه‌های متناسب با موضوع"},
            {"tool": "motion.scenes", "label": "موشن، ترکیب‌بندی و ترانزیشن"},
            {
                "tool": "music.generate",
                "label": (
                    "برش بازهٔ درخواستی از موسیقی"
                    if music_request and music_request.get("excerpt")
                    else "انتخاب یا ساخت موسیقی متناسب"
                ),
            },
            {"tool": "ffmpeg.encode", "label": "رندر نهایی و ساخت کاور"},
        ]
        return {
            "intent": "direct_video",
            "reply": "اول موضوع را جست‌وجو و منابع متنی و تصویری جمع می‌کنم؛ بعد بر اساس همان داده‌ها یک ویدیوی اختصاصی می‌سازم و داخل همین پیام تحویل می‌دهم.",
            "steps": steps,
            "director": {
                "prompt": text,
                "aspect": aspect or "16:9",
                "total_duration": total_duration,
                "sound": not mute,
                "headline": overlay_text,
                "subject": subject,
                "music": music_request,
            },
            "requires_media": False,
        }

    if logo_requested:
        logo_name = logo_name or raw_logo_name or "Simorgh"
        slogan_match = re.search(r"(?:شعار|slogan)\s*[:：]?\s*(.+?)(?:\s+بساز|\s+درست کن|$)", text, re.I)
        slogan = slogan_match.group(1).strip() if slogan_match else logo_descriptor
        if not slogan and overlay_text and clean_text(overlay_text) != clean_text(logo_name):
            slogan = _business_descriptor(text, overlay_text) or ""
        if any(word in lowered for word in ("پرنده", "bird", "طوطی", "قناری")):
            symbol = "bird"
        elif any(word in lowered for word in ("گل", "طبیعت", "leaf", "nature")):
            symbol = "leaf"
        elif any(word in lowered for word in ("قلب", "heart", "عشق")):
            symbol = "heart"
        elif any(word in lowered for word in ("کد", "code", "تکنولوژی")):
            symbol = "code"
        elif any(word in lowered for word in ("ویدیو", "play")):
            symbol = "play"
        elif any(word in lowered for word in ("موج", "wave", "موسیقی")):
            symbol = "wave"
        else:
            symbol = "spark"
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

    if media_search_requested:
        prefix = re.match(
            r"^(?:لطفا\s+)?(?:در\s+)?(?:اینترنت|web|وب)?\s*"
            r"(?:سرچ|جستجو|جست‌وجو|search|find|پیدا\s*کن)\s*(?:کن)?\s*[:：]?\s*",
            text,
            re.I,
        )
        raw_query = text[prefix.end():] if prefix else text
        query = re.sub(
            r"\b(?:سرچ|جستجو|جست‌وجو|search|find|show|پیدا\s*کن|"
            r"عکس(?:‌ها)?|تصویر(?:ها)?|تصاویر|ویدیو(?:ها)?|ویدئو(?:ها)?|کلیپ(?:‌ها)?|فیلم(?:‌ها)?|"
            r"images?|photos?|videos?|footage|از|برای|در|درباره|of|about|and|و|the|a|an|relevant|مناسب)\b",
            " ",
            raw_query,
            flags=re.I,
        )
        query = re.sub(r"\s+", " ", query).strip(" .،,:؛;!؟?\"'«»") or (subject or text)
        wants_image = any(word in lowered for word in ("عکس", "تصویر", "image", "photo"))
        wants_video = any(word in lowered for word in ("ویدیو", "ویدئو", "کلیپ", "فیلم", "video", "footage"))
        media_type = "all" if wants_image and wants_video else "video" if wants_video else "image"
        return {
            "intent": "media_search",
            "reply": "در API رسانه جست‌وجو می‌کنم و فقط نتایج مرتبطِ قابل دانلود را نشان می‌دهم؛ نه یک تصویر پیش‌فرض نامرتبط.",
            "steps": [
                {"tool": "media.search", "label": "جست‌وجوی API تصاویر و ویدیوهای مرتبط"},
                {"tool": "media.download", "label": "آماده‌سازی پیش‌نمایش و دانلود نتایج"},
            ],
            "media": {"query": query, "type": media_type},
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
        title = _extract_quoted(text) or "سیمرغ"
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
        motion_title = title or "سیمرغ"
        motion_subtitle = subtitle_text or ""
        motion_duration = _extract_duration(text, 4.0)
        return {
            "intent": "create_motion",
            "reply": f"اول موضوع را جست‌وجو می‌کنم؛ بعد یک موشن اختصاصی {motion_duration:g} ثانیه‌ای با عنوان «{motion_title}» می‌سازم و همین‌جا نشان می‌دهم.",
            "steps": [
                {"tool": "google.search", "label": "جست‌وجوی موضوع و منابع بصری"},
                {"tool": "motion.render", "label": "طراحی صحنه و تایپوگرافی متحرک"},
                {"tool": "ffmpeg.encode", "label": "رندر MP4 و ساخت موسیقی"},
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
    if grade_preset:
        edit_options["grade"] = grade_preset
    if denoise:
        edit_options["denoise"] = True
    if normalize_audio:
        edit_options["normalize"] = True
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
        if grade_preset:
            labels.append(f"رنگ‌بندی {grade_preset}")
        if denoise:
            labels.append("کاهش نویز")
        if normalize_audio:
            labels.append("نرمالایز صدا")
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
