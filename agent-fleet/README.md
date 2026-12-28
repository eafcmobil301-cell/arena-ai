# اتصال ایجنت‌های اضافی به سیمرغ

این پوشه یک **بستهٔ reusable onboarding** است: یک گفتگوی تازهٔ Arena/GitHub با گرفتن همین مخزن می‌تواند به یک Worker واقعی و ابزارمند در پنل مدیریت سیمرغ تبدیل شود. مسیر آن با [`github-agent/`](../github-agent/) (ایجنت مدیر `arena-github-agent-01`) فرق دارد؛ Workerها نباید شناسه یا slot مدیر را تکرار کنند.

## محتوای پوشه

- [`AGENTS.md`](./AGENTS.md): دستور کامل اتصال، اجرا، امنیت و شرایط پذیرش؛ نقطهٔ شروع برای Agent تازه.
- [`HANDOFF.md`](./HANDOFF.md): پیام آماده و چک‌لیست کوتاه برای تحویل به Agent بعدی.
- [`fleet.json`](./fleet.json): مخزن، برنچ، slotها، نام Workflow و تنظیمات غیرمحرمانه.
- [`run_agent.py`](./run_agent.py): بررسی برنچ/منبع runtime، گرفتن کلید محافظت‌شده، فعال‌سازی Relay اختصاصی و اجرای Monitor.
- [`bootstrap.py`](./bootstrap.py): اجرای Worker از runtime فقط‌خواندنی برنچ هدف، بدون تعویض برنچ نشست جاری.
- [`../.github/workflows/simorgh-agent-key-bootstrap.yml`](../.github/workflows/simorgh-agent-key-bootstrap.yml) و [`../scripts/simorgh_agent_key_bootstrap.py`](../scripts/simorgh_agent_key_bootstrap.py): مسیر جایگزین و رمزنگاری‌شده برای تحویل کلید وقتی artifact blob در دسترس نیست.
- [`start_agent.sh`](./start_agent.sh): میان‌بر اجرای `run_agent.py`.

هیچ Secretی در این پوشه نیست. `arta_studio/data/` و فایل `agent-key` در `.gitignore` هستند.

## همراه Chrome (اختیاری)

پوشهٔ [`chrome-extension/`](../chrome-extension/) یک افزونهٔ MV3 برای مالک است: با لاگین خود کاربر، گفتگوی Arena Agent می‌سازد، دستور Handoff را با slot مشخص ارسال می‌کند و در قطع‌شدن، با فاصلهٔ محدود پیام وصل‌شدن می‌فرستد. این افزونه Secret یا کوکی نمی‌خواند؛ Selectorهای صفحه را کاربر یک‌بار معرفی می‌کند و وضعیت Workerها را از endpoint فقط‌خواندنی `/api/agents/status` می‌گیرد. نصب و مرزهای آن در [README افزونه](../chrome-extension/README.md) آمده است.

## شروع سریع برای مالک

برای هر گفتگوی تازه یک slot متفاوت بده:

| گفتگو | slot | Agent ID | نام پنل |
|---|---:|---|---|
| مدیر فعلی | 01 | `arena-github-agent-01` | سیمرغ ایجنت GitHub ابزارمند |
| Worker اول | 02 | `arena-github-agent-02` | سیمرغ ایجنت GitHub 02 |
| Worker دوم | 03 | `arena-github-agent-03` | سیمرغ ایجنت GitHub 03 |
| … | … | … | … |
| Worker سی‌ام | 31 | `arena-github-agent-31` | سیمرغ ایجنت GitHub 31 |

سپس مخزن را در اختیار گفتگوی تازه بگذار و پیام [`HANDOFF.md`](./HANDOFF.md) را با slot همان گفتگو برایش بفرست. برای Worker بعدی فقط slot را به `03`، `04` و… تغییر بده.

اگر گفتگو روی برنچ خودکار دیگری است و اجازهٔ تعویض برنچ ندارد، `bootstrap.py` را طبق `HANDOFF.md` اجرا کند. این روش برنچ نشست را تغییر نمی‌دهد و فایل‌ها را به برنچ نامرتبط کپی نمی‌کند؛ runtime فقط‌خواندنی را از `arena/3b4707a6-arena-ai` می‌گیرد. Relay همچنان با `--ref` همان برنچ اجرا می‌شود.

## هر Worker چه چیزی دریافت می‌کند؟

- یک **Agent ID یکتا** و slot غیرتکراری.
- نشست GitHub احرازهویت‌شدهٔ خودش برای Actions و Issueها.
- فایل محلی کلید Bridge با دسترسی `600`؛ ابتدا از artifact محافظت‌شده، و در شبکه‌های بدون دسترسی به blob از تحویل یک‌بارمصرف رمزنگاری‌شده با public key موقت Agent. private key و مقدار کلید در Git/چت قرار نمی‌گیرند.
- یک Relay اختصاصی روی GitHub Actions و یک Monitor محلی با همان Agent ID.
- جداسازی Job و تاریخچه با `assigned_agent_id`، `request_id`، `job_id` و `conversation_id`.

## چه چیزی در پنل مدیریت ظاهر می‌شود؟

پس از شروع Relay و ارسال Heartbeat موفق، Worker به‌صورت خودکار در بخش «ایجنت‌های متصل» ثبت و online می‌شود. نیازی به ساختن دستی Agent یا گذاشتن token در مخزن نیست.

این ظواهر شدن باید **مستقل** تأیید شود:

1. Worker فرمان `--status` را از checkout برنچ هدف یا از `bootstrap.py` اجرا و پیکربندی/Relay فعال را گزارش می‌کند. در runtime مستقل، `branch.mode=standalone`، `source_branch` درست و `branch_changed=false` نیز بررسی می‌شود.
2. Worker خطوط `SIMORGH_FLEET_AGENT_READY` و `SIMORGH_MONITOR_READY` و `relay_url` را گزارش می‌کند.
3. مالک در [پنل مدیریت](https://unlimited313.site/arta-studio/admin.html) online بودن، `bridge_enabled=true` و Heartbeat تازهٔ همان Agent ID را تأیید می‌کند.

تا این سه مورد انجام نشود، Worker را متصل و آماده اعلام نکن.

## ظرفیت و تقسیم کار

- ظرفیت پیش‌فرض هر Worker برابر `1` است.
- Manager سمت سرور ظرفیت و Jobهای فعال را می‌بیند و Job را به خلوت‌ترین Agent می‌دهد.
- `SIMORGH_SKIP_ASSIGNED` یعنی Job متعلق به Agent دیگری است؛ آن را اجرا نکن.
- تعداد slotها تا 31 است؛ این یعنی امکان اتصال 30 Worker علاوه بر مدیر، نه اینکه 30 Worker از قبل ساخته یا online شده باشند.
- بازکردن چند گفتگوی Simorgh روی یک Agent/Bridge فقط چند `conversation_id` می‌سازد و Agent تازه اضافه نمی‌کند.
- افزایش slot یا ظرفیت بدون اجرای واقعی Agent باعث پاسخ موازی نمی‌شود. برای ادعای پشتیبانی از 30 کاربر هم‌زمان باید Agentهای واقعی متصل و load test موازی انجام شود.

## توقف و جایگزینی

- توقف منظم `run_agent.py` با SIGTERM/SIGINT، Monitor را می‌بندد و Relay همان slot را cancel می‌کند.
- اگر نشست ناگهانی قطع شد، همان Worker می‌تواند با `--replace` Relay قبلیِ خودش را جایگزین کند؛ slot دیگران را نگیرد.
- Relay هنگام اجرا هر ۴۵ دقیقه تمدید می‌شود و timeout آن ۶۰ دقیقه است.

## نشانی‌ها

- برنامه: https://unlimited313.site/arta-studio/
- پنل مدیریت: https://unlimited313.site/arta-studio/admin.html
- برنچ: `arena/3b4707a6-arena-ai`
- PR: https://github.com/eafcmobil301-cell/arena-ai/pull/31

## وضعیت اتصال

این پوشه فقط امکان اتصال را فراهم می‌کند. تا زمانی که کاربر آن را به گفتگوی دیگر بدهد و آن گفتگو مراحل را اجرا کند، هیچ Worker تازه‌ای متصل یا online اعلام نمی‌شود.