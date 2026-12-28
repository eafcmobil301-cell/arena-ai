# APIهای رایگانِ قابل‌اتصال — نتیجهٔ جست‌وجو و آزمون زنده

> این سند با اجرای واقعی تولید شده، با فهرست کپی‌شده تفاوت دارد.
> بازتولید نتایج: `python3 scripts/probe_free_apis.py`
> تاریخ آزمون: ۲۰۲۶-۱۲-۲۸

---

## ۱) آنچه در گیت‌هاب پیدا شد (مخازن مرجعِ «API رایگان»)

با `GET https://api.github.com/search/repositories` این مخازن بالاترین ستاره را داشتند:

| ستاره | مخزن | توضیح |
|---:|:---|:---|
| ۵۰۶٬۷۰۵ | [public-apis/public-apis](https://github.com/public-apis/public-apis) | بزرگ‌ترین فهرست جمعی APIهای رایگان؛ **۱٬۴۹۸ ورودی با ستون `Auth: No`** که با پارسِ README همین مخزن شمرده شد |
| ۲۴٬۲۱۴ | [n0shake/Public-APIs](https://github.com/n0shake/Public-APIs) | فهرست عمومی APIها |
| ۱۶٬۶۸۹ | [public-api-lists/public-api-lists](https://github.com/public-api-lists/public-api-lists) | نسخهٔ قابل‌جست‌وجو + APIِ خودِ فهرست |
| ۹٬۸۸۴ | [marcelscruz/public-apis](https://github.com/marcelscruz/public-apis) | فهرست همکارِ توسعه‌دهندگان |
| ۴٬۷۰۲ | [APIs-guru/graphql-apis](https://github.com/APIs-guru/graphql-apis) | فهرست APIهای GraphQL عمومی |
| ۷٬۰۹۰ | [open-free-llm-api/awesome-freellm-apis](https://github.com/open-free-llm-api/awesome-freellm-apis) | ۲۵۰+ API رایگانِ LLM با کلید مجانی |
| ۲٬۷۹۹ | [fawazahmed0/exchange-api](https://github.com/fawazahmed0/exchange-api) | نرخ ارز رایگان، ۲۰۰+ ارز، **بدون کلید و بدون سقف** |
| ۳٬۶۴۲ | [meetDeveloper/freeDictionaryAPI](https://github.com/meetDeveloper/freeDictionaryAPI) | دیکشنری رایگان خود-میزبان |

---

## ۲) نکتهٔ کلیدی: «رایگان بودن» با «قابل‌اتصال بودن» فرق دارد

سندباکس این نشست **فقط** به ۶ میزبان خروجی اجازه دارد:

```
github.com · api.github.com · codeload.github.com
registry.npmjs.org · pypi.org · files.pythonhosted.org
```

۱٬۴۹۸ API بدون-کلیدِ فهرست `public-apis` رایگان‌اند، اما از **این** محیط قابل‌دسترس نیستند.
آزمون مستقیم (خروجی `curl`، کد `000` = اتصال برقرار نشد):

| میزبان | نتیجه |
|:---|:---:|
| `api.publicapis.org` | ⛔ مسدود |
| `jsonplaceholder.typicode.com` | ⛔ مسدود |
| `api.open-meteo.com` | ⛔ مسدود |
| `catfact.ninja` | ⛔ مسدود |
| `raw.githubusercontent.com` | ⛔ مسدود (توجه: از `github.com/.../raw/...` ریدایرکت ۳۰۲ می‌دهد و بعدش به همین میزبان مسدود می‌رسد) |
| `api.npmjs.org` (سایت آمار دانلود) | ⛔ مسدود — با `registry.npmjs.org` اشتباه نشود |

### توزیع دسته‌بندیِ ۱٬۴۹۸ ورودِ بدون-کلید

| ورودی | دسته |
|---:|:---|
| ۱۴۸ | Development |
| ۱۱۱ | Government |
| ۹۰ | Open Data |
| ۸۸ | Games & Comics |
| ۷۵ | APILayer APIs |
| ۶۸ | Cryptocurrency |
| ۶۵ | Geocoding |
| ۶۲ | Science & Math |
| ۵۸ | Finance |
| ۵۵ | Transportation |

دسته‌های مرتبط با کارهای این مخزن: **Currency Exchange** (۲۰ ورودیِ بدون‌کلید — نرخ دلار/تومان
برای قیمت‌گذاری VPS)، **Geocoding** (۶۵ ورودی — لوکیشن بازدیدکننده برای سئوی محلی)، **Weather**
(۲۳ ورودی) و **Test Data** (۳۵ ورودی — ساخت fixture برای تست‌های `scripts/tests`).

**پس APIهای عمومی را در دو جا می‌توان مصرف کرد:** (الف) روی رانرهای GitHub Actions که دسترسی کامل به اینترنت دارند — یعنی خط لولهٔ شاهنامه؛ (ب) روی هاست `unlimited313.site` — یعنی سایت ابرین. نه از داخل این سندباکس.

---

## ۳) APIهایی که **همین حالا** وصل می‌شوند (۹/۹ سبز، بدون کلید، بدون ثبت‌نام)

| وضعیت | API | درخواست | حجم پاسخ | نکته |
|:---:|:---|:---|---:|:---|
| ✅ | **GitHub REST v3** | `GET api.github.com/repos/public-apis/public-apis` | 6 KB | ۵٬۰۰۰ درخواست/ساعت؛ بدون توکن هم بیشتر endpointها کار می‌کنند |
| ✅ | **GitHub Search** | `GET api.github.com/search/repositories?q=free+api&per_page=1` | 5 KB | جست‌وجوی مخزن/کد/کاربر؛ سهمیهٔ جدا (۳۰/دقیقه بدون توکن) |
| ✅ | **GitHub GraphQL v4** | `POST api.github.com/graphql` | 37 B | در یک درخواست چند داده بگیر؛ حتی بدون توکن پاسخ داد |
| ✅ | **codeload** | `GET codeload.github.com/octocat/Hello-World/tar.gz/refs/heads/master` | 258 B | دانلود کل سورس یک مخزن در یک فایل |
| ✅ | **npm Registry** | `GET registry.npmjs.org/express/latest` | 4 KB | متادیتای کامل بسته‌ها |
| ✅ | **npm Registry — Search** | `GET registry.npmjs.org/-/v1/search?text=weather&size=1` | 1 KB | امتیاز quality/popularity/maintenance |
| ✅ | **PyPI JSON** | `GET pypi.org/pypi/requests/json` | 188 KB | نسخه‌ها، مجوز (license)، وابستگی‌ها، hash فایل‌ها |
| ✅ | **PyPI Simple Index** | `GET pypi.org/simple/requests/` | 120 KB | با `Accept: application/vnd.pypi.simple.v1+json` |
| ✅ | **files.pythonhosted** | `GET files.pythonhosted.org/.../requests-2.32.3.tar.gz` | 128 KB | آرشیور واقعی سورس پکیج |

آزمون‌های جانبیِ موفق روی GitHub REST: `/zen`، `/meta`، `/emojis` (۱۷۹KB)، `/languages`،
`/gitignore/templates`، `/events`، `/repos/torvalds/linux/commits` — همه `۲۰۰`.

### نمونهٔ واقعی که کار کرد

```bash
curl -s -X POST https://api.github.com/graphql -H 'Content-Type: application/json' \
  -d '{"query":"{ repository(owner:\"octocat\", name:\"Hello-World\"){ stargazerCount } }"}'
# → {"data":{"repository":{"stargazerCount":4390}}}
```

---

## ۴) کاربرد پیشنهادی برای همین مخزن

**خط لولهٔ VANGAR شاهنامه** (روی رانر Actions، دسترسی کامل):
- `fawazahmed0/exchange-api` و APIهای مشابه برای هر کاری که به ارز نیاز دارد — رایگان، بدون کلید.
- `huggingface.co/api/spaces/{space_id}` که `scripts/generate_shots.py` الان استفاده می‌کند، دقیقاً همان الگوی public-apis است؛ مشکل فعلی‌اش سهمیهٔ ZeroGPU است نه نبودِ API، پس `HF_TOKEN` در Secrets گره‌گشاست.
- `meetDeveloper/freeDictionaryAPI` خود-میزبان: معنای واژه‌های شاهنامه بدون وابستگی به سرویس بیرونی.

**سایت ابرین / بک‌اند PHP** (روی هاست `unlimited313.site`):
- نرخ دلار/تومان برای قیمت VPS: `fawazahmed0/exchange-api` (بدون کلید و بدون سقف) بهترین گزینهٔ فهرست است.
- تشخیص کشور بازدیدکننده برای سئوی محلی: `wp-statistics/GeoLite2-City` — دیتابیس MaxMind رایگان و **آفلاین**، یعنی بدون call به سرویس بیرونی و بدون نگرانی محدودیت.
- از `api.github.com` می‌توان برای نمایش وضعیت مخزن/release در پنل استفاده کرد (توکن با `GITHUB_TOKEN` در workflow رایگان است).

**داخل این سندباکس:** تنها منبع دادهٔ بیرونیِ واقعی، همین ۹ API است. برای کارهای بعدی
(مثلاً کشیدن لیست `no-auth` از README پروژهٔ public-apis به یک فایل JSON در مخزن) همین‌ها کافی‌اند.

---

## ۵) محدودیت‌ها و هشدارها

- سهمیهٔ جست‌وجوی گیت‌هاب بدون توکن ۳۰ درخواست/دقیقه است؛ کد `403 rate limit exceeded` طبیعی است.
- «بدون کلید» یعنی **مسئولیت پایداری با شماست**؛ APIهایی مثل catfact یا dog.ceo SLA ندارند. برای
  داده‌ای که به آن وابسته‌اید کش (cache) محلی بگذارید.
- `pypi.org/simple/` کامل حدود ۴۸ مگابایت است؛ هرگز whole-index را در یک درخواست نگيرید، مسیر
  پکیج خاص را بگیرید.
- نتیجهٔ این سند وابسته به allowlist خروجیِ همین محیط است؛ روی رانر Actions یا هاست مقصد ممکن
  است همهٔ ۱٬۴۹۸ API در دسترس باشند. اسکریپت را آن‌جا دوباره اجرا کنید تا جدول بازسازی شود.
---

## ۶) نکته‌ای که فقط با آزمون از داخل Node فهم شد (مهم)

جدول بخش ۳ با `curl` سنجیده شد و همه سبز بودند. اما **از داخل Node.js** وضعیت فرق دارد:

| مسیر | نتیجه از Node |
|:---|:---|
| `registry.npmjs.org` | ✅ ۲۰۰ (گواهی واقعی Google Trust Services) |
| `pypi.org` | ✅ ۲۰۰ |
| `api.github.com` | ❌ `UNABLE_TO_VERIFY_LEAF_SIGNATURE` |
| `ipwho.is`, `cdn.jsdelivr.net` | ❌ `ECONNRESET` (واقعاً مسدود) |

دلیل خطای سوم، خودِ گیت‌هاب نیست: سندباکس ترافیک بعضی دامنه‌ها را با
**`E2B Proxy CA`** دوباره امضا می‌کند (MITM). `curl` این CA را از
`/etc/ssl/certs/ca-certificates.crt` می‌شناسد، ولی Node باندل Mozilla خودش را دارد و
آن CA در آن نیست. تأیید با `openssl s_client`:

```
issuer=O = E2B, CN = E2B Proxy CA        # api.github.com  → بین‌بینی‌شده
issuer=CN = WE6 (Google Trust Services)  # registry.npmjs.org → واقعی، بدون دست‌کاری
```

**راه‌حل اعمال‌شده:** `preview-server/start.sh` که **فقط اگر** فایل CA وجود داشت،
`NODE_EXTRA_CA_CERTS` را قبل از بالا آمدن پروسه ست می‌کند. روی هاست واقعی آن فایل
نیست، پس هیچ اتفاقی نمی‌افتد و رفتار عادی است.

دو چیزی که تست کردم و **کار نکرد** (وقتتان را نسوزانید):
- `--use-openssl-ca` و `NODE_OPTIONS=--use-openssl-ca` → در این بیلد Node بی‌اثرند
  (`process.config.variables.use_openssl_ca` ست نیست).
- ست‌کردن `process.env.NODE_EXTRA_CA_CERTS` داخل کد → دیر است؛ Node آن را در بوت‌استرپ می‌خواند.

و چیزی که عمداً **نکردم**: خاموش‌کردن بررسی گواهی (`NODE_TLS_REJECT_UNAUTHORIZED=0`).
روی هاست تولیدی این کار دقیقاً همان چیزی است که حملهٔ MITM را نامرئی می‌کند؛
خطای TLS باید با اعتماد به ریشهٔ درست حل شود، نه با نادیده‌گرفتنش.

---

## ۷) درگاه API رایگان در محیط کاربری (پیاده‌سازی‌شده و آزمون‌شده)

ماژول `preview-server/free-api-routes.mjs` همان APIهای رایگان را به پنل وصل می‌کند،
با سه قانون: کش TTL، `stale-on-error`، و timeout سخت. وضعیت زندهٔ همین الان:

| provider | مسیر | source | تشخیص خطا |
|:---|:---|:---:|:---|
| GitHub | `GET /api/ext/github/:owner/:repo` | **live** | — |
| npm | `GET /api/ext/health` | **live** | — |
| نرخ ارز | `GET /api/ext/rates` | fallback | `egress_blocked` (روی هاست شما live می‌شود) |
| جغرافیای IP | `GET /api/ext/ipgeo` | fallback | `egress_blocked` (همان‌طور) |

`GET /api/ext/health` به‌جای «خطا» می‌گوید **کدام‌یک از این‌هاست**: `egress_blocked` /
`tls_intercepted` / `timeout` / `rate_limited` / `upstream_down` / `parse_empty` — و برای
`tls_intercepted` پیامِ راه‌حل را هم برمی‌گرداند.

نتیجهٔ واقعی `/api/ext/github/eafcmobil301-cell/arena-ai` (از همین سندباکس، بدون کلید):
`{"stars":0,"open_issues":56}` و ریلیزهای `simorgh-agent-artifacts` و `vangar-commander-apk`.
