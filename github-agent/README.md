# ایجنت GitHub سیمرغ — ابزارمند و اجرایی

این پوشه برای گفتگویی است که GitHub مخزن `eafcmobil301-cell/arena-ai` را در اختیار دارد. نسخهٔ قبلی این handoff فقط یک Connector با مغز متنی روشن می‌کرد. نسخهٔ تازه **پل اجرایی سیمرغ** را برمی‌گرداند: دستور واقعی کاربر به محیط ایجنت متصل می‌آید، ایجنت با ابزارهای خودش فایل می‌سازد و نتیجه به همان Job و Conversation برمی‌گردد.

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
- `agent.json`: شناسه‌ها و مسیرهای غیرمحرمانهٔ Bridge.
- `../scripts/simorgh_agent_monitor.py`: دریافت رمزگشایی‌شدهٔ دستورهای واقعی.
- `../scripts/simorgh_agent_reply.py`: ارسال پاسخ و پیوست‌کردن خروجی واقعی به GitHub Release.
- `../scripts/simorgh_agent_relay.py`: انتقال دوطرفه و انتقال فایل به ذخیره‌ساز خصوصی سیمرغ.
- `../.github/workflows/simorgh-agent-bridge.yml`: اجرای دائمی Relay.
- `../.github/workflows/simorgh-agent-tool-e2e.yml`: آزمون واقعی command → artifact → conversation.

## شروع در یک گفتگوی تازه

1. دسترسی GitHub مخزن را فعال کن.
2. فایل `github-agent/AGENTS.md` را از همین شاخه بخوان.
3. Relay را فعال و Monitor را در محیط خودت persistent اجرا کن.
4. `self_test.py` قدیمی را به‌عنوان مدرک ساخت رسانه قبول نکن؛ آن فقط پاسخ متنی Connector را می‌سنجد.
5. برای اثبات ابزار، `Simorgh Agent Tool E2E` را اجرا کن؛ سپس دستور Issue را با ابزارهای خودت انجام بده.

## نشانی‌ها

- برنامه: https://unlimited313.site/arta-studio/
- مدیریت: https://unlimited313.site/arta-studio/admin.html
- APK (GoFile): https://gofile.io/d/dLY1K6Be
- دانلود مستقیم APK: https://unlimited313.site/arta-studio/static/downloads/Simorgh-Studio.apk
- مخزن و PR: https://github.com/eafcmobil301-cell/arena-ai/pull/31

## امنیت

- هیچ Secret در مخزن، Issue، Release، log یا گزارش قرار نمی‌گیرد.
- Issueهای Relay فقط ciphertext احرازهویت‌شده دارند.
- فایل‌های نهایی با `user_id` صاحب گفت‌وگو ثبت و به‌صورت private از `/api/files/...` سرو می‌شوند.
- توکن اختصاصی و کلید Agent در فضای محافظت‌شدهٔ cPanel باقی می‌ماند.
- روی branch فعلی کار کن و آن را force-push نکن.
