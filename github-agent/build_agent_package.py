#!/usr/bin/env python3
"""Build a self-contained Simorgh tool-Agent folder and zip archive.

The package contains the actual transport/monitor/progress/reply executables
from this checkout; it never contains Agent keys, passwords or tokens.
"""
from __future__ import annotations

import argparse
import shutil
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "github-agent"
RUNTIME_SCRIPTS = (
    "agent_relay_crypto.py",
    "simorgh_agent_monitor.py",
    "simorgh_agent_progress.py",
    "simorgh_agent_reply.py",
    "simorgh_agent_relay.py",
)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=ROOT / "output" / "simorgh-agent",
        help="Directory that will contain Simorgh-Agent/ and Simorgh-Agent.zip",
    )
    args = parser.parse_args()
    output_dir = args.output_dir.resolve()
    out = output_dir / "Simorgh-Agent"
    archive = output_dir / "Simorgh-Agent.zip"
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    for source in SOURCE.iterdir():
        if source.name in {"scripts", "__pycache__"} or source.suffix == ".pyc":
            continue
        target = out / source.name
        if source.is_dir():
            shutil.copytree(source, target)
        else:
            shutil.copy2(source, target)
    scripts = out / "scripts"
    scripts.mkdir()
    for name in RUNTIME_SCRIPTS:
        shutil.copy2(ROOT / "scripts" / name, scripts / name)
    if archive.exists():
        archive.unlink()
    with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED) as bundle:
        for path in sorted(out.rglob("*")):
            if path.is_file():
                bundle.write(path, Path("Simorgh-Agent") / path.relative_to(out))
    print(f"AGENT_FOLDER_READY {out}")
    print(f"AGENT_ARCHIVE_READY {archive} {archive.stat().st_size}")


if __name__ == "__main__":
    main()
