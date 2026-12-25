# ARTA Studio | آرتا استودیو

**ARTA** یک محیط Local-first برای Agent خلاق است: دستور فارسی/انگلیسی و صوتی می‌گیرد، آن را به برنامهٔ ابزارها تبدیل می‌کند و خروجی واقعی ویدیو/صوت/تصویر می‌سازد.

## اجرا

```bash
python -m venv .venv
.venv/bin/pip install -r arta_studio/requirements.txt
.venv/bin/python -m arta_studio
```

سپس `http://localhost:8000` را باز کن. در محیط Live Preview، پورت `8000` روی `0.0.0.0` در دسترس است. پورت با `PORT` قابل تغییر است.

## قابلیت‌های نسخهٔ 0.3

- برنامه‌ریز Agent برای دستور فارسی/انگلیسی و تعیین برنامهٔ اجرای شفاف
- **میز کار واحد Agent:** گفت‌وگو، برنامهٔ اجرا، جست‌وجو، لاگ ابزارها و خروجی‌ها در یک صفحه؛ دستورهای چندبخشی مثل «لوگو + ویدیو» به‌صورت Workflow اجرا می‌شوند
- **Director خودکار:** از یک ایدهٔ کلی، استوری‌بورد چندصحنه‌ای، تایپوگرافی متحرک، ترانزیشن، موسیقی اورجینال و خروجی MP4 می‌سازد؛ لازم نیست صحنه‌ها را جداگانه توصیف کنی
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

> تصویرساز و لوگوساز این نسخه موتور procedural/آفلاین هستند، نه مدل diffusion. Director نیز رندر برنامه‌ریزی‌شده و deterministic می‌سازد، نه Text-to-Video مولّد. مزیت آن خروجی واقعی، سریع و بدون API Key است.

## ابزارهای تازهٔ 0.3

در Tool Registry و از طریق `/api/tools/run` در دسترس‌اند؛ Agent نیز در صورت نیاز از مسیرهای مناسب استفاده می‌کند:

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

## جست‌وجوی وب و موسیقی آنلاین

بدون کلید، ARTA وضعیت را صادقانه اعلام می‌کند؛ جست‌وجوی GitHub و کتابخانهٔ موسیقی محلی فعال می‌مانند. برای جست‌وجوی عمومی وب یکی از این‌ها را تنظیم کن:

```bash
# SearXNG self-hosted
export ARTA_SEARXNG_URL="https://search.example.org"

# یا Brave Search
export BRAVE_SEARCH_API_KEY="..."

# برای جست‌وجوی موسیقی آنلاین Jamendo
export JAMENDO_CLIENT_ID="..."
```

نتیجه‌هایی که `audio_url` مستقیم دارند با دکمهٔ **افزودن به ویدیو** دانلود و میکس می‌شوند. لینک صفحهٔ YouTube/SoundCloud به‌تنهایی فایل صوتی قابل دانلود نیست. دانلود از هر منبع فقط با HTTPS عمومی انجام می‌شود و مجوز استفاده از موسیقی باید توسط کاربر بررسی شود.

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
| GET | `/api/search/status` | وضعیت Provider و نیاز به Credential |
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
          ├─ Search adapters (SearXNG / Brave / GitHub / Jamendo)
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
