#!/bin/sh
# start.sh — بوت‌استرپ سرور پیش‌نمایش با اصلاح TLS محیط سندباکس
#
# چرا لازم است؟
#   در سندباکس Arena، ترافیک خروجیِ بعضی دامنه‌ها (مثل api.github.com) توسط
#   «E2B Proxy CA» امضا دوباره می‌شود (MITM). curl این CA را می‌شناسد چون در
#   /etc/ssl/certs/ca-certificates.crt نصب است، ولی Node در باندل Mozilla خودش
#   آن را ندارد → هر fetch با خطای UNABLE_TO_VERIFY_LEAF_SIGNATURE می‌میرد.
#   (پرچم --use-openssl-ca در این بیلدِ Node اثر ندارد؛ تست شده.)
#
#   تنها راه تمیز: NODE_EXTRA_CA_CERTS *قبل از* بالا آمدن پروسه ست شود.
#
# روی هاست واقعی: فایل e2b-ca.crt وجود ندارد، پس هیچ متغیری ست نمی‌شود و
# رفتار کاملاً عادی است. این اسکریپت بی‌ضرر و قابل‌استفاده در هر دو محیط است.
#
# هشدار امنیتی: راه‌حل «تایید گواهی را خاموش کن» (rejectUnauthorized:false یا
# NODE_TLS_REJECT_UNAUTHORIZED=0) عمداً استفاده نشده — روی هاست تولیدی نباید
# هرگز چنین کاری کرد، چون دقیقاً همان چیزی است که MITM را نامرئی می‌کند.

CA="/usr/local/share/ca-certificates/e2b-ca.crt"
if [ -f "$CA" ]; then
  export NODE_EXTRA_CA_CERTS="$CA"
  echo "[start.sh] sandbox proxy CA added to Node trust store"
fi

HERE="$(cd "$(dirname "$0")" && pwd)"
exec node --no-warnings "$HERE/server.mjs" "$@"
