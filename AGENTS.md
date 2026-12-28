# سیمرغ — راهنمای ایجنت

این مخزن محصول **سیمرغ (Simorgh)** است. مسیر اصلی اجرا، **Simorgh Agent Bridge** است: دستور کاربر از گفت‌وگو به ایجنت ابزارمند متصل می‌رسد، ایجنت در محیط خودش با ابزارهای واقعی خروجی می‌سازد و نتیجه را در همان Job/Conversation تحویل می‌دهد.

- دستور کامل ایجنت GitHub مدیر: [`github-agent/AGENTS.md`](./github-agent/AGENTS.md)
- راهنمای handoff مدیر: [`github-agent/README.md`](./github-agent/README.md)
- اتصال Workerهای ابزارمند اضافی: [`agent-fleet/AGENTS.md`](./agent-fleet/AGENTS.md)
- پیام آمادهٔ تحویل به هر Agent تازه: [`agent-fleet/HANDOFF.md`](./agent-fleet/HANDOFF.md)
- اجرا بدون تعویض برنچ نشست: [`agent-fleet/bootstrap.py`](./agent-fleet/bootstrap.py)
- Connector/Worker فقط مسیر پشتیبان و برای اتصال Workerهای دیگر است: [`worker-onboarding`](./worker-onboarding)

## قواعد تغییر

- هیچ پاسخ، Job ID، شناسهٔ پیام، فایل یا نتیجهٔ آزمون جعلی نساز.
- پاسخ متنی را جای تصویر/ویدیو/فایل خواسته‌شده تحویل نده؛ خروجی باید واقعی و قابل دانلود باشد.
- `agent-key`، `agent_token`، کلید مغز، رمز مدیریت و هر Secret دیگر را در Git، مرورگر یا گزارش ننویس.
- Worker بدون مغز واقعی نباید Job بگیرد. `test_brain.php` فقط برای آزمون مسیر است.
- تغییرات را روی شاخهٔ فعلی انجام بده؛ شاخه یا مقصد دیگری برای این نشست نساز.
- پاسخ باید در همان Job و Conversation مبدأ ثبت شود. تغییر مسیر خروجی یا ساخت پاسخ محلی جایگزین، پذیرش نیست.
- پل ابزارمند را با یک Worker متنی اشتباه نگیر. `simorgh_agent_relay.py` فقط حمل‌ونقل است و هیچ پاسخی تولید نمی‌کند.

## اجرا و آزمون

```bash
node --test arta_worker/tests/integration.test.mjs
python3 -m py_compile \
  scripts/simorgh_agent_relay.py \
  scripts/simorgh_agent_monitor.py \
  scripts/simorgh_agent_reply.py \
  scripts/simorgh_agent_key_bootstrap.py \
  scripts/simorgh_agent_tool_e2e.py \
  scripts/agent_relay_crypto.py \
  agent-fleet/run_agent.py \
  agent-fleet/bootstrap.py

python3 -m pytest -q \
  scripts/tests/test_agent_artifact_fallback.py \
  scripts/tests/test_agent_fleet.py
```

برای رفت‌وبرگشت واقعی ابزارمند، Workflow `Simorgh Agent Tool E2E` را اجرا کن، سپس دستور را در محیط ایجنت انجام بده و با `github-agent/AGENTS.md` پاسخ و artifact را برگردان.

## نشانی‌ها

- برنامه: https://unlimited313.site/arta-studio/
- مدیریت: https://unlimited313.site/arta-studio/admin.html
- APK (GoFile): https://gofile.io/d/dLY1K6Be
- دانلود مستقیم APK: https://unlimited313.site/arta-studio/static/downloads/Simorgh-Studio.apk
- مخزن و PR: https://github.com/eafcmobil301-cell/arena-ai/pull/31
