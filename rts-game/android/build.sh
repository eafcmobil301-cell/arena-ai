#!/usr/bin/env bash
# Requires Android SDK build-tools/platforms, a JDK, and a user-owned signing keystore.
set -euo pipefail
: "${ANDROID_HOME:?Set ANDROID_HOME to the Android SDK directory}"
: "${KEYSTORE:?Set KEYSTORE to your signing keystore}"
: "${KEY_ALIAS:?Set KEY_ALIAS to your signing key alias}"
: "${KEYSTORE_PASSWORD:?Set KEYSTORE_PASSWORD in the environment}"
: "${KEY_PASSWORD:?Set KEY_PASSWORD in the environment}"
SDK_PLATFORM=${SDK_PLATFORM:-28}
BUILD_TOOLS=${BUILD_TOOLS:-35.0.0}
ANDROID_JAR="$ANDROID_HOME/platforms/android-$SDK_PLATFORM/android.jar"
TOOLS="$ANDROID_HOME/build-tools/$BUILD_TOOLS"
ROOT=$(cd "$(dirname "$0")/.." && pwd)
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/classes" "$WORK/assets" "$WORK/dex"
cp "$ROOT/index.html" "$WORK/assets/"
cp -R "$ROOT/js" "$ROOT/css" "$ROOT/libs" "$WORK/assets/"
javac -source 8 -target 8 -bootclasspath "$ANDROID_JAR" -d "$WORK/classes" "$ROOT/android/src/com/arena/worldwar/MainActivity.java"
"$TOOLS/d8" --min-api 26 --lib "$ANDROID_JAR" --output "$WORK/dex" "$WORK/classes/com/arena/worldwar/"*.class
"$TOOLS/aapt2" link -I "$ANDROID_JAR" --manifest "$ROOT/android/AndroidManifest.xml" -A "$WORK/assets" -o "$WORK/unsigned.apk"
(cd "$WORK/dex" && zip -q "$WORK/unsigned.apk" classes.dex)
"$TOOLS/zipalign" -f 4 "$WORK/unsigned.apk" "$WORK/aligned.apk"
"$TOOLS/apksigner" sign --ks "$KEYSTORE" --ks-key-alias "$KEY_ALIAS" --ks-pass env:KEYSTORE_PASSWORD --key-pass env:KEY_PASSWORD --out "$ROOT/WorldWar-offline.apk" "$WORK/aligned.apk"
"$TOOLS/apksigner" verify --verbose "$ROOT/WorldWar-offline.apk"
