# Connector واقعی Worker سیمرغ

این پوشه ترانسپورت دائمی Worker است، نه مغز مصنوعی و نه نمایشگر وضعیت. `connector.php` یک فرآیند واقعی PHP 8.1+ است که:

1. با کلید سراسری سرور یا توکن اختصاصی Agent احراز هویت می‌شود.
2. Agent را با ظرفیت و اطلاعات میزبان ثبت می‌کند.
3. Heartbeat می‌فرستد و Agent را در مدیریت فعال نشان می‌دهد.
4. Jobهای تخصیص‌یافته را از Dispatcher می‌گیرد و روی همان `conversation_id` پاسخ می‌دهد.
5. هنگام کار طولانی، Lease و فرمان را تمدید می‌کند.
6. در صورت خطا Job را آزاد می‌کند؛ Lease منقضی‌شده به Worker دیگر منتقل می‌شود.
7. فرمان‌های مدیریت، جلسهٔ فوری همهٔ ایجنت‌ها، جلسهٔ یک‌به‌یک کاربر و سفارش تولید محتوا را پردازش می‌کند.

## پیش‌نیازها

- PHP 8.1 CLI با `curl` و `json`؛ برای `brain_command` به `proc_open` هم نیاز است.
- HTTPS معتبر برای `base_url`؛ `verify_tls` را در تولید غیرفعال نکنید.
- یک مغز واقعی: API سازگار با OpenAI/OpenRouter، API مستقل Agent، یا یک فرمان محلی.
- کلید مغز در `brain_api_key` یا متغیر `OPENROUTER_API_KEY`/`OPENAI_API_KEY`؛ در استقرار cPanel این کلید از بخش «تنظیمات → مغز Worker دائمی» مدیریت وارد می‌شود.
- دسترسی به کلید سراسری `agent-key` روی سرور **فقط برای ثبت اولیه**، یا توکنی که از بخش «ثبت ایجنت» مدیریت گرفته شده است.

بدون مغز واقعی، Connector اجرا نمی‌شود و پاسخ ساختگی تولید نمی‌کند. این ترانسپورت به‌تنهایی هوش یا بیداری دائمی ایجاد نمی‌کند؛ برای پاسخ خودکار باید فرآیند همیشه اجرا شود و مغز پیکربندی‌شده در دسترس باشد.

## نصب روی cPanel

این پوشه را **خارج از `public_html`** قرار دهید، مثلاً:

```text
/home/unsite/arta-worker/
```

سپس:

```bash
cp worker.config.example.json worker-01.json
chmod 600 worker-01.json
php connector.php --config worker-01.json --register-only
php connector.php --config worker-01.json --once
```

`base_url` باید دقیقاً آدرس عمومی برنامه باشد، مثلاً:

```text
https://unlimited313.site/arta-studio
```

`agent_key` در نصب فعلی از فایل دادهٔ خارج از وب‌روت خوانده می‌شود:

```text
/home/unsite/arta-studio-data-3b4707a6/agent-key
```

این فایل را در Git، مرورگر یا گفت‌وگو قرار ندهید. در `worker-01.json` فقط `agent_key_file` نگه داشته می‌شود. پس از ثبت و دریافت `agent_token`، می‌توانید `agent_key`/`agent_key_file` را از تنظیمات Worker حذف کنید؛ توکن در `state_file` با دسترسی `0600` نگه داشته می‌شود. برای چرخش توکن از `--rotate-token` همراه با کلید سراسری استفاده کنید.

### استقرار خودکار cPanel

Workflow امن `arta-worker-deploy.yml` فقط در پوشهٔ جدید/متعلق به سیمرغ `/home/unsite/arta-worker` فایل می‌گذارد، `worker-01.json` را می‌سازد و Cron هر دقیقه را ثبت می‌کند. فرمان Cron فقط `/usr/bin/php /home/unsite/arta-worker/worker-cron.php` است؛ `worker-cron.php` قفل هم‌زمانی می‌گیرد و تا پیکربندی مغز واقعی، بدون گرفتن Job خارج می‌شود. پس از واردکردن API Key در مدیریت، همان Cron Worker را در کمتر از حدود یک دقیقه آنلاین می‌کند. `worker-brain.php` کلید را از `ARTA_DATA_DIRECTORY/worker-brain.json` با دسترسی محدود می‌خواند و کلید هرگز به مرورگر برنمی‌گردد.

## مغز Worker

### OpenAI/OpenRouter

```json
{
  "brain": "openai",
  "brain_url": "https://openrouter.ai/api/v1/chat/completions",
  "brain_api_key": "REAL_KEY",
  "brain_model": "openai/gpt-4o-mini"
}
```

### Agent API اختصاصی

`brain: "http"` یک POST شامل `messages`، `request` و `agent` ارسال می‌کند. پاسخ باید در یکی از فیلدهای `answer`، `response`، `text`، `content` یا قالب `choices[0].message.content` باشد.

### فرآیند محلی

```json
{
  "brain": "command",
  "brain_command": "/usr/bin/php /home/unsite/arta-worker/my_brain.php"
}
```

ورودی stdin و خروجی stdout به‌ترتیب JSON و متن پاسخ هستند. `test_brain.php` فقط برای آزمون مسیر است و نباید به‌عنوان مغز تولید استفاده شود.

## اجرای دائمی

### سرور دارای systemd

```bash
cp simorgh-worker.service.example /etc/systemd/system/simorgh-worker-01.service
systemctl daemon-reload
systemctl enable --now simorgh-worker-01
systemctl status simorgh-worker-01
```

### cPanel بدون systemd

`max_runtime` را روی `55` و Cron را مطابق `cpanel-cron.example` روی هر دقیقه بگذارید. Cron فقط فرآیند bounded را دوباره اجرا می‌کند؛ خود پاسخ‌ها را جعلی نمی‌سازد. برای ظرفیت بیشتر، چند Worker با `agent_id`، `state_file` و `log_file` جدا راه‌اندازی کنید. هر Worker هم‌زمان یک Job را امن پردازش می‌کند؛ ظرفیت اعلام‌شده را متناسب با منابع واقعی تنظیم کنید.

## API مورد استفاده

- `POST /api/agent/register` — ثبت/چرخش توکن با `X-ARTA-Agent-Key`
- `POST /api/agent/heartbeat` — Heartbeat، تمدید Lease، دریافت فرمان و جلسه
- `GET /api/agent/inbox` — Jobهای تخصیص‌یافته به این Worker
- `POST /api/agent/requests/{id}/claim` — گرفتن Job و دریافت Lease
- `POST /api/agent/requests/{id}/respond` — ثبت پاسخ در همان گفت‌وگو
- `POST /api/agent/requests/{id}/release` — آزادسازی و تلاش روی Worker دیگر
- `POST /api/agent/commands/{id}/respond` — پاسخ فرمان/جلسه/محتوا

## Dispatcher

Dispatcher سمت سرور در `arta_public/platform.php` این موارد را انجام می‌دهد:

- Worker Registry با توکن SHA-256 و Heartbeat چهل‌وپنج‌ثانیه‌ای
- ظرفیت و `active_jobs` برای هر Worker
- مسیریابی چسبان کاربر/گفت‌وگو به آخرین Worker موفق
- تخصیص `least_loaded` و Failover
- Lease صدوهشتادثانیه‌ای، تمدید با Heartbeat و حداکثر سه تلاش
- جلوگیری از سرقت Job و پاسخ تکراری
- ثبت وضعیت صف، Worker آنلاین و Job ناموفق در مدیریت

مسیر وضعیت مدیریت: `GET /api/admin/dispatcher`

## آزمون و عیب‌یابی

```bash
php -l connector.php
php connector.php --config worker-01.json --register-only
php connector.php --config worker-01.json --once
cat worker-01.log
```

در صفحهٔ مدیریت، بخش «ایجنت‌های متصل» باید Worker را آنلاین و ظرفیت/صف Dispatcher را نشان دهد. برای اثبات رفت‌وبرگشت، از APK یا وب یک پیام بفرستید؛ پیام باید در Inbox همان Worker ظاهر شود و پاسخ در همان Job و Conversation ثبت شود. وضعیت `online` به‌تنهایی اثبات پاسخ‌گویی مغز نیست.

خطاهای رایج:

- `کلید مشترک Agent معتبر نیست`: `agent_key` با فایل سرور یکسان نیست.
- `شناسه یا توکن ایجنت معتبر نیست`: توکن حذف/چرخش شده؛ با `--rotate-token` ثبت کنید.
- `brain_api_key ... تنظیم نشده`: مغز واقعی پیکربندی نشده است.
- Worker آفلاین: Cron/systemd و لاگ را بررسی کنید؛ Heartbeat فقط با اجرای واقعی فرآیند تازه می‌شود.
- Job ناموفق: لاگ brain،Lease و `max_attempts` را بررسی کنید؛ پاسخ ساختگی جایگزین نکنید.