#!/usr/bin/env python3
"""Run a fleet Worker from a read-only runtime on the configured branch.

This is for Arena sessions that cannot switch their own repository branch.
It does not change the session's branch, create a branch, commit, or push.
It downloads the configured branch as a tarball, extracts only the Agent
runtime (`agent-fleet/` and `scripts/`) into a cache directory, writes a source
marker, and starts the normal `run_agent.py` entrypoint.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.parse
from datetime import datetime, timezone
from pathlib import Path

DEFAULT_REPOSITORY = "eafcmobil301-cell/arena-ai"
DEFAULT_BRANCH = "arena/3b4707a6-arena-ai"


def run_bytes(command: list[str], destination: Path) -> None:
    with destination.open("wb") as output:
        completed = subprocess.run(command, stdout=output, stderr=subprocess.PIPE, check=False)
    if completed.returncode != 0:
        raise RuntimeError(completed.stderr.decode("utf-8", errors="replace").strip() or "download failed")


def run_text(command: list[str]) -> str:
    completed = subprocess.run(command, capture_output=True, text=True, check=False)
    if completed.returncode != 0:
        raise RuntimeError(completed.stderr.strip() or "GitHub CLI request failed")
    return completed.stdout.strip()


def safe_members(archive: tarfile.TarFile) -> list[tarfile.TarInfo]:
    selected: list[tarfile.TarInfo] = []
    for member in archive.getmembers():
        parts = Path(member.name).parts
        if not parts or member.name.startswith("/") or ".." in parts:
            raise RuntimeError("unsafe path in source archive")
        if len(parts) < 2 or parts[1] not in {"agent-fleet", "scripts"}:
            continue
        if member.issym() or member.islnk():
            continue
        if member.isfile() or member.isdir():
            selected.append(member)
    return selected


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--slot", type=int, required=True, help="Worker slot 02-31")
    parser.add_argument("--replace", action="store_true", help="Replace this slot's previous Relay")
    parser.add_argument("--status", action="store_true", help="Only report runtime, key and Relay status")
    parser.add_argument("--agent-key-file", type=Path, help="Optional local Bridge key path")
    parser.add_argument("--runtime-dir", type=Path, help="Optional runtime cache directory")
    parser.add_argument("--repo", default=DEFAULT_REPOSITORY)
    parser.add_argument("--branch", default=DEFAULT_BRANCH)
    args = parser.parse_args()

    if shutil.which("gh") is None:
        raise SystemExit("SIMORGH_FLEET_BOOTSTRAP_FAILED gh is required")

    branch_slug = args.branch.replace("/", "-")
    runtime = (args.runtime_dir or (
        Path.home() / ".cache" / "simorgh-agent-fleet"
        / args.repo.replace("/", "-") / branch_slug / f"slot-{args.slot:02d}"
    )).resolve()

    try:
        commit = run_text([
            "gh", "api",
            f"repos/{args.repo}/commits/{urllib.parse.quote(args.branch, safe='')}",
            "--jq", ".sha",
        ])
        with tempfile.TemporaryDirectory(prefix="simorgh-fleet-bootstrap-") as temp_dir:
            temp = Path(temp_dir)
            archive_path = temp / "source.tar.gz"
            run_bytes(
                ["gh", "api", f"repos/{args.repo}/tarball/{args.branch}"],
                archive_path,
            )
            with tarfile.open(archive_path, "r:gz") as archive:
                archive.extractall(temp, members=safe_members(archive))
            roots = [path for path in temp.iterdir() if path.is_dir()]
            source = next(
                (path for path in roots if (path / "agent-fleet" / "run_agent.py").is_file()),
                None,
            )
            if source is None:
                raise RuntimeError("the configured branch does not contain agent-fleet/run_agent.py")
            if not (source / "scripts" / "simorgh_agent_monitor.py").is_file():
                raise RuntimeError("the configured branch does not contain the Agent Monitor")

            runtime.mkdir(parents=True, exist_ok=True)
            for name in ("agent-fleet", "scripts"):
                destination = runtime / name
                if destination.exists():
                    shutil.rmtree(destination)
                shutil.copytree(
                    source / name,
                    destination,
                    ignore=shutil.ignore_patterns("__pycache__", "*.pyc"),
                )
            marker = {
                "source_repository": args.repo,
                "source_branch": args.branch,
                "source_commit": commit,
                "created_at": datetime.now(timezone.utc).isoformat(),
            }
            (runtime / ".simorgh-fleet-runtime.json").write_text(
                json.dumps(marker, ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8",
            )
    except Exception as exc:
        raise SystemExit(f"SIMORGH_FLEET_BOOTSTRAP_FAILED {exc}") from exc

    forward = ["--slot", str(args.slot)]
    if args.replace:
        forward.append("--replace")
    if args.status:
        forward.append("--status")
    if args.agent_key_file:
        forward += ["--agent-key-file", str(args.agent_key_file.resolve())]
    print("SIMORGH_FLEET_BOOTSTRAP_READY " + json.dumps({
        "runtime_root": str(runtime),
        "source_repository": args.repo,
        "source_branch": args.branch,
        "source_commit": commit,
        "slot": args.slot,
        "branch_changed": False,
    }, ensure_ascii=False), flush=True)
    os.execv(
        sys.executable,
        [sys.executable, str(runtime / "agent-fleet" / "run_agent.py"), *forward],
    )


if __name__ == "__main__":
    main()