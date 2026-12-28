# Simorgh Studio | سیمرغ استودیو

**Simorgh | سیمرغ** یک محیط Local-first برای Agent خلاق است: دستور فارسی/انگلیسی و صوتی می‌گیرد، آن را به برنامهٔ ابزارها تبدیل می‌کند و خروجی واقعی ویدیو/صوت/تصویر می‌سازد.

## اجرا

```bash
python -m venv .venv
.venv/bin/pip install -r arta_studio/requirements.txt
.venv/bin/python -m arta_studio
```

سپس `http://localhost:8000` را باز کن. در محیط Live Preview، پورت `8000` روی `0.0.0.0` در دسترس است. پورت با `PORT` قابل تغییر است.

## حالت «۱۰۰٪ آرنا» و نمای فنی

رابط پیش‌فرض روی **آرنا ۱۰۰٪** است: درخواست مستقیم به Agent متصل می‌رود، Fast-path و Worker محلی جایگزین آن نمی‌شوند، و کاربر فقط یک نوار پیشرفت ساده و خروجی نهایی را می‌بیند. کد، فرمان Shell، مسیرهای محلی، خروجی ترمینال و لاگ اجرا در پاسخ Clean حذف می‌شوند. با دکمهٔ **«آرنا ۱۰۰٪ / نمای فنی»** در نوار بالا می‌توان نمای فنی قبلی و جزئیات اجرای درخواست‌های بعدی را فعال کرد.

## قابلیت‌های نسخهٔ 1.1

- برنامه‌ریز Agent برای دستور فارسی/انگلیسی و تعیین برنامهٔ اجرای شفاف
- **رابط Chat-only سیاه‌وسفید:** همهٔ بخش‌های اضافه حذف شده‌اند؛ برنامه، جست‌وجو، لاگ ابزارها و خروجی در همان پیام Agent دیده می‌شود
- **تحویل داخل گفت‌وگو:** ویدیوی نهایی با پلیر و دکمهٔ دانلود داخل همان پیام ساخته می‌شود؛ پیش‌نمایش یا گالری جداگانه وجود ندارد
- **پژوهش پیش از کارگردانی:** برای هر درخواست ویدیو، جست‌وجوی Google و گردآوری اطلاعات، تصاویر و ویدیوهای مرجع انجام می‌شود؛ نتایج در اجرای ابزارها و کارت پژوهش قابل مشاهده‌اند
- **Director خودکار و متنوع:** بر اساس موضوع، منابع و تصاویر مرجع، ساختار صحنه، چیدمان، پالت رنگی، تصویرسازی برداری، تایپوگرافی، ریتم و موسیقی را انتخاب می‌کند؛ یک قالب ثابت برای همهٔ ویدیوها استفاده نمی‌شود
- **Workflow خودکار:** دستورهایی مثل «لوگو + ویدیو» بدون مسیریابی دستی، پشت‌سرهم و در یک پیام اجرا می‌شوند
- سناریوی آمادهٔ معرفی خود Agent و قابلیت‌هایش، با خروجی 16:9، 9:16، 1:1 و 4:5
- دستور صوتی فارسی با Web Speech API در Chrome/Edge
- **شنیدن و تحلیل سیگنال صوتی:** بلندی RMS/Peak، نسبت سکوت، طیف/روشنایی صدا، تخمین BPM و شکل موج
- آپلود ویدیو، صدا، تصویر و SRT
- برش زمانی، نسبت تصویر، سرعت، صدا، حذف صدا، چرخش، قرینه، سیاه‌وسفید، Fade و فشرده‌سازی
- تشخیص و حذف بازه‌های سکوت
- عنوان متحرک و زیرنویس فارسی با libass و Vazirmatn
- ساخت MP4 موشن‌گرافیک تک‌صحنه‌ای با کنترل عنوان، رنگ، زمان و صدا
- ساخت GIF، MP3 و کاور
- **تولید تصویر/پوستر به‌صورت procedural** با Pillow در سبک‌های Neon، Minimal و Geometric
- **تولید لوگو** با نشان هندسی، SVG، PNG شفاف و قفل‌بندی افقی
- موسیقی اورجینال و میکس با ویدیو؛ کتابخانهٔ داخلی چهارحال‌وهوا و جست‌وجوی محلی
- جست‌وجوی وب و موسیقی با نمایش صریح وضعیت Provider؛ امکان افزودن لینک مستقیم صوتی آنلاین به ویدیو
- Job Queue و لاگ مرحله‌ای، پیش‌نمایش و دانلود
- دریافت مخزن GitHub بدون اجرا یا نصب خودکار

> تصویرساز و لوگوساز موتور procedural/آفلاین هستند، نه مدل diffusion. Director نیز رندر برنامه‌ریزی‌شده می‌سازد، نه Text-to-Video مولّد. برای نتایج مستقیم Google باید Credential رسمی تنظیم شود؛ بدون آن، وضعیت به‌صداقت نمایش داده می‌شود و آداپترهای جایگزین/منابع موجود استفاده می‌شوند.

## ابزارهای اضافهٔ Agent

در Tool Registry و از طریق `/api/tools/run` در دسترس‌اند؛ Agent نیز در صورت نیاز از مسیرهای مناسب استفاده می‌کند:

- `google.search` — پژوهش موضوع، تصاویر و ویدیوهای مرجع پیش از کارگردانی
- `research.assets` — جمع‌آوری و استفاده از منابع متنی و بصری
- `video.grade` — Lookهای Cinematic، Warm، Cool، Noir و Vivid
- `video.freeze` — توقف فریم پایانی
- `video.reverse` — معکوس‌کردن تصویر و صدا
- `audio.denoise` — کاهش نویز و پارازیت
- `audio.normalize` — نرمالایز بلندی به -14 LUFS
- `video.watermark` — درج لوگو/تصویر با کنترل موقعیت و شفافیت
- `image.cutout` — حذف پس‌زمینهٔ یکدست و ساخت PNG شفاف
- `image.upscale` — بزرگ‌نمایی ۲×/۴× با Lanczos
- `caption.srt` — ساخت زیرنویس SRT زمان‌بندی‌شده از متن
- `brand.kit` — لوگو، قفل‌بندی، پوستر و اینتروی هماهنگ
- `social.pack` — خروجی هم‌زمان 16:9، 9:16، 1:1 و 4:5
- `project.bundle` — بسته‌بندی فایل‌ها و Manifest در ZIP

نمونهٔ درخواست ترکیبی: «برای پرنده‌فروشی لوگو بساز و یک ویدیو بساز که روش نوشته باشه آرتا». Agent نام برند، متن روی ویدیو و دو خروجی را جدا می‌سازد و هر دو را در همان کارت اجرا نشان می‌دهد.

## جست‌وجوی Google و منابع مرجع

برای هر ویدیو، Agent پیش از رندر جست‌وجو می‌کند و اطلاعات، تصاویر و ارجاع‌های ویدیویی را جمع‌آوری می‌کند. برای فعال‌سازی جست‌وجوی رسمی Google:

```bash
export GOOGLE_API_KEY="..."
export GOOGLE_CSE_ID="..."
```

نام‌های `GOOGLE_SEARCH_API_KEY` و `GOOGLE_SEARCH_ENGINE_ID` نیز پذیرفته می‌شوند. برای جست‌وجوی عمومی جایگزین می‌توان یکی از این‌ها را تنظیم کرد:

```bash
# SearXNG self-hosted
export ARTA_SEARXNG_URL="https://search.example.org"

# یا Brave Search
export BRAVE_SEARCH_API_KEY="..."

# برای جست‌وجوی موسیقی آنلاین Jamendo
export JAMENDO_CLIENT_ID="..."
```

بدون Credential، وضعیت Provider و نیاز به کلید در همان گفت‌وگو نمایش داده می‌شود؛ هیچ نتیجهٔ ساختگی به‌عنوان جست‌وجوی Google ثبت نمی‌شود. در صورت دسترسی شبکه، Wikipedia/Wikimedia و جست‌وجوی GitHub برای منابع جایگزین استفاده می‌شوند.

نتیجه‌هایی که `audio_url` مستقیم دارند با دکمهٔ **افزودن به ویدیو** دانلود و میکس می‌شوند. لینک صفحهٔ YouTube/SoundCloud به‌تنهایی فایل صوتی قابل دانلود نیست. دانلود از هر منبع فقط با HTTPS عمومی انجام می‌شود و مجوز استفاده از موسیقی باید توسط کاربر بررسی شود.


## پل مستقیم Agent (حالت زنده)

اگر Agent متصل در همین Workspace فعال باشد، Simorgh می‌تواند درخواست کاربر را به‌جای برنامه‌ریز محلی به خود Agent بدهد. این پل برای همکاری زنده است، نه جایگزین دائمی API:

```bash
# ترمینال ۱
PORT=8001 ARTA_BRIDGE_MODE=auto ARTA_JOB_WORKERS=3 .venv/bin/python -m arta_studio

# ترمینال ۲
.venv/bin/python scripts/arena_agent_bridge.py
```

اسکریپت دوم heartbeat می‌فرستد و درخواست‌ها را در خروجی نشان می‌دهد. Agent متصل با کلید محلیِ `arta_studio/data/bridge/agent-key` درخواست را Claim و از مسیر `POST /api/agent-bridge/requests/{id}/respond` پاسخ می‌دهد. heartbeat منقضی شود، Simorgh به برنامه‌ریز محلی برمی‌گردد. با `ARTA_BRIDGE_MODE=off` پل کاملاً غیرفعال می‌شود. وضعیت پل در `/api/health` و `/api/agent-bridge/status` دیده می‌شود.

## مغز API و جست‌وجوی واقعی رسانه

برای فهم آزاد دستور و برنامه‌ریزی خلاق، یک Provider واقعی LLM قابل اتصال است. در نبود آن، Simorgh از برنامه‌ریز محلی استفاده می‌کند و وضعیت را پنهان نمی‌کند:

```bash
# OpenRouter
export OPENROUTER_API_KEY="..."
export ARTA_LLM_MODEL="openai/gpt-4o-mini"  # اختیاری

# یا OpenAI
export OPENAI_API_KEY="..."

# یا Gemini
export GEMINI_API_KEY="..."

# یا هر endpoint سازگار با OpenAI (از جمله self-hosted)
export ARTA_LLM_BASE_URL="https://llm.example.org/v1"
export ARTA_LLM_API_KEY="..."
export ARTA_LLM_MODEL="your-model"
```

جست‌وجوی تصویر و ویدیو از APIهای واقعی انجام می‌شود. برای عکس و ویدیوی استوک:

```bash
export PEXELS_API_KEY="..."
export PIXABAY_API_KEY="..."
```

بدون کلید، Openverse/Wikimedia برای تصویر و Internet Archive برای ویدیو استفاده می‌شوند. هیچ نتیجهٔ نامرتبط یا تصویر پیش‌فرض جایگزین نمی‌شود. نتایج رسانه‌ای از مسیر `/api/media/search` و دانلود آن‌ها از `/api/media/download` انجام می‌شود؛ خروجی‌های ساخته‌شده نیز از `/api/files/{id}` قابل دانلودند. وضعیت اتصال در `/api/health`، `/api/search/status` و `/api/brain/status` قابل بررسی است.

> GitHub Models در ۳۰ ژوئیهٔ ۲۰۲۶ بازنشسته شده است؛ توکن GitHub به‌عنوان «مغز» گزارش نمی‌شود. برای GitHub/Open-source از جست‌وجوی مخازن و دریافت مخزن استفاده می‌شود.

## APIهای اصلی

| روش | مسیر | کاربرد |
|---|---|---|
| POST | `/api/agent/command` | فهم دستور، Workflow چندابزار و اجرای مناسب |
| POST | `/api/tools/run` | اجرای مستقیم و typed یک ابزار ثبت‌شده |
| POST | `/api/director` | ساخت ویدیوی خودکار چندصحنه‌ای |
| POST | `/api/audio/analyze` | گوش‌دادن و تحلیل صدا |
| POST | `/api/image/generate` | ساخت پوستر/تصویر |
| POST | `/api/logo/generate` | ساخت SVG/PNG لوگو |
| POST | `/api/search` | جست‌وجوی وب یا موسیقی |
| GET | `/api/search/status` | وضعیت Providerهای جست‌وجو، مغز و رسانه |
| GET | `/api/brain/status` | وضعیت مغز LLM و مدل پیکربندی‌شده |
| POST | `/api/media/search` | جست‌وجوی واقعی عکس و ویدیو |
| POST | `/api/media/download` | دانلود رسانهٔ انتخاب‌شده در File Registry |
| POST | `/api/music/add` | انتخاب/ساخت موسیقی و میکس |
| POST | `/api/music/import-url` | افزودن فایل صوتی مستقیم آنلاین |
| POST | `/api/music/generate` | ساخت موسیقی اورجینال |
| POST | `/api/github/import` | دریافت غیرقابل‌اجراِ مخزن |

## معماری

```text
Browser UI
  ├─ Web Speech API (voice command)
  └─ FastAPI
      ├─ Agent Planner (deterministic, no external key)
      ├─ Autonomous Director / Storyboard
      ├─ Job Runner
      ├─ File Registry + Range Media Server
      └─ Typed Tools
          ├─ FFmpeg / libass / audio analysis
          ├─ Pillow Motion + Image + Logo Renderer
          ├─ Research (Google CSE / reference images & videos)
          ├─ Search adapters (SearXNG / Brave / Wikipedia / Wikimedia / GitHub / Jamendo)
          └─ git clone --depth 1 (no execution)
```

داده‌های اجرا در `arta_studio/data/` ذخیره می‌شوند و در Git قرار نمی‌گیرند.

## امنیت

- Agent فقط توابع typed را صدا می‌زند؛ هیچ shell string از دستور کاربر ساخته نمی‌شود.
- مخزن GitHub فقط دریافت می‌شود؛ نصب وابستگی و اجرای کد مخزن غیرفعال است.
- فایل‌ها با شناسهٔ تصادفی سرو می‌شوند و مسیر دلخواه از API پذیرفته نمی‌شود.
- دانلود موسیقی آنلاین محدود به HTTPS عمومی و سقف حجم است؛ آدرس‌های private/loopback رد می‌شوند.
- برای محیط production باید احراز هویت، سهمیهٔ Job، ایزوله‌سازی container و سیاست نگهداری فایل اضافه شود.

## تست

```bash
.venv/bin/python -m pytest arta_studio/tests -q
```
