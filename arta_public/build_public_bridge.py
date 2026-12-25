#!/usr/bin/env python3
"""Build the PHP public bridge and adapt ARTA's web client to /arta-studio."""
from __future__ import annotations

import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "arta_public"
STATIC = ROOT / "arta_studio" / "static"
DIST = SOURCE / "dist"


def adapt_app_js(source: str) -> str:
    helper = '''const ARTA_API_BASE = "/arta-studio";
const artaApi = (path) => `${ARTA_API_BASE}${path}`;

'''
    source = source.replace('"use strict";\n\n', '"use strict";\n\n' + helper, 1)

    # Route same-origin API calls through the public sub-directory.
    pattern = re.compile(r"fetch\(([\"'`])(/api/.*?)\1(\s*[,)])")
    source = pattern.sub(lambda match: f"fetch(artaApi({match.group(1)}{match.group(2)}{match.group(1)}){match.group(3)}", source)
    source = source.replace(
        'if (value.startsWith("/api/files/") || value.startsWith("/api/jobs/")) return value;',
        'if (value.startsWith("/api/")) return artaApi(value);',
    )
    return source


def adapt_index(source: str) -> str:
    replacements = {
        'href="/static/styles.css"': 'href="static/styles.css"',
        'src="/static/app.js"': 'src="static/app.js"',
        'href="/static/downloads/ARTA-Studio.apk"': 'href="static/downloads/ARTA-Studio.apk"',
        'href="/"': 'href="./"',
    }
    for old, new in replacements.items():
        source = source.replace(old, new)
    return source


def main() -> None:
    if DIST.exists():
        shutil.rmtree(DIST)
    (DIST / "static" / "downloads").mkdir(parents=True, exist_ok=True)

    for name in ("index.php", "bootstrap.php", ".htaccess", ".user.ini"):
        shutil.copy2(SOURCE / name, DIST / name)

    app_js = adapt_app_js((STATIC / "app.js").read_text(encoding="utf-8"))
    if "fetch(artaApi(" not in app_js:
        raise SystemExit("Could not adapt API calls for public sub-directory")
    (DIST / "static" / "app.js").write_text(app_js, encoding="utf-8")
    shutil.copy2(STATIC / "styles.css", DIST / "static" / "styles.css")
    (DIST / "index.html").write_text(
        adapt_index((STATIC / "index.html").read_text(encoding="utf-8")),
        encoding="utf-8",
    )

    apk = STATIC / "downloads" / "ARTA-Studio.apk"
    if apk.is_file():
        shutil.copy2(apk, DIST / "static" / "downloads" / apk.name)
    print(f"PUBLIC_BRIDGE_READY {DIST}")


if __name__ == "__main__":
    main()
