#!/usr/bin/env python3
"""Build the Simorgh PHP public bridge and its static web app."""
from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "arta_public"
STATIC = ROOT / "arta_studio" / "static"
DIST = SOURCE / "dist"


def main() -> None:
    if DIST.exists():
        shutil.rmtree(DIST)
    (DIST / "static" / "downloads").mkdir(parents=True, exist_ok=True)

    for name in ("index.php", "bootstrap.php", "platform.php", "fastlane.php", "routes_platform.php", "relay.php", "studio.php", "worker-tick.php", ".htaccess", ".user.ini"):
        shutil.copy2(SOURCE / name, DIST / name)
    shutil.copy2(SOURCE / "index.html", DIST / "index.html")
    shutil.copy2(SOURCE / "admin.html", DIST / "admin.html")
    shutil.copy2(SOURCE / "fleet-command.json", DIST / "fleet-command.json")
    shutil.copytree(SOURCE / "static", DIST / "static", dirs_exist_ok=True)

    for apk_name in ("Simorgh-Studio.apk",):
        apk = STATIC / "downloads" / apk_name
        if apk.is_file():
            shutil.copy2(apk, DIST / "static" / "downloads" / apk.name)
    extension = ROOT / "chrome-extension"
    if extension.is_dir():
        shutil.make_archive(
            str(DIST / "static" / "downloads" / "Simorgh-Fleet-Pilot"),
            "zip",
            root_dir=extension,
        )
    subprocess.run(
        [
            sys.executable,
            str(ROOT / "github-agent" / "build_agent_package.py"),
            "--output-dir",
            str(DIST / "static" / "downloads"),
        ],
        check=True,
    )
    print(f"PUBLIC_BRIDGE_READY {DIST}")


if __name__ == "__main__":
    main()
