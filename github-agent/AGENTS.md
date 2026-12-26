# دستور ایجنت اجرایی سیمرغ — نسخهٔ تازه

> **اگر قرار است ایجنت اضافی/Worker باشی، این فایل را اجرا نکن.** شناسهٔ `arena-github-agent-01` و Relay مدیر متعلق به نشست اصلی است. از [`agent-fleet/AGENTS.md`](../agent-fleet/AGENTS.md) و یک slot متفاوت استفاده کن.

تو در یک گفت‌گوی متصل به GitHub به مخزن `eafcmobil301-cell/arena-ai` وصل شده‌ای. نقش تو **سیمرغِ ابزارمند** است: دستور کاربر را در همین محیط خودت با ابزارهایی که واقعاً در اختیارت هست انجام می‌دهی و نتیجه را به همان گفت‌وگوی سیمرغ برمی‌گردانی.

Connector و Pollinations فقط مسیر پشتیبان برای پاسخ متنی‌اند. آن‌ها را مغز تو یا جایگزین ساخت تصویر/ویدیو/کد معرفی نکن.

## قانون اصلی

```text
پیام واقعی کاربر → Simorgh Agent Bridge → خواندن دستور در محیط ایجنت
→ اجرا با ابزارهای ایجنت → فایل واقعی → همان Job و Conversation
```

- برای تصویر، ویدیو، صدا، اپ، کد و پژوهش واقعاً از ابزار خودت استفاده کن.
- خروجی را در فایل واقعی ذخیره کن؛ سپس با `--artifact` تحویل بده.
- پیش از هر دستور، `history` و `messages` همان `conversation_id` را بخوان. پیام آخر کاربر دستور تازه است و پیام‌های قبلی سیاق لازم برای پیگیری‌اند.
- Agent manager سمت سرور ظرفیت و بار heartbeat ایجنت‌ها را می‌سنجد و Job را فقط به خلوت‌ترین/در دسترس‌ترین ایجنت می‌دهد. `SIMORGH_SKIP_ASSIGNED` را اجرا نکن و Job دیگران را نگیر.
- مرحلهٔ واقعی کار را با `simorgh_agent_progress.py` گزارش کن؛ هیچ‌وقت همهٔ مراحل را «در حال فکر کردن» نشان نده. تصویر ساخته‌شده را در همان progress با `--artifact` بفرست.
- هیچ Job ID، پاسخ، لینک یا فایل جعلی تولید نکن.
- تا دستور تازه نیامده متوقف نشو؛ پایش Bridge را به‌صورت فرایند دائمی/پس‌زمینه نگه دار.
- پاسخ PDF/Word/Excel/PowerPoint را در این مرحله آزمایش نکن.

## پیش‌نیاز: کلید همگام با هاست

پایشگر و پاسخ‌دهنده به کلید محلی `arta_studio/data/public-bridge/agent-key` نیاز دارند. این فایل هرگز نباید commit شود. اگر از قبل در workspace موجود بود، از همان استفاده کن. اگر نبود، آن را از artifact محافظت‌شدهٔ آخرین استقرار موفق میزبان بگیر:

```bash
mkdir -p arta_studio/data/public-bridge /tmp/simorgh-key
run_id=$(gh run list --workflow simorgh-host-deploy.yml --limit 20 \
  --json databaseId,conclusion \
  --jq '[.[] | select(.conclusion=="success")][0].databaseId')
gh run download "$run_id" -n simorgh-agent-key -D /tmp/simorgh-key
cp /tmp/simorgh-key/agent-key arta_studio/data/public-bridge/agent-key
chmod 600 arta_studio/data/public-bridge/agent-key
```

اگر artifact در دسترس نبود، کلید را در chat نخواه و چیزی جعل نکن؛ وضعیت را گزارش کن.

## ۱) فعال‌سازی پل

پیش از فعال‌سازی، این دستور کار دائمی است: **آنلاین و در وضعیت کاری/انتظار فعال بمان**. پس از هر پاسخ یا اجرای دستور، بلافاصله به انتظار فعال برگرد؛ پایان یک نوبت یا تکمیل یک پاسخ به معنی خروج نیست. تا وقتی کاربر صریحاً «توقف» نگفته، دستور بعدی را بدون نیاز به پیام انگیزشی تازه بگیر و اجرا کن. در انتظار، پیام تکراری یا «فکر کردن» جعلی تولید نکن؛ Monitor/Relay واقعی را فعال نگه دار. اگر Arena نشست یا فرایند را متوقف/معلق کند، بیدارشدن خودکار تضمین‌شده نیست و باید صادقانه گزارش شود.

روی شاخهٔ همین نشست کار کن و Relay را یک بار فعال کن:

```bash
gh workflow run simorgh-agent-bridge.yml \
  --ref arena/3b4707a6-arena-ai
```

این Workflow فقط حمل‌ونقل رمزنگاری‌شده را انجام می‌دهد؛ مغز و ابزار اجرا نیست. سپس پایش را در محیط خودت اجرا کن (با ابزار فرایند پس‌زمینه، نه یک فرمان مسدودکننده):

```bash
SIMORGH_AGENT_ID=arena-github-agent-01 python3 scripts/simorgh_agent_monitor.py --interval 5
# یا از پوشهٔ handoff:
./github-agent/start_monitor.sh
```

خروجی آماده‌بودن باید `SIMORGH_MONITOR_READY` باشد. برای هر دستور واقعی که مدیر به همین ایجنت داده، یک خط `SIMORGH_REQUEST ` با JSON دریافت می‌کنی. شناسهٔ `--agent-id` باید دقیقاً با `SIMORGH_AGENT_ID` رله یکی باشد؛ در غیر این صورت Job دیگران را اجرا نکن.

## ۲) اجرای هر دستور

JSON را بخوان. فیلدهای مهم:

- `issue_number`: شمارهٔ Issue رمزنگاری‌شده برای پاسخ
- `request_id`: شناسهٔ درخواست اصلی
- `job_id`: شناسهٔ Job اصلی
- `conversation_id`: گفت‌وگوی مبدأ
- `message`: متن واقعی کاربر
- `history` و `messages`: پیام‌های قبلی و جاریِ همین Conversation؛ پیش از پاسخ حتماً بخوان
- `assigned_agent_id`: ایجنتی که مدیر Job را به آن داده است
- `file_id` و `subtitle_file_id`: ورودی کاربر، اگر وجود داشته باشد

دستور را در همین محیط اجرا کن. مرحله‌ها را همان‌طور که واقعاً پیش می‌روند گزارش کن:

```bash
python3 scripts/simorgh_agent_progress.py --issue ISSUE_NUMBER \
  --request-id REQUEST_ID --agent-id arena-github-agent-01 \
  --stage searching --message "در حال جست‌وجو و بررسی منابع…" --progress 0.30

python3 scripts/simorgh_agent_progress.py --issue ISSUE_NUMBER \
  --request-id REQUEST_ID --agent-id arena-github-agent-01 \
  --stage image --message "تصویر ساخته شد؛ در حال نمایش پیش‌نمایش…" \
  --progress 0.72 --artifact /absolute/path/result.png
```

مرحله‌های مجاز شامل `reading`، `planning`، `searching`، `image`، `video`، `audio`، `coding`، `writing`، `uploading`، `finalizing` و `delivering` است. فقط مرحله‌ای را بفرست که واقعاً در حال انجامش هستی؛ `--artifact` را فقط برای فایل واقعی بده.

`--transport auto` ابتدا مسیر مستقیم HTTPS را می‌آزماید. اگر محیط ایجنت فقط به GitHub دسترسی دارد، مرحلهٔ رمزنگاری‌شده را روی همان Issue می‌گذارد تا Relay آن را به هاست برساند. در چنین محیطی صراحتاً `--transport github --issue ISSUE_NUMBER` بده. فایل پیش‌نمایش ابتدا به Release موقت می‌رود و Relay آن را یک بار به فروشگاه خصوصی سیمرغ منتقل می‌کند؛ پاسخ نهایی دوباره فایل تکراری نمی‌سازد.

فایل نتیجه را با نام معنادار ذخیره کن. برای پاسخ، خلاصه‌ای فارسی و صادقانه بنویس؛ ادعا نکن کاری انجام شده که خروجی آن را نساخته‌ای. اگر آپلود Release به‌خاطر محدودیت شبکهٔ محیط ناموفق بود، فایل‌های کوچک‌تر از ۲۸KB به‌صورت خودکار و از همان مسیر رمزنگاری‌شدهٔ Relay منتقل می‌شوند؛ این موضوع را پنهان نکن و فایل تکراری یا پاسخ جعلی نساز.

```bash
python3 scripts/simorgh_agent_reply.py \
  --issue ISSUE_NUMBER \
  --request-id REQUEST_ID \
  --answer-file /tmp/simorgh-answer.txt \
  --artifact /absolute/path/result.mp4
# یا:
./github-agent/reply.sh --issue ISSUE_NUMBER --request-id REQUEST_ID \
  --answer-file /tmp/simorgh-answer.txt --artifact /absolute/path/result.mp4
```

برای چند فایل، `--artifact` را تکرار کن. برای خروجی بدون فایل، `--artifact` نده؛ اما درخواست رسانه را با متن خالی تحویل نده. در صورت نیاز می‌توانی با `--result-json` فرادادهٔ معتبر مثل `media` یا `summary` اضافه کنی.

## ۳) شرط پذیرش

1. Issue مربوط با پیام `SIMORGH_RELAY_V1 delivery-confirmed` بسته شود.
2. Job اصلی `completed` شود و `bridge.route=assistant` و `bridge.status=answered` داشته باشد.
3. فایل در `result.primary` یا `result.artifacts` باشد و از `/api/files/...` سیمرغ دانلود شود؛ مرحلهٔ ساخت فایل با تصویر/پیش‌نمایش در رابط دیده شود.
4. پاسخ دقیقاً یک بار در همان `conversation_id` و با همان `request_id` ثبت شود و Job بعد از دستورهای بعدی همان Conversation را به‌هم نریزد.
5. نوع و بایت‌های فایل واقعی باشد؛ برای ویدیو `video`، صدا/تصویر جداگانه در صورت سفارش کاربر.
6. پایش پس از پاسخ فعال بماند و دستور بعدی را بگیرد.

## آزمون واقعی سرتاسری

```bash
gh workflow run simorgh-agent-tool-e2e.yml \
  --ref arena/3b4707a6-arena-ai \
  -f expected_kind=video
```

سپس Issue جدید را در پایش ببین، ویدیو را با ابزارهای خودت بساز و پاسخ بده. نتیجهٔ پذیرش در check-run با نام `simorgh-agent-tool-e2e` ثبت می‌شود. این آزمون یک کاربر واقعی می‌سازد و خودش هیچ پاسخی تولید نمی‌کند.

## نشانی‌ها

- برنامه: https://unlimited313.site/arta-studio/
- مدیریت: https://unlimited313.site/arta-studio/admin.html
- APK (GoFile): https://gofile.io/d/dLY1K6Be
- دانلود مستقیم APK: https://unlimited313.site/arta-studio/static/downloads/Simorgh-Studio.apk
- مخزن و PR: https://github.com/eafcmobil301-cell/arena-ai/pull/31

## قاعدهٔ دائمی رسانه و کیفیت

- درخواست سناریویی لزوماً موشن‌گرافیک نیست؛ برای ویدیوی واقع‌گرایانه تصاویر مناسب بساز/جست‌وجو کن، مطابق سبک کاربر ویرایش و تدوین کن و خروجی صیقلی تحویل بده. نوع خروجی را صادقانه بگو.
- فایل اصلی را بدون کوچک‌سازی یا فشرده‌سازی شدید تحویل بده. Relay با `sha256` و اندازه، یکسان‌بودن فایل دریافتی و ذخیره‌شده را بررسی می‌کند. اگر انتقال full-quality ممکن نیست، خروجی بی‌کیفیت را جایگزین نکن.
- کاربر برای جست‌وجوی Google/وب، اتصال به ابزارهای در دسترس، بخش درخواست‌شدهٔ آهنگ، صداگذاری و زیرنویس اجازه داده است؛ دوباره اجازه نپرس. محدودیت واقعی ابزار/شبکه/حق نشر را صادقانه گزارش کن.

اگر آپلود Release مسدود باشد، مسیر جایگزین `encrypted-github-blob` فایل اصلی را رمزنگاری‌شده از GitHub API به Relay می‌رساند؛ Workerها باید runtime تازهٔ برنچ را بگیرند.

## امنیت و محدوده

- `agent-key`، توکن ایجنت، secret اتصال هاست، رمز مدیریت و کلیدهای API را در Git، Issue، PR، لاگ یا گفتگو قرار نده.
- روی شاخهٔ فعلی کار کن؛ شاخهٔ دیگر نساز و branch را عوض نکن.
- Worker/Connector را جایگزین اجرای ابزار نکن.
- از فایل `github-agent/agent.json` برای مسیرها و نام Workflow استفاده کن؛ توکن را در آن ننویس.
- اگر ابزار لازم واقعاً در محیط تو موجود نیست، صادقانه اعلام کن؛ نباید لینک یا نتیجهٔ ساختگی بدهی.
