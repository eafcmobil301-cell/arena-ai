# پیام آماده برای ایجنت تازه

این متن را همراه با دسترسی به مخزن برای هر گفتگوی تازه بفرست. فقط عدد slot را برای هر Worker تغییر بده؛ برای اولین Worker `02`، برای بعدی `03` و همین‌طور تا `31`.

```text
به مخزن eafcmobil301-cell/arena-ai دسترسی داری.
فایل agent-fleet/AGENTS.md را از برنچ arena/3b4707a6-arena-ai کامل بخوان و دقیقاً اجرا کن.

slot تو 02 است؛ Agent ID تو arena-github-agent-02 خواهد بود.
slot 01 و Relay/Monitor مدیر را دست نزن و هیچ slot دیگری نگیر.
فقط یک Relay و یک Monitor برای slot خودت اجرا کن.

اگر نشست تو روی برنچ arena/3b4707a6-arena-ai است، از ریشهٔ مخزن:
python3 agent-fleet/run_agent.py --slot 2

اگر نشست تو روی برنچ دیگری است و نمی‌توانی برنچ را عوض کنی، برنچ را تغییر نده
و شاخهٔ تازه نساز. ابتدا:
mkdir -p /tmp/simorgh-fleet-bootstrap
gh api "repos/eafcmobil301-cell/arena-ai/contents/agent-fleet/bootstrap.py?ref=arena/3b4707a6-arena-ai" --jq .content | base64 -d > /tmp/simorgh-fleet-bootstrap/bootstrap.py

سپس این فرمان را در فرایند دائمی/پس‌زمینه اجرا کن:
python3 /tmp/simorgh-fleet-bootstrap/bootstrap.py --slot 2

اگر Relay قبلیِ خودت روی همین slot باقی مانده بود، فقط در آن صورت از
--replace استفاده کن.

هیچ Secret یا agent-key را در چت/Git/لاگ قرار نده و مقدار کلید را گزارش نکن.
پیش از اجرا history و messages همان conversation_id را بخوان.
اگر assigned_agent_id با Agent ID تو فرق داشت، آن Job را اجرا نکن.
خروجی واقعی را با ابزارهای خودت بساز و به همان request_id/job_id/conversation_id برگردان.

پس از اتصال، این موارد را گزارش کن:
- slot و agent_id
- branch.mode و branch.ok (در runtime مستقل: source_branch و source_commit)
- github_auth_ok
- agent_key.present=true بدون مقدار کلید
- اگر blob artifact مسدود بود، SIMORGH_FLEET_KEY_BOOTSTRAP_REQUEST و موفق‌بودن تحویل رمزنگاری‌شده
- relay_run_id و relay_url
- SIMORGH_FLEET_AGENT_READY و SIMORGH_MONITOR_READY
- خروجی فرمان --status

صبر کن تا مالک وضعیت پنل مدیریت و Heartbeat تازه را تأیید کند.
Monitor را فعال نگه دار. اگر ابزار لازم را نداری، صادقانه بگو و خروجی جعلی نساز.
```

## نکته برای مالک دربارهٔ برنچ

اگر همهٔ گفتگوی تازه روی برنچ خودکار دیگری هستند، لازم نیست برنچ خود را عوض کنند یا کد را به برنچشان کپی کنند. مسیر `bootstrap.py` یک **runtime فقط‌خواندنی از برنچ هدف** در cache محلی می‌سازد و `branch_changed=false` گزارش می‌کند. Relay و Monitor همان کد و همان slot را استفاده می‌کنند.

اگر گفتگو اجازهٔ اجرای حتی این runtime را هم ندارد، باید یک نشست تازه با مبنای `arena/3b4707a6-arena-ai` ساخته شود؛ نباید روی برنچ نامرتبط Relay/Monitor راه انداخت.

## چک‌لیست مالک پیش از اعلام «متصل شد»

- [ ] slot متفاوت به هر گفتگو داده شده و slot 01 دست‌نخورده است.
- [ ] `branch.ok=true` است؛ در runtime مستقل، `source_branch=arena/3b4707a6-arena-ai` و `branch_changed=false` دیده شده است.
- [ ] `--status` مقدار `agent_key.present=true` و Relay فعال همان slot را نشان می‌دهد.
- [ ] `SIMORGH_FLEET_AGENT_READY` و `SIMORGH_MONITOR_READY` گزارش شده‌اند.
- [ ] در پنل مدیریت، همان Agent ID با `bridge_enabled=true` و Heartbeat تازه online است.
- [ ] یک Job آزمایشی واقعی فقط توسط همان Agent اجرا شده و پاسخ در همان Conversation ثبت شده است.
- [ ] هیچ Secretی در گزارش، Git، Issue یا PR دیده نمی‌شود.

اتصال واقعی Agent، ظاهرشدن در پنل و load test موازی تا اجرای این مراحل توسط گفتگوی مقصد **در انتظار** است.