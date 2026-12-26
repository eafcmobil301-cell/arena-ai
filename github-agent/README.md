# ایجنت GitHub سیمرغ

این پوشه برای گفتگویی است که دسترسی GitHub به مخزن `eafcmobil301-cell/arena-ai` را فعال کرده است. ایجنت با خواندن همین پوشه می‌تواند یک **Worker واقعی و احرازهویت‌شده** را روی GitHub Actions اجرا کند؛ پاسخ از یک LLM واقعی بیرونی می‌آید و در همان Job و Conversation سیمرغ ثبت می‌شود.

## اجرا در گفتگوی جدید

1. دسترسی GitHub به همین مخزن را در گفتگو فعال کن.
2. این دستور را بده:

   > فایل `github-agent/AGENTS.md` را بخوان، ایجنت GitHub را اجرا کن و یک رفت‌وبرگشت واقعی را تا دریافت پاسخ در همان Conversation تأیید کن.

3. ایجنت باید workflow **Simorgh GitHub Agent** را با `self_test=true` اجرا کند:

   ```bash
   gh workflow run simorgh-github-agent.yml \
     --ref arena/3b4707a6-arena-ai \
     -f self_test=true -f run_seconds=280
   ```

4. نتیجه باید شامل `agent_online=true`، `worker_id=arena-github-agent-01` و `same_conversation=true` باشد. صرف آنلاین‌شدن یا گرفتن Job کافی نیست.

## اجراهای عادی

Workflow زمان‌بندی‌شده هر پنج دقیقه یک Connector واقعی با `max_runtime=280` اجرا می‌کند. در اجرای دستی، `self_test=false` یعنی فقط Worker فعال می‌ماند و پیام آزمایشی ساخته نمی‌شود.

## امنیت

- توکن ایجنت در فضای محافظت‌شدهٔ cPanel خارج از `public_html` نگه داشته می‌شود و فقط هنگام اجرا به محیط موقت Workflow منتقل می‌شود؛ آن را در Git، issue، PR، log یا گفتگو قرار نده.
- Workflow برای مغز از Pollinations استفاده می‌کند و هیچ کلید مدیریت یا Secret اضافه‌ای لازم ندارد.
- هیچ پاسخ ساختگی تولید نمی‌شود. Connector بدون مغز واقعی Job نمی‌گیرد.
- برای چرخش توکن، ایجنت `arena-github-agent-01` را در پنل مدیریت حذف/دوباره ثبت کن و Secret را به‌روزرسانی کن.

## فایل‌ها

- `AGENTS.md`: دستور اجرا و معیار پذیرش برای ایجنت جدید.
- `self_test.py`: ثبت کاربر، ارسال پیام واقعی، انتظار Job و کنترل پاسخ در Conversation مبدأ.
- `provision_agent.py`: ساخت/چرخش توکن با رمز مدیریت؛ فقط برای مالک و بدون ذخیرهٔ رمز.
- Workflow: `../.github/workflows/simorgh-github-agent.yml`
