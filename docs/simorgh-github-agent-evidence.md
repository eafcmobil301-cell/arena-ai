# Simorgh GitHub Agent — واقعی‌ترین شاهد اجرا

Run موفق: https://github.com/eafcmobil301-cell/arena-ai/actions/runs/51873380557
Branch: `arena/5989c4d3-arena-ai` · Agent: `arena-github-agent-01` · Workflow: `Simorgh GitHub Agent`

| مقدار | نتیجه |
|---|---|
| agent_online | true |
| worker_id | arena-github-agent-01 |
| conversation_id | 977232b221b9f7e6 |
| request_id | df65f4fd51480a2d |
| job_id | 56dd8e1159e58361 |
| same_conversation | true |
| answer_characters | 161 |

## پاسخ واقعی LLM

لامپ LED از نوع د bargain (PAKWN) funcionamiento است که باعث می‌شود توان مصرفی آن بسیار کمتر از لامپ‌های traditional باشد. این باعث می‌شود مصرف برق کمی کمتر شود.

## لاگ Connector (گرفتن و کامل‌کردن همان Job)

```
[2026-12-26T00:50:53Z] Simorgh Worker Connector 1.0.0 شروع شد؛ Agent=arena-github-agent-01؛ brain=pollinations
[2026-12-26T00:50:59Z] Job df65f4fd51480a2d گرفته شد؛ مدل simorgh-1 و 1 پیام.
[2026-12-26T00:51:06Z] Job df65f4fd51480a2d با پاسخ واقعی brain کامل شد.
```

## شاهد خام (بدون مقدار حساس)

```json
{
  "self_test": true,
  "report": {
    "agent_id": "arena-github-agent-01",
    "transport": "GitHub Actions PHP Connector",
    "checks": {
      "agent_online": true,
      "message": {
        "conversation_id": "977232b221b9f7e6",
        "request_id": "df65f4fd51480a2d",
        "job_id": "56dd8e1159e58361"
      },
      "worker_id": "arena-github-agent-01",
      "same_conversation": true,
      "answer": "لامپ LED از نوع د bargain (PAKWN) funcionamiento است که باعث می‌شود توان مصرفی آن بسیار کمتر از لامپ‌های traditional باشد. این باعث می‌شود مصرف برق کمی کمتر شود.",
      "answer_characters": 161
    },
    "test_account": {
      "email": "simorgh-real-worker-github-1798246254-8a6231@example.com"
    },
    "ok": true
  },
  "agent_log_tail": "[2026-12-26T00:50:53Z] Simorgh Worker Connector 1.0.0 شروع شد؛ Agent=arena-github-agent-01؛ brain=pollinations\n[2026-12-26T00:50:59Z] Job df65f4fd51480a2d گرفته شد؛ مدل simorgh-1 و 1 پیام.\n[2026-12-26T00:51:06Z] Job df65f4fd51480a2d با پاسخ واقعی brain کامل شد.\n",
  "stdout_tail": "[2026-12-26T00:50:53Z] Simorgh Worker Connector 1.0.0 شروع شد؛ Agent=arena-github-agent-01؛ brain=pollinations\n[2026-12-26T00:50:59Z] Job df65f4fd51480a2d گرفته شد؛ مدل simorgh-1 و 1 پیام.\n[2026-12-26T00:51:06Z] Job df65f4fd51480a2d با پاسخ واقعی brain کامل شد.\n",
  "selftest_log_tail": "{\n  \"agent_id\": \"arena-github-agent-01\",\n  \"transport\": \"GitHub Actions PHP Connector\",\n  \"checks\": {\n    \"agent_online\": true,\n    \"message\": {\n      \"conversation_id\": \"977232b221b9f7e6\",\n      \"request_id\": \"df65f4fd51480a2d\",\n      \"job_id\": \"56dd8e1159e58361\"\n    },\n    \"worker_id\": \"arena-github-agent-01\",\n    \"same_conversation\": true,\n    \"answer\": \"لامپ LED از نوع د bargain (PAKWN) funcionamiento است که باعث می‌شود توان مصرفی آن بسیار کمتر از لامپ‌های traditional باشد. این باعث می‌شود مصرف برق کمی کمتر شود.\",\n    \"answer_characters\": 161\n  },\n  \"test_account\": {\n    \"email\": \"simorgh-real-worker-github-1798246254-8a6231@example.com\",\n    \"password\": \"[redacted]\"\n  },\n  \"ok\": true\n}\n"
}
```

## علت شکست اجراهای دیگر (لاگ واقعی، بدون جعل)

`RuntimeError: Expected arena-github-agent-01, but simorgh-worker-cpanel-01 answered`

یعنی Job در صف مشترک سیمرغ پیش از Worker میزبان‌شده روی GitHub توسط Worker دائمی cPanel
(`simorgh-worker-cpanel-01`) برداشته می‌شود. این خطا در Check Run همان اجراها
(`simorgh-github-agent`) قابل مشاهده است.
