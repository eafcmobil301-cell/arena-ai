# اتصال ایجنت‌های اضافی به سیمرغ

این پوشه برای این است که یک گفتگوی تازهٔ Arena/GitHub، با دادن همین مخزن، به یک **Worker واقعی و ابزارمند** در پنل مدیریت سیمرغ تبدیل شود. مسیر آن با `github-agent/` (ایجنت مدیر `arena-github-agent-01`) فرق دارد؛ Workerها نباید شناسهٔ مدیر را تکرار کنند.

## چیزی که هر Worker دریافت می‌کند

- `AGENTS.md`: دستور کامل اتصال و قرارداد اجرای واقعی.
- `fleet.json`: نشانی‌ها، مخزن، برنچ و محدودهٔ slotها.
- `run_agent.py` و `start_agent.sh`: گرفتن کلید محافظت‌شده، فعال‌سازی Relay اختصاصی و اجرای Monitor.

هیچ Secretی در این پوشه نیست. `arta_studio/data/` و فایل `agent-key` در `.gitignore` هستند.

## شروع سریع برای مالک

برای هر گفتگوی تازه یک slot متفاوت بده:

| گفتگو | slot | Agent ID |
|---|---:|---|
| مدیر فعلی | 01 | `arena-github-agent-01` |
| Worker اول | 02 | `arena-github-agent-02` |
| Worker دوم | 03 | `arena-github-agent-03` |
| … | … | … |
| Worker سی‌ام | 31 | `arena-github-agent-31` |

سپس این پیام را به گفتگوی تازه بده:

```text
به مخزن eafcmobil301-cell/arena-ai روی برنچ arena/3b4707a6-arena-ai وصل شو. فایل agent-fleet/AGENTS.md را کامل بخوان و دقیقاً اجرا کن. slot تو 02 است. Relay یا Monitor دیگری روی slot 01 اجرا نکن. پس از اتصال، SIMORGH_FLEET_AGENT_READY و SIMORGH_MONITOR_READY و شناسهٔ Agent را گزارش کن و Monitor را فعال نگه دار. برای هر دستور از تاریخچهٔ همان Conversation استفاده کن و خروجی واقعی را به همان Job/Conversation برگردان. هیچ Secret را در چت یا Git قرار نده.
```

برای Worker بعدی فقط slot را به `03`، `04` و… تغییر بده.

## چه چیزی در پنل مدیریت ظاهر می‌شود؟

به‌محض شروع Relay و ارسال Heartbeat، Worker با نام «سیمرغ ایجنت GitHub 02» و… به‌صورت خودکار در پنل ثبت و online می‌شود. نیازی به ساختن دستی Agent نیست. Runner Relay را هر ۴۵ دقیقه تمدید و هنگام توقف منظم آن را کنسل می‌کند. اگر نشست ناگهان از بین برود، Relay حداکثر تا ۶۰ دقیقه باقی می‌ماند؛ `--replace` آن slot را آزاد می‌کند.

اگر نشست قبلی بدون توقف منظم قطع شده باشد، همان Worker می‌تواند با `--replace` Relay قبلیِ خودش را جایگزین کند؛ slot دیگران را نگیرد.

## ظرفیت و تقسیم کار

- ظرفیت پیش‌فرض هر Worker برابر `1` است.
- Manager سمت سرور ظرفیت و Jobهای فعال را می‌بیند و Job را به خلوت‌ترین Agent می‌دهد.
- تعداد slotها تا 31 است؛ این یعنی امکان اتصال 30 Worker علاوه بر مدیر، نه اینکه 30 Worker از قبل ساخته یا online شده باشند.
- افزایش slot یا ظرفیت بدون اجرای واقعی Agent باعث پاسخ موازی نمی‌شود. برای ادعای پشتیبانی از 30 کاربر هم‌زمان باید Agentهای واقعی متصل و load test انجام شود.

## نشانی‌ها

- برنامه: https://unlimited313.site/arta-studio/
- پنل مدیریت: https://unlimited313.site/arta-studio/admin.html
- برنچ: `arena/3b4707a6-arena-ai`
- PR: https://github.com/eafcmobil301-cell/arena-ai/pull/31