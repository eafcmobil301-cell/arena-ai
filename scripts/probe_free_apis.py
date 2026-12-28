#!/usr/bin/env python3
"""
probe_free_apis.py — سنجش زندهٔ API‌های رایگانِ قابل‌دسترس از این محیط

خروجی سند `docs/free-apis.md` از همین اسکریپت تولید می‌شود، بنابراین هر بار
که محدودیت‌های شبکه تغییر کند، کافی است دوباره اجراش کنید:

    python3 scripts/probe_free_apis.py            # چاپ جدول
    python3 scripts/probe_free_apis.py --markdown # خروجی مارک‌داون برای سند

مخازن مرجع که این فهرست از آن‌ها استخراج شده:
  - github.com/public-apis/public-apis          (۵۰۶٬هزار ستاره، ۱۴۲۴ ورودیِ بدون کلید)
  - github.com/public-api-lists/public-api-lists
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.request

# (نام، دسته، متد، نشانی، نکته)
APIS: list[tuple[str, str, str, str, str]] = [
    (
        "GitHub REST v3",
        "کد و مخزن",
        "GET",
        "https://api.github.com/repos/public-apis/public-apis",
        "۵٬۰۰۰ درخواست/ساعت با توکن، بدون توکن هم بیشترِ endpoint‌ها کار می‌کند",
    ),
    (
        "GitHub Search",
        "کد و مخزن",
        "GET",
        "https://api.github.com/search/repositories?q=free+api&per_page=1",
        "جست‌وجوی مخزن/کد/کاربر؛ سهمیهٔ جداگانه (۳۰/دقیقه بدون توکن)",
    ),
    (
        "GitHub GraphQL v4",
        "کد و مخزن",
        "POST",
        "https://api.github.com/graphql",
        'بدنهٔ {"query":"{ rateLimit { limit } }"} — یک درخواست برای چند داده',
    ),
    (
        "codeload (tarball/zip)",
        "کد و مخزن",
        "GET",
        "https://codeload.github.com/octocat/Hello-World/tar.gz/refs/heads/master",
        "دانلود کل سورس یک مخزن در یک فایل",
    ),
    (
        "npm Registry",
        "بسته و کتابخانه",
        "GET",
        "https://registry.npmjs.org/express/latest",
        "متادیتای کامل بسته‌های npm، بدون کلید، بدون ثبت‌نام",
    ),
    (
        "npm Registry — Search",
        "بسته و کتابخانه",
        "GET",
        "https://registry.npmjs.org/-/v1/search?text=weather&size=1",
        "جست‌وجوی بسته‌ها با امتیاز کیفیت (popularity/quality/maintenance)",
    ),
    (
        "PyPI JSON",
        "بسته و کتابخانه",
        "GET",
        "https://pypi.org/pypi/requests/json",
        "نسخه‌ها، مجوز، وابستگی‌ها و آدرس فایل‌ها برای هر پکیج پایتون",
    ),
    (
        "PyPI Simple Index",
        "بسته و کتابخانه",
        "GET",
        "https://pypi.org/simple/requests/",
        "نمای JSONِ فهرست نسخه‌ها؛ با `Accept: application/vnd.pypi.simple.v1+json`",
    ),
    (
        "files.pythonhosted",
        "بسته و کتابخانه",
        "GET",
        "https://files.pythonhosted.org/packages/source/r/requests/requests-2.32.3.tar.gz",
        "آرشیور واقعی سورس پکیج‌ها",
    ),
]

GRAPHQL_BODY = json.dumps({"query": "{ rateLimit { limit } }"}).encode()
TIMEOUT = 15


def probe(method: str, url: str) -> tuple[bool, int, int, str]:
    """بازمی‌گرداند: (موفق، کد HTTP، حجم پاسخ، پیام خطا)"""
    body = GRAPHQL_BODY if method == "POST" else None
    req = urllib.request.Request(url, data=body, method=method)
    req.add_header("User-Agent", "arena-ai-api-probe")
    if "/simple/" in url:
        req.add_header("Accept", "application/vnd.pypi.simple.v1+json")
    else:
        req.add_header("Accept", "application/vnd.github+json")
    if method == "POST":
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
            return True, resp.status, len(resp.read()), ""
    except urllib.error.HTTPError as exc:  # پاسخ HTTP گرفتیم ولی خطا
        return False, exc.code, 0, f"HTTP {exc.code}"
    except urllib.error.URLError as exc:
        return False, 0, 0, f"مسدود/DNS: {getattr(exc, 'reason', exc)}"
    except Exception as exc:  # pragma: no cover
        return False, 0, 0, f"{type(exc).__name__}: {exc}"


def run() -> list[dict]:
    rows = []
    for name, group, method, url, note in APIS:
        ok, code, size, err = probe(method, url)
        rows.append(
            {
                "name": name,
                "group": group,
                "method": method,
                "url": url,
                "ok": ok,
                "code": code,
                "size": size,
                "note": note,
                "error": err,
            }
        )
        time.sleep(0.4)  # مؤدبانه با سهمیه رفتار کنیم
    return rows


def as_markdown(rows: list[dict]) -> str:
    lines = [
        "| وضعیت | API | درخواست | حجم پاسخ | نکته |",
        "|:---:|:---|:---|---:|:---|",
    ]
    for r in rows:
        mark = "✅" if r["ok"] else "⛔"
        size = f"{r['size'] // 1024} KB" if r["ok"] else r["error"]
        short_url = r["url"].replace("https://", "")
        lines.append(
            f"| {mark} | **{r['name']}** | `{r['method']} {short_url}` | {size} | {r['note']} |"
        )
    return "\n".join(lines)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--markdown", action="store_true", help="خروجی مارک‌داون")
    args = ap.parse_args()

    rows = run()
    if args.markdown:
        print(as_markdown(rows))
    else:
        for r in rows:
            flag = "OK " if r["ok"] else "FAIL"
            print(f"[{flag}] {r['name']:<24} HTTP {r['code'] or '—':<4} "
                  f"{r['size']:>9}B  {r['error']}")
    live = sum(1 for r in rows if r["ok"])
    print(f"\n{live}/{len(rows)} API زنده و بدون نیاز به کلید.", file=sys.stderr)
    return 0 if live else 1


if __name__ == "__main__":
    raise SystemExit(main())
