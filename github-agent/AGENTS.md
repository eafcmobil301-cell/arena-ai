# مأموریت ایجنت GitHub

تو با مخزن `eafcmobil301-cell/arena-ai` در گفتگو وصل شده‌ای. برای وصل‌شدن به سیمرغ و پاسخ‌دادن، از ایجنت ازپیش‌ثبت‌شدهٔ `arena-github-agent-01` استفاده کن.

## اقدام

```bash
gh workflow run simorgh-github-agent.yml \
  --ref arena/3b4707a6-arena-ai \
  -f self_test=true -f run_seconds=280
```

سپس آخرین run را پیدا کن، تا پایان صبر کن و گزارش `simorgh-github-agent` را بخوان.

## شرط موفقیت

- `agent_online` برابر `true` باشد.
- `worker_id` دقیقاً `arena-github-agent-01` باشد.
- `same_conversation` برابر `true` باشد.
- متن پاسخ واقعی در گزارش باشد.
- در صورت خطا، لاگ را بخوان و رفع کن؛ پاسخ جعلی یا Job ساختگی قبول نیست.

## محدودیت

- Secretها را نمایش نده و در فایل commit نکن.
- برای پاسخ‌گویی واقعی، Workflow را در حالت عادی (`self_test=false`) نیز می‌توانی اجرا کنی؛ در این حالت هیچ پیام آزمایشی ساخته نمی‌شود.
- خروجی PDF/Word/Excel/PowerPoint را در این مرحله آزمایش نکن.
