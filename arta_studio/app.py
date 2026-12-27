from __future__ import annotations

import ast
import mimetypes
import os
import re
import shutil
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Iterator

from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import APP_NAME, APP_NAME_FA, __version__
from .agent import build_plan
from .agent_bridge import bridge
from .config import (
    ALLOWED_MEDIA_EXTENSIONS,
    DATA_DIR,
    FONT_DIR,
    MAX_UPLOAD_BYTES,
    MAX_VIDEO_SECONDS,
    MUSIC_DIR,
    OUTPUT_DIR,
    REPO_DIR,
    STATIC_DIR,
    UPLOAD_DIR,
    ensure_data_dirs,
)
from .jobs import FileRegistry, JobManager
from .media import ffmpeg_version, probe_media
from .motion import create_motion_video
from .music_synth import seed_music_library
from .search_service import search_music, search_provider_status

ensure_data_dirs()
files = FileRegistry()
jobs = JobManager()
jobs.registry = files  # type: ignore[attr-defined]


def _bridge_should_handle() -> bool:
    mode = str(os.environ.get("ARTA_BRIDGE_MODE", "off")).strip().lower()
    if mode in {"0", "off", "false", "no"}:
        return False
    if mode in {"1", "on", "true", "yes", "force"}:
        return True
    return bridge.is_online()


def _bridge_authorized(request: Request) -> None:
    if not bridge.valid_key(request.headers.get("x-arta-agent-key")):
        raise HTTPException(status_code=403, detail="دسترسی Agent Bridge معتبر نیست.")


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Create a demo clip and an original music library on a fresh install."""
    if not any(item.get("source") == "demo" for item in files.list(100)):
        demo_path = OUTPUT_DIR / "simorgh-demo.mp4"
        if not demo_path.exists():
            create_motion_video(
                demo_path,
                title="سیمرغ",
                subtitle="برای تست، یک دستور بده.",
                aspect="16:9",
                duration=6,
                palette="violet",
                sound=True,
            )
        files.add(demo_path, name="Simorgh-demo.mp4", kind="video", source="demo")
    known_paths = {record["path"] for record in files.records()}
    for item in seed_music_library(MUSIC_DIR):
        if item["path"] not in known_paths:
            files.add(Path(item["path"]), name=f"Simorgh-{item['mood']}.wav", kind="audio", source="music-library")
    yield


app = FastAPI(
    title=f"{APP_NAME} API",
    version=__version__,
    description="Local tool-using creative agent for video, motion graphics and code workspaces.",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
app.mount("/fonts", StaticFiles(directory=FONT_DIR), name="fonts")


class CommandRequest(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    file_id: str | None = None
    subtitle_file_id: str | None = None
    agent_mode: bool = False
    display_mode: str = Field(default="technical", pattern=r"^(clean|technical)$")


FAST_OPTION_LINES = "\n".join([
    "• گفت‌وگو، نوشتن، ترجمه و خلاصه‌سازی",
    "• پژوهش وب و گردآوری منابع",
    "• ساخت تصویر، لوگو، ویدیو، صدا و موسیقی",
    "• برنامه‌نویسی، اجرای کد و ساخت پروژه",
    "• ساخت اپلیکیشن با پیش‌نمایش و خروجی ZIP",
    "• تحلیل داده، Excel، PDF، Word و PowerPoint",
    "• ویرایش ویدیو، زیرنویس و خروجی شبکه‌های اجتماعی",
])


def _fast_number(value: str) -> str:
    return value.translate(str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹"))


def _safe_arithmetic(expression: str) -> float | None:
    if len(expression) > 100 or not re.fullmatch(r"[0-9+\-*/().\s]+", expression):
        return None
    try:
        tree = ast.parse(expression, mode="eval")
    except SyntaxError:
        return None

    def evaluate(node: ast.AST) -> float:
        if isinstance(node, ast.Expression):
            return evaluate(node.body)
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
            return float(node.value)
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub)):
            value = evaluate(node.operand)
            return value if isinstance(node.op, ast.UAdd) else -value
        if isinstance(node, ast.BinOp) and isinstance(node.op, (ast.Add, ast.Sub, ast.Mult, ast.Div)):
            left, right = evaluate(node.left), evaluate(node.right)
            if isinstance(node.op, ast.Add):
                return left + right
            if isinstance(node.op, ast.Sub):
                return left - right
            if isinstance(node.op, ast.Mult):
                return left * right
            if abs(right) < 1e-15:
                raise ValueError("division by zero")
            return left / right
        raise ValueError("unsupported expression")

    try:
        result = evaluate(tree)
    except (ValueError, TypeError, OverflowError):
        return None
    return result if result == result and abs(result) != float("inf") else None


def fast_local_answer(message: str) -> str | None:
    """Deterministic answers for short requests; never calls an external model."""
    original = message.strip()
    if not original or len(original) > 500:
        return None
    normalized = original.replace("\u200c", " ").replace("ي", "ی").replace("ك", "ک")
    normalized = re.sub(r"[\u064b-\u065f\u0670]", "", normalized)
    normalized = re.sub(r"\s+", " ", normalized).strip().lower()
    # Small talk is short and unambiguous; punctuation and half-spaces should
    # not force it through the slow agent path.
    smalltalk = re.sub(r"[^\w\s]", " ", normalized)
    smalltalk = re.sub(r"\s+", " ", smalltalk).strip()
    compact = smalltalk.replace(" ", "")
    greetings = (
        "سلام", "سلام علیکم", "سلامعلیکم", "درود", "درود بر تو", "وقت بخیر",
        "صبح بخیر", "عصر بخیر", "شب بخیر", "hello", "hi", "hey",
        "good morning", "good evening",
    )
    if smalltalk in greetings or compact in {"سلامعلیکم", "hello", "hi", "hey"}:
        return "سلام! من سیمرغم. چطور می‌تونم کمکت کنم؟"
    wellbeing = r"(?:چطور(?:ی|ید)?|چطوری|خوبی|خوبین|چطوره|حالت(?:ون)? (?:چطوره|چطوری|خوبه)|how are you|how are you doing|how is it going)"
    greeting_prefix = r"(?:(?:سلام|سلام علیکم|درود|وقت بخیر|hello|hi|hey)\s+)?"
    if re.fullmatch(rf"{greeting_prefix}{wellbeing}", smalltalk):
        return "خوبم، ممنون! آماده‌ام برای گفت‌وگو، پاسخ سریع و انجام کار با ابزارها. تو چطوری؟"
    intro_patterns = (
        r"(?:از\s+)?(?:خودت|خودتون|خودتو)(?:\s+رو)?\s*.{0,30}(?:بگو|بگین|معرفی|کی هستی|کیستی|چیستی|چی هستی)",
        r"(?:سیمرغ|تو)\s*.{0,28}(?:معرفی|کی هستی|کیستی|چیستی|چیه|چی هستی|who are you|introduce yourself|about you)",
        r"(?:معرفی(?: خود)?|درباره\s+خودت|about you|who are you|introduce yourself|کی هستی|کیستی|چیستی)",
    )
    if any(re.fullmatch(pattern, smalltalk) for pattern in intro_patterns):
        return f"من سیمرغم؛ دستیار هوشمند فارسی برای پاسخ، پژوهش و انجام کار با ابزارهای واقعی.\n\n{FAST_OPTION_LINES}\n\nکافیه بگی چی لازم داری؛ مراحل واقعی اجرا و فایل خروجی همین‌جا نمایش داده می‌شود."
    option_patterns = (
        r"(?:راهنما|help|menu|options|tools|ابزارها|امکانات|قابلیت(?:ها|ات)?|گزینه(?:ها|‌ها)?|what can you do)",
        r"چه\s*کار(?:هایی|ها|ی)?\s*(?:بلدی|می\s*(?:تونی|توانی)|می\s*کنم)|چکار\s*(?:بلدی|می\s*(?:تونی|توانی)|می\s*کنم)|چی\s*بلدی",
        r"(?:چه|کدام|چیا)\s+(?:ابزار|ابزارها|ابزارهایی|امکانات|قابلیت|قابلیت‌ها|گزینه|گزینه‌ها)\s*(?:داری|دارید|هست|هستند|می\s*(?:تونی|توانی)|بلدی)?",
        r"(?:فهرست|لیست|همه|تمامی)\s+(?:گزینه|ابزار|قابلیت|امکانات)",
    )
    if any(re.fullmatch(pattern, smalltalk) for pattern in option_patterns):
        return f"گزینه‌های سیمرغ:\n{FAST_OPTION_LINES}\n\nاز دکمهٔ «ابزارها» کنار کادر پیام هم می‌توانی مستقیماً یکی را انتخاب کنی."

    candidate = normalized.translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789"))
    candidate = candidate.replace("×", "*").replace("x", "*").replace("X", "*").replace("÷", "/").replace("،", "")
    candidate = candidate.replace("＝", "=").replace("=", "")
    candidate = re.sub(r"^(?:لطفا\s+)?(?:محاسبه(?:\s+کن)?|حساب\s*کن|حاصل|چقدر\s*(?:می\s*)?شود|چند\s*(?:می\s*)?شود|what is|calculate|compute|how much is)\s*", "", candidate)
    candidate = re.sub(r"(?:ضرب\s*در|ضربدر)", "*", candidate)
    candidate = re.sub(r"(?:تقسیم\s*بر|تقسیم)", "/", candidate)
    candidate = re.sub(r"(?:به\s*علاوه|بعلاوه|به\s*اضافه)", "+", candidate)
    candidate = re.sub(r"(?:منهای|منها)", "-", candidate)
    candidate = re.sub(r"[؟?]+$", "", candidate)
    candidate = re.sub(
        r"(?:\s*(?:برابر\s*(?:است|می\s*شود|میشه)?|می\s*شود|میشه|چند|چقدر))+\s*$",
        "",
        candidate,
    ).strip()
    candidate = re.sub(r"[؟?]+$", "", candidate).strip()
    if not candidate or not re.search(r"\d", candidate) or not re.search(r"[+\-*/]", candidate):
        return None
    result = _safe_arithmetic(candidate)
    if result is None:
        return None
    rounded = round(result, 10)
    plain = f"{rounded:.10f}".rstrip("0").rstrip(".") or "0"
    if plain == "-0":
        plain = "0"
    return f"{_fast_number(candidate)} = {_fast_number(plain)}"


class BridgeResponse(BaseModel):
    answer: str = Field(min_length=1, max_length=30000)
    result: dict = Field(default_factory=dict)


class MotionRequest(BaseModel):
    title: str = Field(default="سیمرغ", min_length=1, max_length=160)
    subtitle: str = Field(default="", max_length=300)
    aspect: str = Field(default="16:9", pattern=r"^(16:9|9:16|1:1|4:5)$")
    duration: float = Field(default=4.0, ge=2.0, le=12.0)
    palette: str = Field(default="violet", pattern=r"^(violet|ocean|sunset|gold)$")
    sound: bool = True


class DirectorRequest(BaseModel):
    prompt: str = Field(min_length=2, max_length=2000)
    aspect: str = Field(default="16:9", pattern=r"^(16:9|9:16|1:1|4:5)$")
    total_duration: float | None = Field(default=None, ge=2.0, le=45.0)
    sound: bool = True
    headline: str | None = Field(default=None, max_length=120)
    subject: str | None = Field(default=None, max_length=120)
    music_file_id: str | None = None


class ImageRequest(BaseModel):
    prompt: str = Field(min_length=2, max_length=1000)
    aspect: str = Field(default="16:9", pattern=r"^(16:9|9:16|1:1|4:5)$")
    palette: str = Field(default="violet", pattern=r"^(violet|ocean|sunset|gold)$")
    style: str = Field(default="neon", pattern=r"^(neon|minimal|geometric)$")
    count: int = Field(default=2, ge=1, le=3)


class LogoRequest(BaseModel):
    name: str = Field(default="Simorgh", min_length=1, max_length=60)
    slogan: str = Field(default="", max_length=90)
    palette: str = Field(default="violet", pattern=r"^(violet|ocean|sunset|gold)$")
    symbol: str = Field(default="spark", pattern=r"^(spark|play|code|wave|hex)$")


class SearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=500)
    type: str = Field(default="web", pattern=r"^(web|music)$")


class MediaSearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=300)
    type: str = Field(default="image", pattern=r"^(image|video|all)$")


class MediaDownloadRequest(BaseModel):
    url: str = Field(min_length=12, max_length=3000)
    media_type: str = Field(default="image", pattern=r"^(image|video)$")
    title: str = Field(default="", max_length=180)


class MusicAddRequest(BaseModel):
    file_id: str = Field(min_length=8)
    query: str = Field(default="پرانرژی", min_length=1, max_length=500)
    music_id: str | None = None


class MusicUrlRequest(BaseModel):
    file_id: str = Field(min_length=8)
    url: str = Field(min_length=12, max_length=2000)
    title: str = Field(default="Online audio", max_length=200) 


class MusicGenerateRequest(BaseModel):
    mood: str = Field(default="energy", pattern=r"^(energy|calm|epic|ambient)$")
    duration: float = Field(default=30.0, ge=4.0, le=90.0)


class ToolRunRequest(BaseModel):
    tool: str = Field(min_length=3, max_length=80)
    file_id: str | None = None
    file_ids: list[str] = Field(default_factory=list, max_length=30)
    watermark_id: str | None = None
    options: dict = Field(default_factory=dict)


class AudioAnalyzeRequest(BaseModel):
    file_id: str = Field(min_length=8)


class GithubRequest(BaseModel):
    url: str = Field(min_length=12, max_length=500)


def _kind_for(path: Path) -> str:
    suffix = path.suffix.lower()
    if suffix in {".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v"}:
        return "video"
    if suffix in {".mp3", ".wav", ".m4a", ".aac", ".ogg"}:
        return "audio"
    if suffix in {".jpg", ".jpeg", ".png", ".webp", ".gif"}:
        return "image"
    if suffix == ".srt":
        return "subtitle"
    return "other"


def _validate_github_url(url: str) -> str:
    url = url.strip()
    if not re.fullmatch(r"https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+(?:\.git)?/?", url):
        raise HTTPException(status_code=400, detail="فقط URL مستقیم یک مخزن github.com پذیرفته می‌شود.")
    return url.rstrip("/")


def _file_or_404(file_id: str) -> dict:
    record = files.get(file_id)
    if not record:
        raise HTTPException(status_code=404, detail="فایل پیدا نشد یا حذف شده است.")
    return record


@app.get("/", response_class=HTMLResponse)
async def index() -> HTMLResponse:
    return HTMLResponse((STATIC_DIR / "index.html").read_text(encoding="utf-8"))


@app.get("/api/health")
async def health() -> dict:
    from .brain import brain_status
    from .stock_media import provider_status as media_provider_status

    return {
        "ok": True,
        "app": APP_NAME,
        "app_fa": APP_NAME_FA,
        "version": __version__,
        "ffmpeg": ffmpeg_version(),
        "data_dir": str(DATA_DIR),
        "speech": "browser-web-speech",
        "search": search_provider_status(),
        "brain": brain_status(),
        "agent_bridge": bridge.status(),
        "media_search": media_provider_status(),
        "director": True,
    }


@app.get("/api/tools")
async def tools() -> dict:
    items = [
            {
                "id": "google.search",
                "name": "Google Research",
                "category": "Research",
                "status": "active" if search_provider_status()["provider"] == "google" else "needs_api_key",
                "description": "جست‌وجوی اطلاعات، تصاویر و ویدیوهای مرجع پیش از کارگردانی؛ با GOOGLE_API_KEY و GOOGLE_CSE_ID فعال می‌شود.",
                "example": "برای ساخت هر ویدیو، موضوع را جست‌وجو کن",
            },
            {
                "id": "media.search",
                "name": "Stock Image & Video Search",
                "category": "Research",
                "status": "active" if (__import__("arta_studio.stock_media", fromlist=["provider_status"]).provider_status().get("video_search")) else "needs_api_key",
                "description": "جست‌وجوی واقعی تصویر و ویدیو در Pexels/Pixabay یا منابع آزاد؛ نتایج مرتبط با دانلود مستقیم.",
                "example": "عکس و ویدیو از اقیانوس پیدا کن",
            },
            {
                "id": "research.assets",
                "name": "Reference Asset Collector",
                "category": "Research",
                "status": "active",
                "description": "گردآوری منابع متنی، تصاویر و ویدیوهای مرجع و استفاده از آن‌ها در صحنه‌ها.",
            },
            {
                "id": "director.auto",
                "name": "Autonomous Video Director",
                "category": "Director",
                "status": "active",
                "description": "تبدیل یک ایده به استوری‌بورد، چند صحنهٔ متحرک، ترانزیشن، موسیقی و خروجی MP4.",
            },
            {
                "id": "video.grade",
                "name": "Color Grading",
                "category": "Color",
                "status": "active",
                "description": "پنج Look سینمایی، گرم، سرد، نوآر و شاد روی ویدیو.",
                "example": "به این ویدیو رنگ سینمایی بده",
            },
            {
                "id": "video.freeze",
                "name": "Freeze Frame",
                "category": "Video",
                "status": "active",
                "description": "ثابت‌کردن فریم پایانی برای تاکید یا پایان‌بندی.",
                "example": "آخر ویدیو را ۲ ثانیه فریز کن",
            },
            {
                "id": "video.reverse",
                "name": "Reverse Video",
                "category": "Video",
                "status": "active",
                "description": "معکوس‌کردن هم‌زمان تصویر و صدا در کلیپ‌های کوتاه.",
                "example": "این کلیپ را برعکس کن",
            },
            {
                "id": "audio.denoise",
                "name": "Audio Denoise",
                "category": "Audio",
                "status": "active",
                "description": "کاهش نویز و محدودکردن فرکانس‌های مزاحم گفتار.",
                "example": "نویز صدای این ویدیو را کم کن",
            },
            {
                "id": "audio.normalize",
                "name": "Loudness Normalize",
                "category": "Audio",
                "status": "active",
                "description": "یکسان‌سازی بلندی صدا با استاندارد -14 LUFS.",
                "example": "بلندی صدای این ویدیو را نرمال کن",
            },
            {
                "id": "video.watermark",
                "name": "Watermark Studio",
                "category": "Video",
                "status": "active",
                "description": "قرار دادن لوگو یا تصویر روی ویدیو با کنترل موقعیت و شفافیت.",
                "example": "این لوگو را گوشهٔ ویدیو بگذار",
            },
            {
                "id": "image.cutout",
                "name": "Background Cutout",
                "category": "Design",
                "status": "active",
                "description": "حذف پس‌زمینهٔ یکدست و خروجی PNG شفاف؛ مناسب محصول و لوگو.",
                "example": "پس‌زمینهٔ این تصویر را حذف کن",
            },
            {
                "id": "image.upscale",
                "name": "Image Upscaler",
                "category": "Design",
                "status": "active",
                "description": "بزرگ‌نمایی ۲× یا ۴× با Lanczos و شارپنینگ ملایم.",
                "example": "این تصویر را دو برابر شارپ کن",
            },
            {
                "id": "caption.srt",
                "name": "SRT Composer",
                "category": "Caption",
                "status": "active",
                "description": "تبدیل متن یا جمله‌های جداشده به فایل زیرنویس زمان‌بندی‌شده.",
                "example": "از این متن SRT بساز. متن: سلام||خداحافظ",
            },
            {
                "id": "brand.kit",
                "name": "Brand Kit",
                "category": "Brand",
                "status": "active",
                "description": "ساخت هم‌زمان لوگو، قفل‌بندی، پوستر و ویدیوی اینترو برای برند.",
                "example": "برای برند «سیمرغ» کیت برند کامل بساز",
            },
            {
                "id": "social.pack",
                "name": "Social Pack",
                "category": "Social",
                "status": "active",
                "description": "خروجی هم‌زمان 16:9، 9:16، 1:1 و 4:5 از یک ویدیو یا تصویر.",
                "example": "از این ویدیو خروجی همهٔ شبکه‌های اجتماعی بگیر",
            },
            {
                "id": "project.bundle",
                "name": "Project Bundle",
                "category": "Package",
                "status": "active",
                "description": "بسته‌بندی خروجی‌ها و Manifest پروژه در یک فایل ZIP.",
                "example": "از خروجی‌های پروژه یک فایل ZIP بساز",
            },
            {
                "id": "agent.planner",
                "name": "مغز برنامه‌ریز سیمرغ",
                "category": "Agent",
                "status": "active" if (__import__("arta_studio.brain", fromlist=["brain_status"]).brain_status().get("configured")) else "local",
                "description": "اتصال اختیاری به OpenAI/OpenRouter/Gemini/GitHub Models برای فهم موضوع و کارگردانی؛ مسیر قطعی محلی همیشه فعال است.",
            },
            {
                "id": "video.edit",
                "name": "FFmpeg Video Engine",
                "category": "Video",
                "status": "active",
                "description": "برش، نسبت تصویر، سرعت، صدا، چرخش، محوشدن، فشرده‌سازی، زیرنویس و عنوان.",
            },
            {
                "id": "audio.silence",
                "name": "Silence Detector",
                "category": "Audio",
                "status": "active",
                "description": "تشخیص بازه‌های سکوت و اتصال بخش‌های دارای صدا.",
            },
            {
                "id": "motion.render",
                "name": "Simorgh Motion Renderer",
                "category": "Motion",
                "status": "active",
                "description": "تایپوگرافی متحرک فارسی، ذرات، گرید، گرادیان و موسیقی متنی داخلی.",
            },
            {
                "id": "speech.browser",
                "name": "Browser Speech",
                "category": "Voice",
                "status": "browser",
                "description": "تبدیل گفتار فارسی به دستور با Web Speech API در Chrome/Edge؛ بدون آپلود صدا به Simorgh.",
            },
            {
                "id": "audio.listen",
                "name": "Audio Listening & Analysis",
                "category": "Audio",
                "status": "active",
                "description": "شنیدن سیگنال و اندازه‌گیری بلندی، سکوت، طیف، BPM و شکل موج.",
            },
            {
                "id": "music.search",
                "name": "Music Search & Mix",
                "category": "Music",
                "status": "active",
                "description": "جست‌وجوی کتابخانهٔ اورجینال/آپلودی، ساخت موسیقی و میکس با ویدیو.",
            },
            {
                "id": "search.web",
                "name": "Web Search Adapter",
                "category": "Search",
                "status": "active" if search_provider_status()["configured"] else "local",
                "description": search_provider_status().get("note", "جست‌وجوی وب با موتور پیکربندی‌شده؛ جست‌وجوی GitHub همیشه فعال است."),
            },
            {
                "id": "image.generate",
                "name": "Image & Poster Generator",
                "category": "Design",
                "status": "active",
                "description": "تولید آفلاین پوستر، کاور و ترکیب‌بندی گرافیکی در اندازه‌های مختلف.",
            },
            {
                "id": "logo.generate",
                "name": "Logo Generator",
                "category": "Design",
                "status": "active",
                "description": "طراحی نشان هندسی، لوگوی افقی، SVG و PNG شفاف.",
            },
            {
                "id": "github.import",
                "name": "GitHub Workspace",
                "category": "Code",
                "status": "active",
                "description": "دریافت مخزن با git clone کم‌عمق و بررسی ساختار؛ اجرا و نصب خودکار غیرفعال است.",
            },
            {
                "id": "remotion.adapter",
                "name": "Remotion Adapter",
                "category": "Motion",
                "status": "available" if shutil.which("node") else "missing",
                "description": "Node.js شناسایی شد؛ اتصال پروژه‌های Remotion در فاز بعد از طریق Worker ایزوله.",
            },
            {
                "id": "blender.adapter",
                "name": "Blender Adapter",
                "category": "3D",
                "status": "available" if shutil.which("blender") else "not_installed",
                "description": "در صورت نصب Blender، امکان اجرای اسکریپت‌های تأییدشده از طریق صف Job اضافه می‌شود.",
            },
        ]
    input_kinds = {
        "video.grade": "video",
        "video.freeze": "video",
        "video.reverse": "video",
        "video.watermark": "video",
        "video.edit": "video_or_image",
        "audio.denoise": "audio_or_video",
        "audio.normalize": "audio_or_video",
        "audio.silence": "audio_or_video",
        "audio.listen": "audio_or_video",
        "image.cutout": "image",
        "image.upscale": "image",
        "social.pack": "video_or_image",
    }
    for item in items:
        item["input"] = input_kinds.get(item["id"], "none")
    return {"tools": items}


@app.post("/api/upload")
async def upload(file: UploadFile = File(...)) -> dict:
    original_name = Path(file.filename or "upload.bin").name
    suffix = Path(original_name).suffix.lower()
    if suffix not in ALLOWED_MEDIA_EXTENSIONS:
        raise HTTPException(status_code=400, detail=f"پسوند {suffix or 'نامشخص'} پشتیبانی نمی‌شود.")
    destination = UPLOAD_DIR / f"{uuid.uuid4().hex}{suffix}"
    size = 0
    try:
        with destination.open("wb") as handle:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                size += len(chunk)
                if size > MAX_UPLOAD_BYTES:
                    raise HTTPException(status_code=413, detail="حجم فایل از سقف مجاز بیشتر است.")
                handle.write(chunk)
    except HTTPException:
        destination.unlink(missing_ok=True)
        raise
    finally:
        await file.close()
    if size == 0:
        destination.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="فایل خالی است.")
    kind = _kind_for(destination)
    media = probe_media(destination) if kind in {"video", "audio", "image"} else {}
    if kind in {"video", "audio", "image"} and not media.get("valid"):
        destination.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="فایل رسانه‌ای معتبر تشخیص داده نشد.")
    if kind == "video" and float(media.get("duration") or 0) > MAX_VIDEO_SECONDS:
        destination.unlink(missing_ok=True)
        raise HTTPException(status_code=413, detail="مدت ویدیو از سقف مجاز این محیط بیشتر است.")
    record = files.add(destination, name=original_name, kind=kind, source="upload")
    return {"file": record, "media": media}


@app.get("/api/files")
async def list_files(limit: int = 50) -> dict:
    return {"files": files.list(max(1, min(limit, 100)))}


@app.delete("/api/files/{file_id}")
async def delete_file(file_id: str) -> dict:
    if not files.delete(file_id):
        raise HTTPException(status_code=404, detail="فایل پیدا نشد.")
    return {"ok": True}


def _range_response(path: Path, request: Request) -> Response:
    size = path.stat().st_size
    media_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    range_header = request.headers.get("range")
    common_headers = {
        "Accept-Ranges": "bytes",
        "Content-Disposition": f'inline; filename="{path.name}"',
        "Cache-Control": "private, max-age=3600",
    }
    if not range_header:
        return FileResponse(path, media_type=media_type, headers=common_headers)
    match = re.fullmatch(r"bytes=(\d*)-(\d*)", range_header.strip())
    if not match:
        return FileResponse(path, media_type=media_type, headers=common_headers)
    start_text, end_text = match.groups()
    if start_text:
        start = int(start_text)
        end = min(int(end_text) if end_text else size - 1, size - 1)
    else:
        suffix_length = min(int(end_text or 0), size)
        start = max(0, size - suffix_length)
        end = size - 1
    if start >= size or end < start:
        return Response(status_code=416, headers={"Content-Range": f"bytes */{size}"})
    length = end - start + 1

    def iterator() -> Iterator[bytes]:
        with path.open("rb") as handle:
            handle.seek(start)
            remaining = length
            while remaining > 0:
                chunk = handle.read(min(1024 * 1024, remaining))
                if not chunk:
                    break
                remaining -= len(chunk)
                yield chunk

    return StreamingResponse(
        iterator(),
        status_code=206,
        media_type=media_type,
        headers={
            **common_headers,
            "Content-Range": f"bytes {start}-{end}/{size}",
            "Content-Length": str(length),
        },
    )


@app.get("/api/files/{file_id}")
async def get_file(file_id: str, request: Request) -> Response:
    record = _file_or_404(file_id)
    return _range_response(Path(record["path"]), request)


@app.get("/api/agent-bridge/status")
async def agent_bridge_status() -> dict:
    return bridge.status()


@app.post("/api/agent-bridge/heartbeat")
async def agent_bridge_heartbeat(request: Request) -> dict:
    _bridge_authorized(request)
    return bridge.heartbeat()


@app.get("/api/agent-bridge/inbox")
async def agent_bridge_inbox(request: Request) -> dict:
    _bridge_authorized(request)
    return {"requests": bridge.inbox()}


@app.get("/api/agent-bridge/requests/{request_id}")
async def agent_bridge_request(request_id: str, request: Request) -> dict:
    _bridge_authorized(request)
    item = bridge.get(request_id)
    if not item:
        raise HTTPException(status_code=404, detail="درخواست پیدا نشد.")
    return {"request": item}


@app.post("/api/agent-bridge/requests/{request_id}/claim")
async def agent_bridge_claim(request_id: str, request: Request) -> dict:
    _bridge_authorized(request)
    try:
        return {"request": bridge.claim(request_id)}
    except KeyError:
        raise HTTPException(status_code=404, detail="درخواست پیدا نشد.")


@app.post("/api/agent-bridge/requests/{request_id}/progress")
async def agent_bridge_progress(request_id: str, request: Request, payload: dict) -> dict:
    _bridge_authorized(request)
    try:
        item = bridge.record_progress(request_id, payload)
    except KeyError:
        raise HTTPException(status_code=404, detail="درخواست پیدا نشد.")
    return {"request": item}


@app.post("/api/agent-bridge/requests/{request_id}/respond")
async def agent_bridge_respond(
    request_id: str,
    request: Request,
    payload: BridgeResponse,
) -> dict:
    _bridge_authorized(request)
    try:
        item = bridge.respond(request_id, payload.answer, payload.result)
    except KeyError:
        raise HTTPException(status_code=404, detail="درخواست پیدا نشد.")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"request": item}


@app.post("/api/agent/command")
async def agent_command(payload: CommandRequest) -> dict:
    # Clean mode is the product's "100% Arena" contract: it must not silently
    # fall back to the local planner or the direct Worker fast lane.
    if payload.agent_mode or payload.display_mode == "clean":
        media_record = files.get(payload.file_id) if payload.file_id else None
        plan = {
            "intent": "arena_agent",
            "reply": "انجام کار را کامل به آرنا سپردم؛ فقط مرحلهٔ اصلی و خروجی نهایی را اینجا می‌بینی.",
            "steps": [
                {"tool": "arena.agent", "label": "انجام کامل کار با ابزارهای واقعی آرنا"}
            ],
            "requires_media": False,
        }
        job = jobs.submit(
            "agent-bridge",
            "انجام کامل با آرنا",
            jobs.run_agent_bridge(
                payload.message,
                media_record["id"] if media_record else None,
                payload.subtitle_file_id,
                "clean",
            ),
            payload={"message": payload.message, "file_id": payload.file_id, "bridge": True, "agent_mode": True},
            display_mode="clean",
        )
        job["display_mode"] = "clean"
        return {
            "plan": plan,
            "reply": plan["reply"],
            "job": job,
            "agent": {"mode": "arena_100", "online": bridge.is_online()},
        }
    fast = fast_local_answer(payload.message) if not payload.file_id else None
    if fast is not None:
        return {
            "plan": {"intent": "fast", "reply": fast, "steps": []},
            "reply": fast,
            "fast_path": True,
            "activities": [{
                "id": uuid.uuid4().hex[:16],
                "type": "local",
                "title": "پاسخ مستقیم سیمرغ",
                "message": "بدون صف و بدون تماس با سرویس بیرونی، روی همین سرور انجام شد.",
                "status": "completed",
            }],
        }
    media_record = files.get(payload.file_id) if payload.file_id else None
    media_info = probe_media(Path(media_record["path"])) if media_record else {}
    if media_record:
        media_info = {**media_info, "kind": media_record["kind"]}
    if _bridge_should_handle():
        plan = {
            "intent": "arena_agent",
            "reply": "پیامت مستقیم برای Agent متصل رفت؛ خودش می‌خواند، در صورت نیاز ابزارها را اجرا می‌کند و جواب را همین‌جا می‌فرستد.",
            "steps": [
                {"tool": "arena.agent", "label": "خواندن درخواست و پاسخ مستقیم Agent"}
            ],
            "requires_media": False,
        }
        job = jobs.submit(
            "agent-bridge",
            "پاسخ Agent متصل",
            jobs.run_agent_bridge(
                payload.message,
                media_record["id"] if media_record else None,
                payload.subtitle_file_id,
            ),
            payload={"message": payload.message, "file_id": payload.file_id, "bridge": True},
        )
        return {"plan": plan, "reply": plan["reply"], "job": job}
    plan = build_plan(payload.message, has_media=bool(media_record), media_info=media_info)
    response: dict = {"plan": plan, "reply": plan["reply"]}

    if plan["intent"] == "agent_workflow":
        job = jobs.submit(
            "agent",
            "اجرای خودکار چندابزار",
            jobs.run_agent_workflow(
                plan["tasks"],
                media_record["id"] if media_record else None,
                payload.subtitle_file_id,
            ),
            payload={"message": payload.message, "file_id": payload.file_id},
        )
        response["job"] = job
    elif plan["intent"] == "tool_run":
        title, worker = _resolve_tool_worker(
            str(plan.get("tool") or ""),
            dict(plan.get("options") or {}),
            file_id=media_record["id"] if media_record else None,
            file_ids=list(plan.get("file_ids") or []),
            watermark_id=plan.get("watermark_id"),
        )
        job = jobs.submit(
            "tool",
            title,
            worker,
            payload={"message": payload.message, "tool": plan.get("tool"), "file_id": payload.file_id},
        )
        response["job"] = job
    elif plan["intent"] == "direct_video":
        director_options = dict(plan["director"])
        if media_record and (director_options.get("music") or {}).get("use_attached"):
            director_options["music_file_id"] = media_record["id"]
        job = jobs.submit(
            "director",
            "ویدیوساز خودکار",
            jobs.run_directed_video(director_options),
            payload={"message": payload.message},
        )
        response["job"] = job
    elif plan["intent"] == "media_search":
        media_request = plan["media"]
        job = jobs.submit(
            "media-search",
            "جست‌وجوی رسانه",
            jobs.run_media_search(media_request["query"], media_request.get("type", "image")),
            payload={"message": payload.message, "media": media_request},
        )
        response["job"] = job
    elif plan["intent"] == "create_motion":
        job = jobs.submit(
            "motion",
            f"موشن: {plan['motion']['title']}",
            jobs.run_motion(plan["motion"]),
            payload={"message": payload.message},
        )
        response["job"] = job
    elif plan["intent"] == "image_generate":
        job = jobs.submit("image", "تولید تصویر", jobs.run_image_generation(plan["image"]), payload={"message": payload.message})
        response["job"] = job
    elif plan["intent"] == "logo_generate":
        job = jobs.submit("image", "طراحی لوگو", jobs.run_logo_generation(plan["logo"]), payload={"message": payload.message})
        response["job"] = job
    elif plan["intent"] == "listen_audio":
        if not media_record:
            raise HTTPException(status_code=400, detail="برای گوش‌دادن، یک فایل صوتی یا ویدیویی انتخاب کن.")
        job = jobs.submit("listen", "تحلیل صدا", jobs.run_audio_analysis(media_record["id"]), payload={"file_id": media_record["id"]})
        response["job"] = job
    elif plan["intent"] == "music_add":
        if not media_record or media_record["kind"] != "video":
            raise HTTPException(status_code=400, detail="برای افزودن موسیقی، یک ویدیو انتخاب کن.")
        job = jobs.submit(
            "media",
            "افزودن موسیقی",
            jobs.run_music_add(media_record["id"], plan["music"]["query"]),
            payload={"message": payload.message, "file_id": media_record["id"]},
        )
        response["job"] = job
    elif plan["intent"] == "music_search":
        job = jobs.submit("search", "جست‌وجوی موسیقی", jobs.run_search(plan["music"]["query"], "music"), payload={"message": payload.message})
        response["job"] = job
    elif plan["intent"] == "music_generate":
        job = jobs.submit(
            "music",
            "ساخت موسیقی",
            jobs.run_music_generation(plan["music"]["mood"], plan["music"]["duration"]),
            payload={"message": payload.message},
        )
        response["job"] = job
    elif plan["intent"] == "web_search":
        job = jobs.submit("search", "جست‌وجوی وب", jobs.run_search(plan["search"]["query"], "web"), payload={"message": payload.message})
        response["job"] = job
    elif plan["intent"] == "github_import":
        url = _validate_github_url(plan["url"])
        job = jobs.submit("github", "دریافت مخزن GitHub", jobs.run_github_import(url), payload={"url": url})
        response["job"] = job
    elif plan["intent"] == "edit_media":
        if not media_record or media_record["kind"] not in {"video", "image"}:
            raise HTTPException(status_code=400, detail="برای این عملیات یک فایل ویدیویی یا تصویری انتخاب کن.")
        if payload.subtitle_file_id:
            subtitle = _file_or_404(payload.subtitle_file_id)
            if subtitle["kind"] != "subtitle":
                raise HTTPException(status_code=400, detail="فایل زیرنویس باید SRT باشد.")
            plan.setdefault("options", {})["burn_subtitle"] = True
        elif (plan.get("options") or {}).get("burn_subtitle"):
            raise HTTPException(
                status_code=400,
                detail="برای درج زیرنویس، یک فایل SRT آپلود کن یا متن را به شکل «زیرنویس: متن» بنویس.",
            )
        job = jobs.submit(
            "media",
            "ویرایش ویدیو",
            jobs.run_media_plan(media_record["id"], plan, payload.subtitle_file_id),
            payload={"message": payload.message, "file_id": media_record["id"]},
        )
        response["job"] = job
    return response


@app.post("/api/motion")
async def motion(payload: MotionRequest) -> dict:
    motion_options = payload.model_dump()
    job = jobs.submit(
        "motion",
        f"موشن: {payload.title}",
        jobs.run_motion(motion_options),
        payload={"motion": motion_options},
    )
    return {"job": job, "reply": "درخواست موشن در صف رندر قرار گرفت."}


@app.post("/api/director")
async def director(payload: DirectorRequest) -> dict:
    options = payload.model_dump()
    job = jobs.submit(
        "director",
        "ویدیوساز خودکار",
        jobs.run_directed_video(options),
        payload={"director": options},
    )
    return {"job": job, "reply": "Director استوری‌بورد و رندر خودکار را شروع کرد."}


@app.post("/api/search")
async def search(payload: SearchRequest) -> dict:
    job = jobs.submit(
        "search",
        "جست‌وجوی موسیقی" if payload.type == "music" else "جست‌وجوی وب",
        jobs.run_search(payload.query, payload.type),
        payload={"query": payload.query, "type": payload.type},
    )
    return {"job": job, "reply": "جست‌وجو در صف اجرا قرار گرفت."}


@app.post("/api/media/search")
async def media_search(payload: MediaSearchRequest) -> dict:
    job = jobs.submit(
        "media-search",
        "جست‌وجوی رسانه",
        jobs.run_media_search(payload.query, payload.type),
        payload=payload.model_dump(),
    )
    return {"job": job, "reply": "جست‌وجوی واقعی رسانه شروع شد؛ نتایج نامرتبط با موضوع حذف می‌شوند."}


@app.post("/api/media/download")
async def media_download(payload: MediaDownloadRequest) -> dict:
    job = jobs.submit(
        "media-download",
        "دانلود رسانه",
        jobs.run_media_download(payload.url, payload.media_type, payload.title),
        payload=payload.model_dump(),
    )
    return {"job": job, "reply": "دانلود رسانه شروع شد."}


@app.get("/api/media/status")
async def media_status() -> dict:
    from .stock_media import provider_status

    return provider_status()


@app.get("/api/brain/status")
async def brain_status_endpoint() -> dict:
    from .brain import brain_status

    return brain_status()


@app.get("/api/search/status")
async def search_status() -> dict:
    from .brain import brain_status
    from .stock_media import provider_status as media_provider_status

    return {
        **search_provider_status(),
        "brain": brain_status(),
        "media": media_provider_status(),
    }


@app.get("/api/music/catalog")
async def music_catalog() -> dict:
    catalog = jobs._music_catalog()  # noqa: SLF001 - same application service
    records = {record["path"]: record for record in files.records("audio")}
    items = []
    for item in catalog:
        record = records.get(item.get("path"))
        public = {key: value for key, value in item.items() if key != "path"}
        if record:
            public["file_id"] = record["id"]
            public["url"] = f"/api/files/{record['id']}"
        items.append(public)
    return {"tracks": items, "provider": search_provider_status()}


@app.post("/api/music/add")
async def music_add(payload: MusicAddRequest) -> dict:
    source = _file_or_404(payload.file_id)
    if source["kind"] != "video":
        raise HTTPException(status_code=400, detail="فایل مقصد باید ویدیو باشد.")
    job = jobs.submit(
        "media",
        "افزودن موسیقی",
        jobs.run_music_add(payload.file_id, payload.query, payload.music_id),
        payload=payload.model_dump(),
    )
    return {"job": job, "reply": "موسیقی انتخاب و میکس می‌شود."}


@app.post("/api/music/import-url")
async def music_import_url(payload: MusicUrlRequest) -> dict:
    source = _file_or_404(payload.file_id)
    if source["kind"] != "video":
        raise HTTPException(status_code=400, detail="فایل مقصد باید ویدیو باشد.")
    job = jobs.submit(
        "media",
        "افزودن موسیقی آنلاین",
        jobs.run_music_import(payload.file_id, payload.url, payload.title),
        payload=payload.model_dump(),
    )
    return {"job": job, "reply": "فایل صوتی مستقیم دریافت و با ویدیو میکس می‌شود."}


@app.post("/api/music/generate")
async def music_generate(payload: MusicGenerateRequest) -> dict:
    job = jobs.submit(
        "music",
        "ساخت موسیقی",
        jobs.run_music_generation(payload.mood, payload.duration),
        payload=payload.model_dump(),
    )
    return {"job": job, "reply": "موسیقی اورجینال در صف ساخت قرار گرفت."}


def _resolve_tool_worker(
    tool: str,
    options: dict,
    *,
    file_id: str | None,
    file_ids: list[str],
    watermark_id: str | None = None,
) -> tuple[str, callable]:
    def require_media(kind: str | set[str] | None = None) -> dict:
        if not file_id:
            raise HTTPException(status_code=400, detail="برای این ابزار اول یک فایل انتخاب کن.")
        record = _file_or_404(file_id)
        allowed = {kind} if isinstance(kind, str) else kind
        if allowed and record["kind"] not in allowed:
            raise HTTPException(status_code=400, detail="نوع فایل انتخاب‌شده برای این ابزار مناسب نیست.")
        return record

    title = tool
    if tool == "video.grade":
        require_media("video")
        preset = str(options.get("preset") or "cinematic")
        if preset not in {"cinematic", "warm", "cool", "noir", "vivid"}:
            preset = "cinematic"
        worker = jobs.run_color_grade(file_id, preset)
        title = "رنگ‌بندی سینمایی"
    elif tool in {"video.freeze", "video.reverse"}:
        require_media("video")
        effect = "reverse" if tool.endswith("reverse") else "freeze"
        seconds = float(options.get("seconds") or 2.0)
        worker = jobs.run_video_effect(file_id, effect, seconds)
        title = "افکت ویدیو"
    elif tool in {"audio.denoise", "audio.normalize"}:
        require_media({"video", "audio"})
        mode = "denoise" if tool.endswith("denoise") else "normalize"
        worker = jobs.run_audio_repair(file_id, mode)
        title = "بهبود صدا"
    elif tool == "video.watermark":
        require_media("video")
        watermark_id = watermark_id or str(options.get("watermark_id") or "")
        if not watermark_id or watermark_id == "latest":
            watermark_id = next((item["id"] for item in files.list(100) if item["kind"] == "image"), "")
        if not watermark_id:
            raise HTTPException(status_code=400, detail="برای واترمارک، اول یک تصویر یا لوگو بساز یا آپلود کن.")
        worker = jobs.run_watermark(
            file_id,
            watermark_id,
            str(options.get("position") or "bottom-right"),
            float(options.get("opacity") or 0.78),
        )
        title = "درج واترمارک"
    elif tool == "image.cutout":
        require_media("image")
        worker = jobs.run_image_cutout(file_id, int(options.get("tolerance") or 42))
        title = "حذف پس‌زمینه"
    elif tool == "image.upscale":
        require_media("image")
        worker = jobs.run_image_upscale(file_id, int(options.get("scale") or 2))
        title = "بزرگ‌نمایی تصویر"
    elif tool == "caption.srt":
        text = str(options.get("text") or "").strip()
        if not text:
            raise HTTPException(status_code=400, detail="متن زیرنویس را وارد کن.")
        worker = jobs.run_srt_export(text, float(options.get("duration") or 30.0))
        title = "ساخت SRT"
    elif tool == "brand.kit":
        name = str(options.get("name") or "Simorgh").strip()[:60]
        worker = jobs.run_brand_kit(
            {
                "name": name or "Simorgh",
                "slogan": str(options.get("slogan") or "")[:90],
                "palette": str(options.get("palette") or "violet"),
                "symbol": str(options.get("symbol") or "spark"),
            }
        )
        title = "کیت هویت برند"
    elif tool == "social.pack":
        require_media({"video", "image"})
        worker = jobs.run_social_pack(file_id)
        title = "خروجی شبکه‌های اجتماعی"
    elif tool == "project.bundle":
        selected = list(file_ids)
        if not selected:
            selected = [item["id"] for item in files.list(12)]
        if not selected:
            raise HTTPException(status_code=400, detail="هنوز فایلی برای بسته‌بندی وجود ندارد.")
        worker = jobs.run_project_bundle(selected)
        title = "بسته‌بندی پروژه"
    else:
        raise HTTPException(status_code=404, detail=f"ابزار '{tool}' شناخته نشد.")
    return title, worker


@app.post("/api/tools/run")
async def run_tool(payload: ToolRunRequest) -> dict:
    """Run a typed tool from the same workspace; no shell command is accepted."""
    options = payload.options or {}
    title, worker = _resolve_tool_worker(
        payload.tool,
        options,
        file_id=payload.file_id,
        file_ids=list(payload.file_ids or []),
        watermark_id=payload.watermark_id,
    )
    job = jobs.submit("tool", title, worker, payload={"tool": payload.tool, "options": options})
    return {"job": job, "reply": f"ابزار {payload.tool} در همین صفحه اجرا می‌شود."}


@app.post("/api/audio/analyze")
async def audio_analyze(payload: AudioAnalyzeRequest) -> dict:
    _file_or_404(payload.file_id)
    job = jobs.submit("listen", "تحلیل صدا", jobs.run_audio_analysis(payload.file_id), payload=payload.model_dump())
    return {"job": job, "reply": "در حال گوش‌دادن و تحلیل سیگنال صدا هستم."}


@app.post("/api/image/generate")
async def image_generate(payload: ImageRequest) -> dict:
    options = payload.model_dump()
    job = jobs.submit("image", "تولید تصویر", jobs.run_image_generation(options), payload=options)
    return {"job": job, "reply": "دو واریانت تصویر در صف رندر قرار گرفت."}


@app.post("/api/logo/generate")
async def logo_generate(payload: LogoRequest) -> dict:
    options = payload.model_dump()
    job = jobs.submit("image", "طراحی لوگو", jobs.run_logo_generation(options), payload=options)
    return {"job": job, "reply": "طراحی لوگو شروع شد."}


@app.post("/api/demo")
async def demo() -> dict:
    motion_options = {
        "title": "سیمرغ",
        "subtitle": "ویدیوی آزمایشی برای تست دستورها و ابزارهای استودیو",
        "aspect": "16:9",
        "duration": 6.0,
        "palette": "violet",
        "sound": True,
    }
    job = jobs.submit("motion", "ساخت ویدیوی آزمایشی", jobs.run_motion(motion_options), payload={"demo": True})
    return {"job": job, "reply": "ویدیوی آزمایشی در حال ساخت است."}


@app.get("/api/jobs")
async def list_jobs(limit: int = 30) -> dict:
    return {"jobs": [jobs.public(job) for job in jobs.list(max(1, min(limit, 100)))]}


@app.get("/api/jobs/{job_id}")
async def get_job(job_id: str) -> dict:
    job = jobs.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job پیدا نشد.")
    return {"job": jobs.public(job)}


@app.get("/api/jobs/{job_id}/plan")
async def get_job_plan(job_id: str) -> FileResponse:
    path = DATA_DIR / "outputs" / f"{job_id}-plan.json"
    if not path.exists():
        raise HTTPException(status_code=404, detail="فایل برنامه برای این Job وجود ندارد.")
    return FileResponse(path, media_type="application/json", filename=f"simorgh-{job_id}-plan.json")


@app.post("/api/github/import")
async def github_import(payload: GithubRequest) -> dict:
    url = _validate_github_url(payload.url)
    job = jobs.submit("github", "دریافت مخزن GitHub", jobs.run_github_import(url), payload={"url": url})
    return {"job": job, "reply": "مخزن در صف دریافت قرار گرفت؛ هیچ کدی اجرا نمی‌شود."}


@app.get("/api/repos")
async def list_repos() -> dict:
    repos = []
    for path in sorted(REPO_DIR.glob("repo-*"), key=lambda item: item.stat().st_mtime, reverse=True):
        if path.is_dir():
            file_count = sum(1 for item in path.rglob("*") if item.is_file() and ".git" not in item.parts)
            repos.append({"name": path.name, "path": str(path), "file_count": file_count})
    return {"repos": repos[:30]}


@app.exception_handler(Exception)
async def unhandled_error(_: Request, exc: Exception) -> JSONResponse:
    return JSONResponse(status_code=500, content={"detail": f"خطای داخلی: {str(exc)[:500]}"})
