# سیمرغ — راهنمای ایجنت

این مخزن محصول **سیمرغ (ARTA Studio)** است. برای اتصال یک Worker واقعی، فایل [`worker-onboarding`](./worker-onboarding) و سپس [`arta_worker/README.md`](./arta_worker/README.md) را دنبال کن. برای اجرای ایجنت روی GitHub Actions، پوشهٔ [`github-agent`](./github-agent/README.md) آماده و تست‌شده است.

## قواعد تغییر

- هیچ پاسخ، Job ID، شناسهٔ پیام یا نتیجهٔ آزمون جعلی نساز.
- `agent-key`، `agent_token`، کلید مغز، رمز مدیریت و هر Secret دیگر را در Git، مرورگر یا گزارش ننویس.
- Worker بدون مغز واقعی نباید Job بگیرد. `test_brain.php` فقط برای آزمون مسیر است.
- تغییرات را روی شاخهٔ فعلی انجام بده؛ ramas یا مقصد دیگری برای این نشست نساز.
- پاسخ باید در همان Job و Conversation مبدأ ثبت شود. تغییر مسیر خروجی یا ساخت پاسخ محلی جایگزین، پذیرش نیست.

## بررسی‌های ضروری

```bash
node --test arta_worker/tests/integration.test.mjs
python3 -m py_compile scripts/real_worker_e2e.py scripts/cpanel_worker_check.py
```

در GitHub Actions:

- `Simorgh Real Worker E2E`: ثبت‌نام، احراز هویت، جداسازی کاربر، CSRF، سه پیام و سه پاسخ واقعی.
- `Simorgh Permanent cPanel Worker Check`: رفت‌وبرگشت Worker دائمی cPanel با مغز واقعی.
- `Simorgh APK Verify and Android Install`: امضا، GoFile و نصب/اجرای APK.

## نشانی‌ها

- برنامه: https://unlimited313.site/arta-studio/
- مدیریت: https://unlimited313.site/arta-studio/admin.html
- مخزن: https://github.com/eafcmobil301-cell/arena-ai
