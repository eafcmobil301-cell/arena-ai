# ایجنت GitHub سیمرغ — ابزارمند و اجرایی

این پوشه برای گفتگویی است که GitHub مخزن `eafcmobil301-cell/arena-ai` را در اختیار دارد. نسخهٔ قبلی این handoff فقط یک Connector با مغز متنی روشن می‌کرد. نسخهٔ تازه **پل اجرایی سیمرغ** را برمی‌گرداند: دستور واقعی کاربر به محیط ایجنت متصل می‌آید، ایجنت با ابزارهای خودش فایل می‌سازد و نتیجه به همان Job و Conversation برمی‌گردد.

> برای اتصال Workerهای ابزارمند بیشتر، از [`agent-fleet/AGENTS.md`](../agent-fleet/AGENTS.md) استفاده کن؛ شناسهٔ `arena-github-agent-01` و این پوشه متعلق به ایجنت مدیر است.

## معماری

```text
Simorgh Web / Android
        │ route=assistant
        ▼
Agent Bridge روی HTTPS سیمرغ
        │ Issue فقط حاوی ciphertext
        ▼
GitHub Actions Relay (transport, no brain)
        │
        ▼
Agent متصل در همین محیط ── ابزارها: جست‌وجو، تصویر، ویدیو، کد، فایل
        │
        └── simorgh_agent_reply.py + --artifact
                    │
                    ▼
         فایل خصوصی /api/files/... در همان Conversation
```

Relay هیچ پاسخ یا نتیجه‌ای نمی‌سازد. Worker متنی فقط fallback وقتی Bridge آفلاین است.

## فایل‌ها

- `AGENTS.md`: دستور اجرایی کامل برای ایجنت تازه؛ این فایل نقطهٔ شروع است.
- `agent.json`: شناسه‌ها و مسیرهای غیرمحرمانهٔ Bridge و شناسهٔ `arena-github-agent-01`.
- `start_monitor.sh`: اجرای پایش با همان Agent ID رله؛ `report_progress.sh`: گزارش مرحله و پیش‌نمایش؛ `reply.sh`: تحویل پاسخ.
- `build_agent_package.py`: ساخت پوشهٔ واقعی و خودکفای `Simorgh-Agent/` و فایل ZIP بدون هیچ Secret.
- `../scripts/simorgh_agent_monitor.py`: دریافت رمزگشایی‌شدهٔ دستورهای واقعیِ تخصیص‌یافته به همین ایجنت.
- `../scripts/simorgh_agent_progress.py`: ثبت مرحله‌های واقعی و بارگذاری پیش‌نمایش تصویر/ویدیو؛ در محیط محدود، با `--transport github --issue` از مسیر رمزنگاری‌شدهٔ Relay.
- `../scripts/simorgh_agent_reply.py`: ارسال پاسخ و انتقال خروجی واقعی؛ ابتدا GitHub Release و در sandboxهای بدون دسترسی به `uploads.github.com`، برای فایل‌های کوچک‌تر از ۲۸KB از مسیر رمزنگاری‌شدهٔ Relay.
- `../scripts/simorgh_agent_relay.py`: انتقال دوطرفه، heartbeat ظرفیت و انتقال فایل به ذخیره‌ساز خصوصی سیمرغ.
- `../.github/workflows/simorgh-agent-bridge.yml`: اجرای دائمی Relay و نقش مدیر ایجنت.
- `../.github/workflows/simorgh-agent-tool-e2e.yml`: آزمون واقعی command → artifact → conversation.

پس از هر build، نسخهٔ واقعی و بدون کلید/رمز در `arta_public/dist/static/downloads/Simorgh-Agent/` و `Simorgh-Agent.zip` ساخته می‌شود؛ روی هاست مسیر `static/downloads/Simorgh-Agent.zip` قابل دانلود است.

## شروع در یک گفتگوی تازه

1. دسترسی GitHub مخزن را فعال کن.
2. فایل `github-agent/AGENTS.md` را از همین شاخه بخوان.
3. Relay را فعال و Monitor را در محیط خودت persistent اجرا کن.
4. `self_test.py` قدیمی را به‌عنوان مدرک ساخت رسانه قبول نکن؛ آن فقط پاسخ متنی Connector را می‌سنجد.
5. برای اثبات ابزار، `Simorgh Agent Tool E2E` را اجرا کن؛ سپس دستور Issue را با ابزارهای خودت انجام بده.

## نشانی‌ها

- برنامه: https://unlimited313.site/arta-studio/
- مدیریت: https://unlimited313.site/arta-studio/admin.html
- پوشه/بستهٔ Agent: https://unlimited313.site/arta-studio/static/downloads/Simorgh-Agent.zip
- APK (GoFile): https://gofile.io/d/dLY1K6Be
- دانلود مستقیم APK: https://unlimited313.site/arta-studio/static/downloads/Simorgh-Studio.apk
- مخزن و PR: https://github.com/eafcmobil301-cell/arena-ai/pull/31

## امنیت

- هیچ Secret در مخزن، Issue، Release، log یا گزارش قرار نمی‌گیرد.
- Issueهای Relay فقط ciphertext احرازهویت‌شده دارند.
- فایل‌های نهایی با `user_id` صاحب گفت‌وگو ثبت و به‌صورت private از `/api/files/...` سرو می‌شوند.
- توکن اختصاصی و کلید Agent در فضای محافظت‌شدهٔ cPanel باقی می‌ماند.
- روی branch فعلی کار کن و آن را force-push نکن.
