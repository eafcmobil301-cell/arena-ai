#!/usr/bin/env bash
# ساخت APK بازی «فرماندهی جزیره‌ها» — افقی، >۱۰۰ مگابایت
# پیش‌نیاز: /tmp/apktools (apktool-jar + aaptjs3 + debug.jks)، jdk4py، فریم‌ورک 1.apk
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
TOOLS=/tmp/apktools
WORK=/tmp/apkbuild
APKTOOL="$TOOLS/apktool-jar/bin/apktool_2.4.1.jar"
AAPT2="$TOOLS/aaptjs3/bin/x64/linux/aapt2"
JH="$(python3 -c 'import jdk4py; print(jdk4py.JAVA_HOME)')"
JAVA="$JH/bin/java"
OUT="$ROOT/output/Vangar-Commander-1.0.0.apk"

echo "═══ ۱) باندل تک‌فایلی بازی ═══"
rm -rf "$WORK"; mkdir -p "$WORK/www/textures" "$WORK/signed"
npx esbuild src/main.js --bundle --format=iife --outfile="$WORK/bundle.js" --log-level=warning
echo "bundle: $(stat -c%s "$WORK/bundle.js") bytes"

echo "═══ ۲) HTML نهایی (فونت base64 + JS درون‌خطی) ═══"
python3 - "$WORK" <<'PYEOF'
import base64, re, sys
work = sys.argv[1]
html = open('index.html', encoding='utf-8').read()
for w in ('400', '700'):
    p = f'node_modules/@fontsource/vazirmatn/files/vazirmatn-arabic-{w}-normal.woff2'
    b64 = base64.b64encode(open(p, 'rb').read()).decode()
    html = html.replace(
        f"url('./node_modules/@fontsource/vazirmatn/files/vazirmatn-arabic-{w}-normal.woff2') format('woff2')",
        f"url(data:font/woff2;base64,{b64}) format('woff2')")
html = re.sub(r'<script type="importmap">.*?</script>', '', html, flags=re.S)
bundle = open(f'{work}/bundle.js', encoding='utf-8').read().replace('</script>', '<\\/script>')
html = html.replace('<script type="module" src="./src/main.js"></script>', f'<script>\n{bundle}\n</script>')
open(f'{work}/www/index.html', 'w', encoding='utf-8').write(html)
print('index.html:', len(html), 'chars')
PYEOF

echo "═══ ۳) تکسچرهای بزرگ ═══"
cp textures/*.png "$WORK/www/textures/"
echo "textures: $(du -sh "$WORK/www/textures" | cut -f1)"

echo "═══ ۴) قالب اندروید ═══"
cp -r /tmp/html2apk/server/templates/base_app "$WORK/app"
rm -rf "$WORK/app/assets/www"
mkdir -p "$WORK/app/assets/www"
cp "$WORK/www/index.html" "$WORK/app/assets/www/"
cp -r "$WORK/www/textures" "$WORK/app/assets/www/"

python3 - "$WORK/app" <<'PYEOF'
import os, sys, re
app = sys.argv[1]
PKG = 'com.vangar.commander'
# --- manifest: افقی + تمام‌صفحه + بسته جدید ---
mp = os.path.join(app, 'AndroidManifest.xml')
x = open(mp, encoding='utf-8').read()
x = x.replace('package="com.app.htmltoapk"', f'package="{PKG}"')
x = x.replace('android:name="com.app.htmltoapk.MainActivity"', f'android:name="{PKG}.MainActivity"')
x = x.replace('android:exported="true"', 'android:exported="true"\n            android:screenOrientation="landscape"')
x = x.replace('@style/AppTheme"', '@style/AppTheme.Fullscreen"')
open(mp, 'w', encoding='utf-8').write(x)
# --- smali: تغییر بسته ---
old, new = 'com/app/htmltoapk', 'com/vangar/commander'
for root, _, files in os.walk(os.path.join(app, 'smali')):
    for f in files:
        if f.endswith('.smali'):
            p = os.path.join(root, f)
            s = open(p, encoding='utf-8').read()
            s = s.replace(old, new).replace('com.app.htmltoapk', PKG)
            open(p, 'w', encoding='utf-8').write(s)
# --- نام برنامه ---
sp = os.path.join(app, 'res', 'values', 'strings.xml')
open(sp, 'w', encoding='utf-8').write(
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
    '    <string name="app_name">فرماندهی جزیره‌ها</string>\n</resources>\n')
# --- apktool.yml ---
yp = os.path.join(app, 'apktool.yml')
y = open(yp, encoding='utf-8').read()
y = re.sub(r"versionCode:.*", "versionCode: '1'", y)
y = re.sub(r"versionName:.*", "versionName: '1.0.0'", y)
open(yp, 'w', encoding='utf-8').write(y)
print('manifest/smali/strings patched ->', PKG)
PYEOF

echo "═══ ۵) آیکون ═══"
python3 scripts/make_icon.py "$WORK/app/res"

echo "═══ ۶) فریم‌ورک apktool ═══"
mkdir -p "$HOME/.local/share/apktool/framework"
if [ ! -f "$HOME/.local/share/apktool/framework/1.apk" ]; then
  if [ -f /tmp/android34.jar ]; then
    cp /tmp/android34.jar "$HOME/.local/share/apktool/framework/1.apk"
  else
    echo "خطا: فریم‌ورک 1.apk موجود نیست"; exit 1
  fi
fi

echo "═══ ۷) کامپایل apktool ═══"
"$JAVA" -jar "$APKTOOL" b "$WORK/app" -o "$WORK/unsigned.apk"
echo "unsigned: $(stat -c%s "$WORK/unsigned.apk") bytes"

echo "═══ ۸) کلید امضا ═══"
KS="$TOOLS/debug.jks"
if [ ! -f "$KS" ]; then
  "$JH/bin/keytool" -genkeypair -keystore "$KS" -storepass android -keypass android \
    -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=Android Debug, O=Android, C=US"
fi

echo "═══ ۹) امضا (v1+v2+v3) ═══"
node scripts/sign-apk.mjs "$WORK/unsigned.apk" "$WORK/signed/signed.apk" "$KS" android

echo "═══ ۱۰) راستی‌آزمایی ═══"
mkdir -p "$ROOT/output"
cp "$WORK/signed/signed.apk" "$OUT"
SIZE=$(stat -c%s "$OUT")
echo "APK: $OUT"
echo "حجم: $SIZE bytes ($(python3 -c "print(f'{$SIZE/1e6:.1f}')") MB)"
python3 -c "
import zipfile, sys
z = zipfile.ZipFile('$OUT')
bad = z.testzip()
names = z.namelist()
assert bad is None, f'corrupt: {bad}'
assert 'classes.dex' in names and 'AndroidManifest.xml' in names
tex = [n for n in names if n.startswith('assets/www/textures/')]
print(f'ورودی‌ها: {len(names)} | تکسچرها: {len(tex)} | امضا: META-INF/CERT.RSA' if 'META-INF/CERT.RSA' in names else 'NO SIG')
assert 'META-INF/CERT.RSA' in names, 'امضا ندارد'
assert any(n.startswith('assets/www/index.html') for n in names), 'index.html نیست'
"
if [ -x "$AAPT2" ]; then
  "$AAPT2" dump badging "$OUT" | head -6
  "$AAPT2" dump xmltree --file AndroidManifest.xml "$OUT" | grep -E 'screenOrientation' || true
fi
python3 -c "
size = $SIZE
assert size > 100_000_000, f'حجم کمتر از ۱۰۰MB: {size}'
print('✅ بیش از ۱۰۰ مگابایت')
"
echo "═══ تمام شد ═══"
