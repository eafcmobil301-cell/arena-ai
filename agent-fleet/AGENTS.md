# دستور اتصال یک ایجنت Worker تازه به سیمرغ

این پوشه برای **ایجنت‌های اضافی و ابزارمند** است. ایجنت مدیر `arena-github-agent-01` از [`github-agent/AGENTS.md`](../github-agent/AGENTS.md) استفاده می‌کند. اگر قرار است یک گفتگوی تازهٔ Arena/GitHub با گرفتن همین مخزن به پنل مدیریت اضافه شود، فقط همین مسیر را دنبال کن.

## معماری و مرز مسئولیت

```text
Simorgh app / conversation_id
        │  assigned_agent_id = arena-github-agent-NN
        ▼
GitHub Actions Relay همان slot  ← فقط حمل‌ونقل رمزنگاری‌شده و Heartbeat
        │  encrypted GitHub Issue
        ▼
Monitor در محیط همین Agent  → اجرای واقعی با ابزارهای Agent
        │  simorgh_agent_reply.py + artifact واقعی
        ▼
همان request_id / job_id / conversation_id
```

- Relay مغز یا مجری نیست و هیچ پاسخی تولید نمی‌کند.
- Monitor فقط دستورهای تخصیص‌یافته به Agent ID خودش را اجرا می‌کند.
- هر slot فقط **یک Relay** و **یک Monitor** دارد. دو گفتگو با یک slot اجرا نکن.

## قانون‌های غیرقابل‌مذاکره

- روی برنچ `arena/3b4707a6-arena-ai` کار کن؛ برنچ دیگر نساز، force-push نکن و فایل‌ها را به برنچ نامرتبط کپی نکن. `run_agent.py` برنچ را بررسی می‌کند. اگر محدودیت نشست اجازهٔ تعویض برنچ نمی‌دهد، از `bootstrap.py` استفاده کن؛ این روش برنچ نشست را عوض نمی‌کند و runtime را فقط‌خواندنی از برنچ هدف می‌گیرد.
- `arena-github-agent-01` و slot 01 متعلق به مدیر است؛ آن‌ها را برای Worker استفاده نکن.
- هر Worker باید slot و Agent ID یکتا داشته باشد. slot دیگران را نگیر و `--replace` را فقط برای Relay قبلیِ خودت بزن.
- هیچ کلید، توکن، رمز یا Secret را در Git، Issue، PR، لاگ یا گفتگو قرار نده. مقدار `agent-key` را چاپ یا در گزارش ننویس.
- خروجی، Job ID، لینک، مرحلهٔ پیشرفت یا نتیجهٔ جعلی نساز. Relay فقط حمل‌ونقل است؛ پاسخ را با ابزارهای واقعی خودت بساز.
- پیش از اجرا `history` و `messages` همان `conversation_id` را بخوان. پاسخ و artifact باید به همان `request_id`، `job_id` و `conversation_id` مبدأ برگردد.
- اگر `assigned_agent_id` با Agent ID تو برابر نیست، آن Job را اجرا نکن و منتظر Job تخصیص‌یافته به خودت بمان.

## ۱) پیش‌نیاز دسترسی

- دسترسی خواندن/نوشتن لازم به مخزن `eafcmobil301-cell/arena-ai` و امکان اجرای GitHub Actions.
- GitHub CLI احرازهویت‌شده: `gh auth status` باید موفق باشد. این اعتبار متعلق به نشست خود Agent است.
- Python 3 و `git`؛ برای ساخت خروجی، ابزارهای واقعی متناسب با دستور (جست‌وجو، تصویر، ویدیو، کد و…).
- نیازی به رمز cPanel یا Secret هاست در محیط Agent نیست. Relay از Secret محافظت‌شدهٔ GitHub Actions استفاده می‌کند.

## ۲) slot و هویت بگیر

از مالک/مدیر یک عدد بین `02` تا `31` بگیر؛ مثلاً:

```text
slot=02
agent_id=arena-github-agent-02
```

slot 01 رزرو شده است. شناسه باید دقیقاً با Relay و Monitor یکی باشد؛ `run_agent.py` آن را از slot می‌سازد.

### مدل اعتبار، به‌صورت شفاف

- **هویت مسیریابی:** Agent ID یکتای همین slot.
- **اعتبار GitHub:** نشست احرازهویت‌شدهٔ خود Agent برای خواندن/نوشتن Issue و اجرای Workflow.
- **اعتبار حمل‌ونقل Bridge:** فایل محلی `arta_studio/data/public-bridge/agent-key` که از مسیر محافظت‌شده خوانده می‌شود. این Secret مشترک حمل‌ونقل است، نه شناسهٔ Agent؛ آن را در Git/چت کپی نکن و به‌جای آن Secret جعلی نساز.
- دریافت کلید ابتدا از artifact محافظت‌شدهٔ `simorgh-agent-key` انجام می‌شود. اگر sandbox به فضای blob مربوط به artifact دسترسی نداشته باشد، `run_agent.py` به‌صورت خودکار **تحویل رمزنگاری‌شدهٔ یک‌بارمصرف** را اجرا می‌کند: Agent یک جفت‌کلید RSA موقت می‌سازد، فقط public key را می‌فرستد، Workflow کلید Bridge را با RSA-OAEP-SHA256 رمز می‌کند و ciphertext را در یک Issue بسته قرار می‌دهد. private key و کلید Bridge به‌صورت plaintext از sandbox خارج نمی‌شوند.
- Relay روی GitHub Actions همان کلید را از فضای محافظت‌شدهٔ هاست می‌خواند. Monitor برای کار به دسترسی مستقیم به `unlimited313.site` نیاز ندارد؛ فقط GitHub API لازم است. هیچ مقدار کلیدی نباید در خروجی دیده شود.

## ۳) Relay و Monitor را اجرا کن

### الف) اگر نشست روی برنچ هدف است

از ریشهٔ مخزن، این فرمان را در **ابزار فرایند دائمی/پس‌زمینه** اجرا کن، نه به‌صورت یک فرمان مسدودشونده در bash:

```bash
python3 agent-fleet/run_agent.py --slot 2
# یا:
./agent-fleet/start_agent.sh --slot 2
```

### ب) اگر نشست روی برنچ دیگری است و نمی‌توانی برنچ را عوض کنی

برنچ نشست را تغییر نده و شاخهٔ تازه نساز. ابتدا این فرمان یک‌مرحله‌ای را اجرا کن تا `bootstrap.py` از برنچ هدف گرفته شود:

```bash
mkdir -p /tmp/simorgh-fleet-bootstrap
gh api "repos/eafcmobil301-cell/arena-ai/contents/agent-fleet/bootstrap.py?ref=arena/3b4707a6-arena-ai" \
  --jq .content | base64 -d > /tmp/simorgh-fleet-bootstrap/bootstrap.py
```

سپس فرمان بعد را در **ابزار فرایند دائمی/پس‌زمینه** اجرا کن:

```bash
python3 /tmp/simorgh-fleet-bootstrap/bootstrap.py --slot 2
```

`bootstrap.py` فقط `agent-fleet/` و `scripts/` را از tarball همان برنچ هدف در یک cache محلی می‌گیرد، شناسهٔ منبع را در `.simorgh-fleet-runtime.json` ثبت می‌کند و سپس همان `run_agent.py` را اجرا می‌کند. خروجی `SIMORGH_FLEET_BOOTSTRAP_READY` شامل `runtime_root` و `source_commit` است؛ `branch_changed=false` باید دیده شود.

این مسیر هیچ checkout، branch، commit یا push انجام نمی‌دهد. کد را به برنچ نشست خودت کپی نکن و از checkout اشتباه برای اجرا استفاده نکن.

### ج) جایگزینی Relay قبلیِ خودت

اگر نشست قبلیِ **خودت** روی همان slot قطع شده و Relay قدیمی هنوز فعال است، بسته به مسیر اجرا:

```bash
# checkout برنچ هدف:
python3 agent-fleet/run_agent.py --slot 2 --replace

# یا runtime مستقل:
python3 /tmp/simorgh-fleet-bootstrap/bootstrap.py --slot 2 --replace
```

### این اسکریپت چه می‌کند؟

1. در checkout معمولی برنچ فعلی را بررسی می‌کند؛ در runtime مستقل، `source_repository` و `source_branch` ثبت‌شده را با `fleet.json` تطبیق می‌دهد.
2. کلید را ابتدا از artifact موفق `simorgh-agent-key` می‌خواند؛ اگر blob storage در دسترس نبود، از تحویل رمزنگاری‌شدهٔ یک‌بارمصرف استفاده می‌کند. اگر هر دو مسیر شکست بخورند، Secret جدید نمی‌سازد و در گفتگو کلید نمی‌خواهد. فایل موجود را `600` می‌کند.
3. اگر همان slot Relay فعال داشته باشد، بدون `--replace` متوقف می‌شود تا مصرف‌کنندهٔ رقیب ساخته نشود.
4. یک Relay اختصاصی روی GitHub Actions برای همان slot فعال می‌کند.
5. Monitor را با همان Agent ID اجرا می‌کند و هنگام توقف منظم، Relay را cancel می‌کند.
6. Relay را هر ۴۵ دقیقه با Relay جدید جایگزین می‌کند؛ اجرای Relay حداکثر ۶۰ دقیقه است. اگر نشست ناگهانی از بین برود، Relay ممکن است تا timeout باقی بماند و `--replace` همان slot آن را پاک می‌کند.

منتظر این خطوط باش:

```text
# فقط در مسیر runtime مستقل:
SIMORGH_FLEET_BOOTSTRAP_READY

SIMORGH_FLEET_KEY_READY
SIMORGH_FLEET_AGENT_READY
SIMORGH_MONITOR_READY
```

`SIMORGH_FLEET_AGENT_READY` به‌تنهایی مدرک اتصال کامل نیست؛ Heartbeat و پنل مدیریت را هم بررسی کن.

## ۴) پیکربندی، Heartbeat و پنل را مستقل بررسی کن

### الف) وضعیت محلی و Relay

```bash
# checkout برنچ هدف:
python3 agent-fleet/run_agent.py --slot 2 --status

# runtime مستقل:
python3 /tmp/simorgh-fleet-bootstrap/bootstrap.py --slot 2 --status
```

این فرمان Monitor جدید نمی‌سازد و Secret را چاپ نمی‌کند. خروجی باید نشان دهد:

- `branch.ok=true`؛ در runtime مستقل `branch.mode=standalone` و `source_branch` و `source_commit` هم باید با برنچ هدف بخواند.
- `github_auth_ok=true`
- `agent_key.present=true` و `value_exposed=false`
- `relay.active` با `displayTitle` برابر `Simorgh Agent Bridge slot 02` و وضعیت `in_progress`/`queued`

آدرس `relay.active.url` را در گزارش handoff بیاور. `--status` کد خروج `0` فقط برای پیکربندی و Relay فعال برمی‌گرداند؛ هنوز به‌تنهایی مدرک Heartbeat یا تحویل Job نیست.

### ب) Heartbeat و پنل مدیریت

پس از اولین Heartbeat موفق، Relay در لاگ خود رکورد `heartbeat ok` با `agent_id`، `at`، `online` و `bridge_enabled` می‌نویسد. بااین‌حال، در حین اجرای Workflow ممکن است لاگ کامل در دسترس نباشد؛ مدرک زنده و مستقل، پنل مدیریت است.

مالک/مدیر در [پنل مدیریت](https://unlimited313.site/arta-studio/admin.html)، بخش «ایجنت‌های متصل»، باید این موارد را ببیند:

- نام `سیمرغ ایجنت GitHub 02` و شناسهٔ `arena-github-agent-02`
- وضعیت `online` و `bridge_enabled=true`
- ظرفیت واقعی `1` و `active_jobs` سازگار با Jobهای همین Agent
- `last_heartbeat` تازه (حداکثر حدود ۴۵ ثانیه)

Worker به رمز مدیریت نیاز ندارد و نباید برای ورود به پنل درخواست Secret کند. Worker وضعیت آماده‌بودن و Relay را گزارش می‌کند؛ مالک وضعیت پنل را تأیید می‌کند.

## ۵) دستور واقعی را انجام بده

برای هر خط:

```text
SIMORGH_REQUEST {json}
```

فیلدها:

- `issue_number`: Issue رمزنگاری‌شده برای پاسخ
- `request_id`: شناسهٔ درخواست
- `job_id`: Job اصلی
- `conversation_id`: گفتگوی مبدأ
- `message`: دستور فعلی کاربر
- `history` و `messages`: سیاق همان گفتگو؛ پیش از اجرا حتماً بخوان
- `assigned_agent_id`: باید با Agent ID خودت برابر باشد
- `file_id` و `subtitle_file_id`: ورودی کاربر، اگر وجود داشته باشد

با ابزارهای واقعی خودت کار را انجام بده و فقط مرحله‌های واقعی را گزارش کن.

اگر از `bootstrap.py` استفاده کرده‌ای، `runtime_root` را از خروجی `SIMORGH_FLEET_BOOTSTRAP_READY` بردار و فرمان‌های زیر را با مسیرهای مطلق `$RUNTIME_ROOT/scripts/...` اجرا کن؛ فایل‌های artifact را هم با مسیر مطلق بده. در checkout معمولی همان `scripts/...` درست است.

```bash
python3 scripts/simorgh_agent_progress.py \
  --issue ISSUE_NUMBER --request-id REQUEST_ID \
  --agent-id arena-github-agent-02 \
  --transport github \
  --stage searching --message "در حال جست‌وجو و بررسی منابع…" \
  --progress 0.30
```

برای پیش‌نمایش تصویر/ویدیو/صدا:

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

برای چند فایل، `--artifact` را تکرار کن. Relay فایل‌ها را به فروشگاه خصوصی سیمرغ منتقل می‌کند و پاسخ در همان Conversation ثبت می‌شود. اگر `--agent-key-file` سفارشی استفاده کرده‌ای، همان مسیر را به `progress` و `reply` هم بده.

### سه قاعدهٔ دائمی رسانه و کیفیت

1. **هر درخواست سناریویی، موشن‌گرافیک پرزرق‌وبرق نیست.** برای ویدیوی واقع‌گرایانه چند تصویر مناسب و باکیفیت بساز (`generate_image`) یا در صورت نیاز جست‌وجو کن؛ سپس بر اساس سبک کاربر کادربندی، رنگ، حرکت کنترل‌شده، گذار، صدا و زیرنویس را تدوین کن. خروجی باید صیقلی و «خیلی ناب» باشد. نوع خروجی را صادقانه اعلام کن: مونتاژ تصاویر، موشن‌گرافیک یا AI video. انیمیشن ساده جای ویدیوی واقع‌گرایانه را نگیرد.
2. **کیفیت در تحویل افت نمی‌کند.** فایل اصلی را با همان ابعاد، FPS، مدت و بایت‌های اصلی تحویل بده. کوچک‌سازی، کاهش FPS یا فشرده‌سازی شدید برای عبور از محدودیت شبکه ممنوع است. Relay پیش از ذخیره، `sha256` را با فایل دریافتی می‌سنجد و حجم فایل ذخیره‌شده را بررسی می‌کند. اگر مسیر full-quality در دسترس نیست، نسخهٔ بی‌کیفیت را جایگزین نکن و تحویل را موفق اعلام نکن.
3. **اجازهٔ عملیاتی کاربر برای کارهای رسانه‌ای ثابت است.** برای جست‌وجوی لازم در Google/وب، اتصال به ابزار خارجی در دسترس، گرفتن فقط بخش درخواست‌شده از آهنگ، گذاشتن آن روی ویدیو و ساخت زیرنویس دوباره اجازه نپرس. با ابزارهای واقعی کار کن، محدودیت حق نشر/مجوز منبع را رعایت کن و فایل واقعی را با `--artifact` تحویل بده. اگر ابزار یا شبکه واقعاً در دسترس نیست، دقیق گزارش کن؛ خروجی جعلی نساز.

اگر `uploads.github.com` در sandbox مسدود باشد، `simorgh_agent_reply.py` فایل‌های بزرگ‌تر از data URL کوچک را به‌صورت رمزنگاری‌شده و بدون نام از مسیر GitHub Git Blob می‌فرستد. Relay همان بایت‌های اصلی را از `github-blob://` برمی‌دارد و پس از احراز صحت به فروشگاه خصوصی سیمرغ می‌برد؛ بنابراین دیگر برای کیفیت، فایل را کوچک نکن. برای استفاده از این مسیر، runtime را از تازه‌ترین commit برنچ هدف بگیر.

## ۶) توقف و تعویض

- فرایند `run_agent.py` را با SIGTERM/SIGINT متوقف کن تا Monitor بسته و Relay همان slot cancel شود.
- صرفاً بستن گفتگو ممکن است Relay را تا timeout نگه دارد. در شروع بعدی روی همان slot از `--replace` استفاده کن.
- برای آزادسازی slot، Monitor دیگری روی همان Agent ID اجرا نکن و Relay فعال دیگران را cancel نکن.

## ۷) شرایط پذیرش

1. `SIMORGH_FLEET_KEY_READY`، `SIMORGH_FLEET_AGENT_READY` و `SIMORGH_MONITOR_READY` دیده شده باشد.
2. `--status` برنچ درست، کلید موجود و Relay فعال همان slot را نشان دهد.
3. مالک در پنل مدیریت online بودن، `bridge_enabled=true` و Heartbeat تازهٔ همان Agent ID را تأیید کند.
4. Job فقط به یک Agent تخصیص یابد؛ Agentهای دیگر با `SIMORGH_SKIP_ASSIGNED` آن را رد کنند و Job او را اجرا نکنند.
5. `history` و `messages` همان Conversation در Request دیده شود؛ پاسخ و فایل دقیقاً در همان Conversation ثبت شود.
6. فایل واقعی از `/api/files/...` دانلود شود و مرحله/پیش‌نمایش واقعی در UI دیده شود.
7. Monitor برای دستور بعدی فعال بماند.

## ۸) مرز ادعای ظرفیت

- slotها فقط ظرفیت **امکان** اتصال را مشخص می‌کنند. slot 02 تا 31 یعنی 30 Worker علاوه بر مدیر، نه 30 Worker از پیش متصل.
- بازکردن گفتگوی Arena، کپی فایل یا زیادکردن عدد ظرفیت، Agent متصل جدید نمی‌سازد.
- پیش از ادعای پشتیبانی از 30 کاربر هم‌زمان باید Agentهای واقعی مستقل آنلاین شوند، جداسازی مسیریابی با `conversation_id` و `job_id` آزموده شود و یک load test واقعی موازی انجام شود.

## عیب‌یابی صادقانه

- `Could not load the protected Agent key`: هر دو مسیر artifact و تحویل رمزنگاری‌شده شکست خورده‌اند. بخش `artifact:` و `encrypted bootstrap:` خطا را گزارش کن. اگر artifact موجود است ولی دانلود با EOF/blob شکست می‌خورد، محدودیت شبکه است؛ تحویل رمزنگاری‌شده باید مسیر جایگزین باشد. Secret جایگزین در چت نساز.
- `encrypted key bootstrap timed out`: Workflow `simorgh-agent-key-bootstrap.yml` یا Issue ciphertext را بررسی کن؛ کلید را دوباره درخواست نکن و آن را در چت وارد نکن.
- `slot ... already has active Relay`: slot اشغال است؛ slot دیگر بگیر یا فقط اگر نشست قبلی خودت بود `--replace` بزن.
- `current branch is ...`: برنچ اشتباه است؛ روی برنچ اعلام‌شده checkout کن.
- `SIMORGH_MONITOR_ERROR`: خطا را گزارش کن؛ با Monitor دوم یا Agent ID جعلی آن را پنهان نکن.
- Agent در پنل busy می‌ماند ولی Job فعالی ندارد: Relay تازه `active_jobs` را از inbox سمت سرور می‌گیرد، نه از Issueهای قدیمی. اگر Issue حمل‌ونقلِ یک Job که به Agent دیگری منتقل شده هنوز باز است، آن را به‌عنوان transport کهنه ببند؛ Job یا Conversation را حذف نکن.
- اگر ابزار لازم واقعاً در محیطت نیست، صادقانه اعلام کن؛ خروجی یا اتصال جعلی نساز.

## گزارش handoff مورد انتظار از Worker

```text
slot:
agent_id:
branch:
github_auth_ok: true/false
agent_key.present: true/false   (بدون مقدار کلید)
relay_run_id:
relay_url:
SIMORGH_FLEET_AGENT_READY: yes/no
SIMORGH_MONITOR_READY: yes/no
management_panel_status: owner confirmed / pending
last_heartbeat: ...
notes:
```

هیچ Secret یا مقدار کلیدی در این گزارش قرار نده.