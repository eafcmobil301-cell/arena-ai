from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
ANDROID = ROOT / "android" / "app" / "src" / "main"


def test_android_manifest_is_native_webview_app():
    manifest = (ANDROID / "AndroidManifest.xml").read_text(encoding="utf-8")
    assert 'package="ai.arena.arta"' in manifest
    assert 'android:name=".MainActivity"' in manifest
    assert 'android:name="android.permission.INTERNET"' in manifest
    assert 'android:name="android.hardware.microphone"' in manifest
    assert "android:required=\"false\"" in manifest
    assert 'android:usesCleartextTraffic="false"' in manifest


def test_android_activity_uses_same_arta_server_contract():
    source = (ANDROID / "java/ai/arena/arta/MainActivity.java").read_text(encoding="utf-8")
    assert "setJavaScriptEnabled(true)" in source
    assert "setDomStorageEnabled(true)" in source
    assert "onShowFileChooser" in source
    assert "DownloadManager" in source
    assert "onPermissionRequest" in source
    assert "DEFAULT_SERVER" in source
    assert "/api/agent-bridge" not in source  # The app uses the web client, not a private protocol.


def test_android_build_script_signs_and_verifies_apk():
    script = (ROOT / "android" / "build_apk.py").read_text(encoding="utf-8")
    assert '"sign"' in script
    assert '"verify"' in script
    assert '"--v2-signing-enabled", "true"' in script
    assert "Simorgh-Studio.apk" in script

def test_prebuilt_simorgh_apk_has_native_code_and_signature():
    import zipfile

    apk = ROOT / "arta_studio" / "static" / "downloads" / "Simorgh-Studio.apk"
    assert apk.is_file()
    with zipfile.ZipFile(apk) as archive:
        names = set(archive.namelist())
        manifest = archive.read("AndroidManifest.xml")
    assert "classes.dex" in names
    assert any(name.endswith(".RSA") for name in names)
    assert any(name.endswith(".SF") for name in names)
    assert manifest.startswith(b"\x03\x00\x08\x00")
