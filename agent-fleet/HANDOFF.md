# پیام آماده برای ایجنت تازه

این متن را همراه با دسترسی به مخزن برای هر گفتگوی تازه بفرست. فقط عدد slot را برای هر Worker تغییر بده؛ برای اولین Worker `02`، برای بعدی `03` و همین‌طور تا `31`.

```text
به مخزن eafcmobil301-cell/arena-ai روی برنچ arena/3b4707a6-arena-ai وصل شو.
فایل agent-fleet/AGENTS.md را کامل بخوان و دقیقاً اجرا کن.

slot تو 02 است؛ Agent ID تو arena-github-agent-02 خواهد بود.
slot 01 و Relay/Monitor مدیر را دست نزن و هیچ slot دیگری نگیر.
فقط یک Relay و یک Monitor برای slot خودت اجرا کن.

از ریشهٔ مخزن این فرمان را در فرایند دائمی/پس‌زمینه اجرا کن:
python3 agent-fleet/run_agent.py --slot 2

اگر Relay قبلیِ خودت روی همین slot باقی مانده بود، فقط در آن صورت:
python3 agent-fleet/run_agent.py --slot 2 --replace

هیچ Secret یا agent-key را در چت/Git/لاگ قرار نده و مقدار کلید را گزارش نکن.
پیش از اجرا history و messages همان conversation_id را بخوان.
اگر assigned_agent_id با Agent ID تو فرق داشت، آن Job را اجرا نکن.
خروجی واقعی را با ابزارهای خودت بساز و به همان request_id/job_id/conversation_id برگردان.

پس از اتصال، این موارد را گزارش کن:
- slot و agent_id
- branch و github_auth_ok
- agent_key.present=true بدون مقدار کلید
- relay_run_id و relay_url
- SIMORGH_FLEET_AGENT_READY و SIMORGH_MONITOR_READY
- خروجی python3 agent-fleet/run_agent.py --slot 2 --status

صبر کن تا مالک وضعیت پنل مدیریت و Heartbeat تازه را تأیید کند.
Monitor را فعال نگه دار. اگر ابزار لازم را نداری، صادقانه بگو و خروجی جعلی نساز.
```

## چک‌لیست مالک پیش از اعلام «متصل شد»

- [ ] slot متفاوت به هر گفتگو داده شده و slot 01 دست‌نخورده است.
- [ ] Agent روی برنچ درست است و `--status` Relay فعال همان slot را نشان می‌دهد.
- [ ] `SIMORGH_FLEET_AGENT_READY` و `SIMORGH_MONITOR_READY` گزارش شده‌اند.
- [ ] در پنل مدیریت، همان Agent ID با `bridge_enabled=true` و Heartbeat تازه online است.
- [ ] یک Job آزمایشی واقعی فقط توسط همان Agent اجرا شده و پاسخ در همان Conversation ثبت شده است.
- [ ] هیچ Secretی در گزارش، Git، Issue یا PR دیده نمی‌شود.

اتصال واقعی Agent، ظاهرشدن در پنل و load test موازی تا اجرای این مراحل توسط گفتگوی مقصد **در انتظار** است.