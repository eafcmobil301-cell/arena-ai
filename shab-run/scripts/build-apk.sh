#!/usr/bin/env bash
# SHAB-RUN APK builder — uses the Android SDK preinstalled on GitHub-hosted runners
set -euo pipefail
cd "$(dirname "$0")/.."

SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/usr/local/lib/android/sdk}}"
BT=$(ls -d "$SDK"/build-tools/* 2>/dev/null | sort -V | tail -1 || true)
PLAT=$(ls -d "$SDK"/platforms/* 2>/dev/null | sort -V | tail -1 || true)
[ -n "$BT" ]  || { echo "::error::no build-tools found in $SDK"; exit 1; }
[ -n "$PLAT" ] || { echo "::error::no platforms found in $SDK"; exit 1; }
AAPT2="$BT/aapt2"; D8="$BT/d8"; ZIPALIGN="$BT/zipalign"; APKSIGNER="$BT/apksigner"
AJAR="$PLAT/android.jar"
echo "build-tools : $BT"
echo "platform    : $PLAT"
java -version 2>&1 | head -1

# ---- 1) assemble web assets ----
rm -rf build android/assets
mkdir -p build android/assets/dist android/res/mipmap
cp web/index.html android/assets/
cp web/dist/bundle.js android/assets/dist/
cp web/assets/logo.png android/assets/logo.png
cp web/assets/logo.png android/res/mipmap/ic_launcher.png

# ---- 2) compile resources (icon) ----
"$AAPT2" compile --dir android/res -o build/res.zip

# ---- 3) link: manifest + resources + assets ----
"$AAPT2" link -o build/base.apk -I "$AJAR" \
  --manifest android/AndroidManifest.xml \
  --min-sdk-version 24 --target-sdk-version 33 \
  build/res.zip -A android/assets \
  --auto-add-overlay

# ---- 4) compile java ----
mkdir -p build/classes
# shellcheck disable=SC2046
javac -source 1.8 -target 1.8 -classpath "$AJAR" -d build/classes \
  $(find android/src -name '*.java')

# ---- 5) dex ----
# shellcheck disable=SC2046
"$D8" --lib "$AJAR" --min-api 24 --output build $(find build/classes -name '*.class')
[ -f build/classes.dex ] || { echo "::error::d8 did not produce classes.dex"; exit 1; }

# ---- 6) inject dex into apk ----
(cd build && zip -q -j base.apk classes.dex)

# ---- 7) align + sign ----
"$ZIPALIGN" -f 4 build/base.apk build/aligned.apk
if [ ! -f build/debug.keystore ]; then
  keytool -genkeypair -keystore build/debug.keystore \
    -storepass android -keypass android \
    -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=Simorgh Studio,O=Simorgh,C=IR"
fi
"$APKSIGNER" sign --ks build/debug.keystore \
  --ks-pass pass:android --key-pass pass:android \
  --out build/SHAB-RUN.apk build/aligned.apk
"$APKSIGNER" verify build/SHAB-RUN.apk

mkdir -p releases
cp build/SHAB-RUN.apk releases/SHAB-RUN.apk
echo "✅ APK built:"
ls -la releases/SHAB-RUN.apk
