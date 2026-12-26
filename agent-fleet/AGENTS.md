# دستور اتصال ایجنت Worker تازه به سیمرغ

این پوشه برای **ایجنت‌های اضافی** است. ایجنت مدیر `arena-github-agent-01` از `github-agent/AGENTS.md` استفاده می‌کند. اگر قرار است یک گفتگوی تازهٔ Arena/GitHub به‌عنوان Worker به پنل مدیریت اضافه شود، فقط همین فایل را دنبال کن.

## قانون‌های غیرقابل‌مذاکره

- روی برنچ فعلیِ همین نشست کار کن؛ برنچ دیگر نساز و force-push نکن. اگر برنچ فعلی `arena/3b4707a6-arena-ai` نیست، وضعیت را گزارش کن و از کاربر بخواه نشست را روی برنچ درست بسازد.
- `arena-github-agent-01` متعلق به مدیر است؛ آن را برای Worker استفاده نکن.
- هر Worker باید **slot و Agent ID یکتا** داشته باشد. دو گفتگوی هم‌زمان با یک slot اجرا نکن.
- Relay و Monitor را دوبار برای یک slot اجرا نکن. اگر slot اشغال بود، slot دیگر بگیر یا با `--replace` نشست قبلیِ خودت را جایگزین کن.
- هیچ کلید، توکن، رمز یا Secret را در Git، Issue، PR، لاگ یا گفتگو قرار نده. `agent-key` فقط از artifact محافظت‌شده خوانده می‌شود.
- خروجی، Job ID، لینک، مرحلهٔ پیشرفت یا نتیجهٔ جعلی نساز. Relay فقط حمل‌ونقل است؛ پاسخ را با ابزارهای واقعی خودت بساز.
- پاسخ و artifact باید به همان `request_id`، `job_id` و `conversation_id` مبدأ برگردد.

## ۱) slot بگیر

از کاربر یک عدد بین `02` تا `31` بگیر؛ مثلاً:

```text
slot=02
```

Slot 01 رزرو شده است. هر گفتگوی Worker باید slot متفاوت داشته باشد. شناسهٔ متناظر چنین است:

```text
arena-github-agent-02
```

## ۲) کلید و اتصال را بساز

از ریشهٔ مخزن، این فرمان را در **ابزار فرایند دائمی/پس‌زمینه** اجرا کن، نه به‌صورت یک فرمان مسدودشونده در bash:

```bash
python3 agent-fleet/run_agent.py --slot 2
# یا:
./agent-fleet/start_agent.sh --slot 2
```

اگر نشست قبلیِ خودت روی همان slot قطع شده و Relay قدیمی هنوز فعال است:

```bash
python3 agent-fleet/run_agent.py --slot 2 --replace
```

این اسکریپت:

1. کلید را از artifact موفق `simorgh-agent-key` می‌خواند؛ اگر نبود، Secret جدید نمی‌سازد و در گفتگو کلید نمی‌خواهد.
2. یک Relay اختصاصی روی GitHub Actions برای همان slot فعال می‌کند. این Relay به cPanel و هاست دسترسی دارد؛ محیط Arena فقط با GitHub صحبت می‌کند.
3. Monitor را با همان Agent ID اجرا می‌کند.
4. هنگام توقف منظم، Relay را cancel می‌کند تا ایجنت آفلاین در پنل به‌صورت online باقی نماند. Runner هر ۴۵ دقیقه Relay را تمدید می‌کند؛ اگر نشست به‌شکل غیراصولی از بین برود، Relay حداکثر تا timeout خودش (۶۰ دقیقه) ممکن است online بماند و `--replace` آن را پاک می‌کند.

منتظر این خطوط باش:

```text
SIMORGH_FLEET_KEY_READY
SIMORGH_FLEET_AGENT_READY
SIMORGH_MONITOR_READY
```

پس از اولین Heartbeat، ایجنت به‌صورت خودکار در بخش «ایجنت‌های متصل» پنل مدیریت دیده می‌شود. نیازی به ساخت دستی Agent یا گذاشتن token در مخزن نیست.

## ۳) دستور واقعی را انجام بده

برای هر خط:

```text
SIMORGH_REQUEST {json}
```

این فیلدها را بخوان:

- `issue_number`: Issue رمزنگاری‌شده برای پاسخ
- `request_id`: شناسهٔ درخواست
- `job_id`: Job اصلی
- `conversation_id`: گفتگوی مبدأ
- `message`: دستور فعلی کاربر
- `history` و `messages`: سیاق همان گفتگو؛ پیش از اجرا حتماً بخوان
- `assigned_agent_id`: باید با Agent ID خودت برابر باشد

اگر `assigned_agent_id` دیگری بود، آن Job را اجرا نکن. Manager سمت سرور ظرفیت و Jobهای فعال را می‌بیند و فقط به خلوت‌ترین ایجنت تخصیص می‌دهد.

با ابزارهای واقعی خودت کار را انجام بده و فقط مرحله‌های واقعی را گزارش کن:

```bash
python3 scripts/simorgh_agent_progress.py \
  --issue ISSUE_NUMBER --request-id REQUEST_ID \
  --agent-id arena-github-agent-02 \
  --transport github \
  --stage image --message "تصویر واقعی ساخته شد؛ در حال ارسال پیش‌نمایش…" \
  --progress 0.72 --artifact /absolute/path/result.png
```

مرحله‌های مجاز: `reading`، `planning`، `searching`، `image`، `video`، `audio`، `coding`، `writing`، `uploading`، `finalizing`، `delivering`.

فایل خروجی واقعی را بساز و تحویل بده:

```bash
python3 scripts/simorgh_agent_reply.py \
  --issue ISSUE_NUMBER --request-id REQUEST_ID \
  --answer-file /tmp/simorgh-answer.txt \
  --artifact /absolute/path/result.png
```

برای چند فایل، `--artifact` را تکرار کن. Relay فایل‌ها را به فروشگاه خصوصی سیمرغ منتقل می‌کند و پاسخ را دقیقاً یک بار در همان Conversation ثبت می‌کند.

## ۴) شرایط پذیرش

1. `SIMORGH_FLEET_AGENT_READY` و `SIMORGH_MONITOR_READY` دیده شده باشد.
2. ایجنت در پنل مدیریت online و `bridge_enabled` باشد.
3. Job فقط به یک Agent تخصیص یابد و Agent دیگر Job او را اجرا نکند.
4. `history` و `messages` همان Conversation در Request دیده شود.
5. فایل واقعی از `/api/files/...` دانلود شود و مرحله/پیش‌نمایش واقعی در UI دیده شود.
6. پاسخ دقیقاً یک بار در همان Conversation ثبت شود و Monitor برای دستور بعدی فعال بماند.

اگر ابزار لازم در محیطت نیست یا Relay/Monitor خطا داد، صادقانه گزارش کن؛ خروجی یا اتصال جعلی نساز.