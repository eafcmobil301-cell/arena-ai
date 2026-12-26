# ARTA Studio for Android

This is a small native Android WebView shell for the live ARTA Studio server. It is deliberately not a second local agent: chat requests use the same ARTA server and Agent Bridge as the web preview, so the phone and desktop share the same conversation backend.

Features:

- JavaScript, DOM storage, inline media playback and uploads
- native file picker and Android download manager integration
- runtime microphone/camera permission handoff to the web app
- external research links open in the device browser
- a native offline/error screen with retry
- an editable server URL (persisted on the device) for moving between preview ports
- Android 7.0+ (API 24), universal APK

## Source layout

- `app/src/main/AndroidManifest.xml`
- `app/src/main/java/ai/arena/arta/MainActivity.java`
- `app/src/main/res/` — app name, theme, launcher icons
- `build_apk.py` — a minimal SDK-less build harness using `aapt2`, `javac`, `dx`, and `apksigner`

## Build

Prepare a toolchain directory containing:

- `jre/bin/java` and `jre/bin/javac`
- `aaptjs3/package/bin/x64/linux/aapt2`
- `android-sdk/platforms/android-35/android.jar`
- `android-sdk/build-tools/dx-30.0.2.jar`
- `apktoolnode/package/lib/apksigner.jar`

Then run:

```bash
python android/build_apk.py --toolchain /path/to/toolchain
```

The signed APK is written to `arta_studio/static/downloads/ARTA-Studio.apk`. The build script generates a private signing key under `arta_studio/data/android-signing/` on first use. Keep that key: Android requires the same signature to install future updates.