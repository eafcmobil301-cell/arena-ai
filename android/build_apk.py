#!/usr/bin/env python3
"""Build the Simorgh Android APK with a small, reproducible Java/Android toolchain.

The sandbox has no Android Studio. This script intentionally uses only aapt2,
javac/dx and apksigner, so the resulting APK is a normal native Android app.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ANDROID = ROOT / "android"
SOURCE = ANDROID / "app" / "src" / "main"
BUILD = ANDROID / "build"
OUTPUT = ROOT / "arta_studio" / "static" / "downloads" / "Simorgh-Studio.apk"
SIGNING_DIR = ROOT / "arta_studio" / "data" / "android-signing"


def run(command: list[str | Path], *, env: dict[str, str] | None = None) -> None:
    printable = " ".join(str(part) for part in command)
    safe = re.sub(r"(pass:|--ks-pass\s+|-storepass\s+|-keypass\s+)\S+", r"\1<hidden>", printable)
    print(f"$ {safe}", flush=True)
    subprocess.run([str(part) for part in command], check=True, env=env)


def first_existing(candidates: list[Path], label: str) -> Path:
    for candidate in candidates:
        if candidate.is_file():
            return candidate
    raise SystemExit(f"Missing {label}. Checked:\n" + "\n".join(str(item) for item in candidates))


def toolchain(toolchain_dir: Path) -> dict[str, Path]:
    java = first_existing([
        toolchain_dir / "jre/bin/java",
        toolchain_dir / "jre/package/jre/bin/java",
        Path(shutil.which("java") or "/missing/java"),
    ], "Java runtime")
    javac = first_existing([
        toolchain_dir / "jre/bin/javac",
        toolchain_dir / "jre/package/jre/bin/javac",
        Path(shutil.which("javac") or "/missing/javac"),
    ], "Java compiler")
    aapt2 = first_existing([
        toolchain_dir / "aaptjs3/package/bin/x64/linux/aapt2",
        toolchain_dir / "package/bin/x64/linux/aapt2",
        toolchain_dir / "bareapk/package/prebuilds/linux-x64/aapt2",
    ], "aapt2")
    android_jar = first_existing([
        toolchain_dir / "android-sdk/platforms/android-35/android.jar",
        toolchain_dir / "android.jar",
    ], "Android API 35 android.jar")
    dx_jar = first_existing([
        toolchain_dir / "android-sdk/build-tools/dx-30.0.2.jar",
        toolchain_dir / "dx.jar",
    ], "Android dx compiler")
    apksigner = first_existing([
        toolchain_dir / "apktoolnode/package/lib/apksigner.jar",
        toolchain_dir / "apksigner.jar",
    ], "apksigner")
    keytool = first_existing([
        java.parent / "keytool",
        Path(shutil.which("keytool") or "/missing/keytool"),
    ], "keytool")
    try:
        aapt2.chmod(aapt2.stat().st_mode | 0o111)
    except OSError:
        pass
    return {
        "java": java,
        "javac": javac,
        "aapt2": aapt2,
        "android_jar": android_jar,
        "dx_jar": dx_jar,
        "apksigner": apksigner,
        "keytool": keytool,
    }


def java_string(value: str) -> str:
    return json.dumps(value, ensure_ascii=False)


def signing_material(tools: dict[str, Path]) -> tuple[Path, str]:
    SIGNING_DIR.mkdir(parents=True, exist_ok=True)
    keystore = SIGNING_DIR / "arta-release.p12"
    credentials = SIGNING_DIR / "signing.json"
    if credentials.exists():
        data = json.loads(credentials.read_text(encoding="utf-8"))
        password = str(data["password"])
    else:
        password = secrets.token_urlsafe(24)
        credentials.write_text(json.dumps({
            "alias": "arta",
            "keystore": str(keystore),
            "password": password,
        }, indent=2), encoding="utf-8")
        try:
            credentials.chmod(0o600)
        except OSError:
            pass
    if not keystore.exists():
        run([
            tools["keytool"], "-genkeypair", "-v",
            "-storetype", "PKCS12",
            "-keystore", keystore,
            "-alias", "arta",
            "-keyalg", "RSA",
            "-keysize", "2048",
            "-validity", "10000",
            "-dname", "CN=Simorgh Studio, OU=Arena, O=Arena AI, C=US",
            "-storepass", password,
            "-keypass", password,
        ])
    return keystore, password


def build(toolchain_dir: Path, server_url: str) -> Path:
    tools = toolchain(toolchain_dir)
    if BUILD.exists():
        shutil.rmtree(BUILD)
    classes = BUILD / "classes"
    generated_source = BUILD / "src" / "ai" / "arena" / "arta"
    classes.mkdir(parents=True)
    generated_source.mkdir(parents=True)

    # A build-time server can be selected without editing the checked-in source.
    source_text = (SOURCE / "java/ai/arena/arta/MainActivity.java").read_text(encoding="utf-8")
    pattern = r'private static final String DEFAULT_SERVER = "[^"]*";'
    replacement = f"private static final String DEFAULT_SERVER = {java_string(server_url)};"
    source_text, replacements = re.subn(pattern, replacement, source_text, count=1)
    if replacements != 1:
        raise SystemExit("Could not find DEFAULT_SERVER marker in MainActivity.java")
    java_source = generated_source / "MainActivity.java"
    java_source.write_text(source_text, encoding="utf-8")

    resources_zip = BUILD / "resources.zip"
    run([tools["aapt2"], "compile", "--dir", SOURCE / "res", "-o", resources_zip])

    unsigned = BUILD / "arta-unsigned.apk"
    run([
        tools["aapt2"], "link",
        "-o", unsigned,
        "-I", tools["android_jar"],
        "--manifest", SOURCE / "AndroidManifest.xml",
        "--min-sdk-version", "24",
        "--target-sdk-version", "35",
        "--version-code", "2",
        "--version-name", "2.0.0",
        "--auto-add-overlay",
        resources_zip,
    ])

    run([
        tools["javac"],
        "-encoding", "UTF-8",
        "-source", "8",
        "-target", "8",
        "-Xlint:-options",
        "-bootclasspath", tools["android_jar"],
        "-classpath", tools["android_jar"],
        "-d", classes,
        java_source,
    ])
    dex = BUILD / "classes.dex"
    run([
        tools["java"], "-cp", tools["dx_jar"],
        "com.android.dx.command.Main", "--dex",
        "--min-sdk-version=24",
        f"--output={dex}", classes,
    ])

    with zipfile.ZipFile(unsigned, "a", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.write(dex, "classes.dex")

    keystore, password = signing_material(tools)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    signed = BUILD / "Simorgh-Studio.apk"
    run([
        tools["java"], "-jar", tools["apksigner"], "sign",
        "--ks", keystore,
        "--ks-key-alias", "arta",
        "--ks-pass", f"pass:{password}",
        "--key-pass", f"pass:{password}",
        "--v1-signing-enabled", "true",
        "--v2-signing-enabled", "true",
        "--v4-signing-enabled", "false",
        "--out", signed,
        unsigned,
    ])
    run([
        tools["java"], "-jar", tools["apksigner"], "verify",
        "--verbose", "--print-certs", signed,
    ])
    run([tools["aapt2"], "dump", "badging", signed])
    shutil.copy2(signed, OUTPUT)
    print(f"\nAPK_READY {OUTPUT} ({OUTPUT.stat().st_size:,} bytes)")
    return OUTPUT


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--toolchain", type=Path, required=True,
                        help="Prepared Java/Android build toolchain directory")
    parser.add_argument("--server-url",
                        default=os.environ.get(
                            "ARTA_ANDROID_SERVER_URL",
                            "https://unlimited313.site/arta-studio"),
                        help="Default server URL embedded in the APK")
    args = parser.parse_args()
    build(args.toolchain.expanduser().resolve(), args.server_url.strip())


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as exc:
        print(f"\nBUILD_FAILED command exited {exc.returncode}", file=sys.stderr)
        raise