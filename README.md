# ابرین (AbrinCloud) — پلتفرم فروش سرور مجازی (VPS)

پلتفرم اختصاصی فروش سرور مجازی آمریکا برای دامنه **`unlimited313.site`** با تمرکز ویژه بر سئو (`خرید vps`)، طراحی مدرن (با بهره‌گیری از کامپوننت‌های MIT کتابخانه [Magic UI](https://github.com/magicuidesign/magicui)، Tailwind CSS v4، Motion و فونت آفلاین Vazirmatn)، و **تفکیک کامل محیط سایت اصلی و پنل مدیریت (`/admin`)**.

## ساختار پروژه
- `site/` — اپلیکیشن سایت اصلی (صفحات سئو، ورود/ثبت‌نام با گوگل، پنل کاربری با منوی همبرگری) ← بیلد در `deploy/public_html/`
- `admin-app/` — اپلیکیشن کاملاً مجزای پنل مدیریت (`noindex`) ← بیلد در `deploy/public_html/admin/`
- `php-backend/` — بک‌اند کامل **PHP 8.1+ خالص بدون نیاز به دیتابیس (ذخیره‌سازی اتمیک JSON قفل‌شده با `flock` داخل `_storage/`، بدون MySQL/SQLite)** + رندر سمت سرور سئو (`index.php`) برای هاست اشتراکی cPanel
- `preview-server/` — سرور پیش‌نمایش زنده Node.js 22 (`node:sqlite` + Express) با همان قرارداد API و SSR
- `scripts/build-deploy.mjs` — اسکریپت ساخت هر دو بیلد و تولید فایل آماده آپلود `deploy/unlimited313-cpanel-deploy.zip`
- `DEPLOY-GUIDE-FA.md` — راهنمای کامل گام‌به‌گام نصب روی cPanel

## دستورات
```bash
npm run package   # بیلد سایت اصلی + پنل مدیریت + ساخت بسته zip آماده cPanel
npm run preview   # اجرای سرور پیش‌نمایش زنده روی پورت 3000
```

## اسناد
- [`docs/free-apis.md`](docs/free-apis.md) — فهرست APIهای رایگان پیدا‌شده در گیت‌هاب + **نتیجهٔ آزمون زندهٔ اتصال** (بازتولید: `python3 scripts/probe_free_apis.py`)

---

<a id="shahnameh"></a>

# پروژه دیگر این مخزن: VANGAR — شاهنامه (خط تولید فیلم سینمایی)

خط لولهٔ خودکار تولید فیلم سینمایی **VANGAR ORIGINAL** با استفاده صرفاً از **GitHub Actions** و ابزارهای رایگان بدون کلید پولی.

## وضعیت واقعی فعلی

> **فیلم هنوز کامل نشده است (WIP — ۲ از ۱۶ کلیپ واقعی Text-to-Video آماده است).**  
> نتیجهٔ اجرای زندهٔ GitHub Actions (اجرای `49552922705`):
> - **کلیپ‌های واقعی Text-to-Video**: **`2 / 16`** (`S01_01.mp4` و `S02_01.mp4` با تأیید حرکتی در prerelease `shahnameh-e01-wip` ذخیره شده‌اند).
> - **نریشن فارسی (`edge-tts` / `fa-IR-FaridNeural`)**: **`complete` (۱۱ از ۱۱)** — رایگان و بدون کلید پولی.
> - **موسیقی حماسی و افکت داخلی (`numpy`)**: **`synthesized_internal_copyright_free` (۸۸.۰ ثانیه)**.
> - **علت توقف**: سهمیهٔ رایگان ناشناس Hugging Face ZeroGPU (بدون `HF_TOKEN` در Secrets) پر شد (`120s requested vs. 48s left — Try again in 23:59:17`).
> - **لوگوی اصلی (`assets/vangar_profile_logo.png`)**: در مخزن `eafcmobil301-cell/arena-ai` موجود نبود (`missing_original_asset`)؛ هیچ لوگوی ساختگی جایگزین نشده است.
> - **مخزن**: در حساب/توکن GitHub این نشست، تنها مخزن در دسترس `eafcmobil301-cell/arena-ai` بود و API خواندن Secrets (`403`) محدود بود.
> - **هیچ اسلایدشو، زوم روی تصویر ثابت یا نسخهٔ کوتاه** به‌عنوان قسمت کامل ساخته یا منتشر نشده است.

جزئیات زنده و فایل‌های شات‌های موفق در [Release `shahnameh-e01-wip`](https://github.com/eafcmobil301-cell/arena-ai/releases/tag/shahnameh-e01-wip) نگهداری می‌شوند.

## ساختار تحویل‌ها

| فایل | شرح |
|---|---|
| `docs/VANGAR_Shahnameh_E01-screenplay.md` | فیلمنامهٔ وفادار قسمت اول (۹ صحنه، ۸۸ ثانیه) با مشخص‌کردن دیالوگ‌های افزوده |
| `docs/character_bible.json` | کتابچهٔ پیوستگی شخصیت‌ها (کیومرث، سیامک، دیو سیاه، هوشنگ) و قانون رنگ/دوربین |
| `state/shotlist.json` | ۱۶ شات واقعی Text-to-Video (۸۲ ثانیه) + کارت پایانی (۶ ثانیه)، پرامپت انگلیسی مستقل، `seed` و وضعیت هر شات |
| `output/VANGAR_Shahnameh_E01.srt` | زیرنویس فارسی RTL با زمان‌بندی دقیق |
| `state/report.json` | گزارش صادقانهٔ مدت، رزولوشن، تعداد کلیپ‌های واقعی، وضعیت صدا/برند، مانع فعلی و امکان ادامهٔ خودکار |
| `VANGAR_Shahnameh_E01.mp4` | *(فقط پس از تکمیل هر ۱۶ کلیپ واقعی Text-to-Video و تأیید مدت ۷۵ تا ۹۰ ثانیه در Release `shahnameh-e01` منتشر می‌شود)* |
| `VANGAR_Shahnameh_E01.poster.jpg` | *(پوستر رسمی استخراج‌شده از فریم واقعی فیلم همراه با لوگوی VANGAR و عنوان فارسی، فقط پس از تکمیل کلیپ واقعی)* |

## نحوهٔ کار خودکار در GitHub Actions

- **فایل workflow**: [`.github/workflows/shahnameh-e01.yml`](.github/workflows/shahnameh-e01.yml)
- **سرویس ویدیو (رایگان، بدون کلید پولی)**: Spaceهای عمومی Hugging Face ZeroGPU (`Lightricks/ltx-video-distilled` به‌عنوان اولویت نخست و سپس `Lightricks/ltx-2-distilled`، `Lightricks/LTX-2-3`، `zai-org/CogVideoX-2B-Space`، `Wan-AI/Wan2.1`). در صورت اتمام سهمیهٔ ZeroGPU، اجرا فوراً متوقف می‌شود و وضعیت شات‌های موفق را در prerelease `shahnameh-e01-wip` نگه می‌دارد تا اجرای بعدی آن‌ها را دوباره تولید نکند.
- **نریشن فارسی (رایگان، بدون کلید)**: `edge-tts` با صدای `fa-IR-FaridNeural` (راوی، کیومرث، سیامک و هوشنگ با تنظیم لحن/زیربمی متمایز)؛ در صورت قطع سرویس، فیلم همراه با موسیقی، افکت و زیرنویس فارسی ادامه می‌یابد و در `report.json` صادقانه ثبت می‌شود.
- **موسیقی و افکت داخلی**: ساخت کامل با `numpy` (بدون نمونه‌های دارای حق‌نشر) با حال‌وهوای دستگاه‌های ایرانی، طبل حماسی، باد البرز، برخورد سلاح‌ها و آتش صحنهٔ هشتم.
- **ادامهٔ خودکار محدود**: پس از ادغام در شاخهٔ `main`، زمان‌بندی هر ۱۲ ساعت وضعیت را از `shahnameh-e01-wip` بازیابی می‌کند (حداکثر سقف سخت **۱۲ اجرا**؛ بدون حلقهٔ بی‌نهایت و بدون خرج پولی). با افزودن یک `HF_TOKEN` رایگان در Secrets مخزن، سهمیهٔ ZeroGPU از ~۲ دقیقه به ~۵ دقیقه در روز افزایش می‌یابد و بقیهٔ شات‌ها سریع‌تر تمام می‌شوند.
- **انتشار**:
  - تا وقتی فیلم کامل نیست: فقط **WIP prerelease** (`shahnameh-e01-wip`) و **Actions Artifact**.
  - فقط وقتی هر ۱۶ کلیپ واقعی تأیید حرکتی و زمانی شوند: **Release رسمی** (`shahnameh-e01`) با تمام ۶ فایل تحویلی.

## افزودن لوگوی اصلی

برای درج لوگوی اصلی VANGAR، فایل PNG اصلی را در مسیر دقیق `assets/vangar_profile_logo.png` قرار دهید؛ خط لوله بدون تغییر یا بازطراحی آن، همان لوگو را با نسبت تصویر و رنگ طلایی اصلی در کارت پایانی، پوستر و نشان کوچک گوشهٔ پایین راست اعمال می‌کند.
