#!/usr/bin/env python3
"""Join one additional Simorgh tool-Agent to the fleet.

The Agent sandbox runs only the GitHub-facing Monitor.  A per-slot GitHub
Actions Relay performs the host transport, so Arena sandboxes do not need
direct access to the cPanel/host network.  Each slot has one Relay, one
Monitor and one identity; duplicate slots are rejected.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FLEET = ROOT / "agent-fleet"
CONFIG = json.loads((FLEET / "fleet.json").read_text(encoding="utf-8"))
DEFAULT_KEY_FILE = ROOT / "arta_studio" / "data" / "public-bridge" / "agent-key"
RELAY_WORKFLOW = "simorgh-agent-fleet-relay.yml"
ACTIVE_RUN_STATES = {"queued", "in_progress", "waiting", "pending", "requested"}


def agent_id_for_slot(slot: int) -> str:
    low = int(CONFIG.get("worker_slot_min", 2))
    high = int(CONFIG.get("worker_slot_max", 31))
    if slot < low or slot > high:
        raise ValueError(f"slot must be between {low} and {high}; got {slot}")
    return f"{CONFIG.get('agent_id_prefix', 'arena-github-agent')}-{slot:02d}"


def valid_key(path: Path) -> bool:
    try:
        return path.is_file() and len(path.read_text(encoding="utf-8").strip()) >= 32
    except OSError:
        return False


def ensure_agent_key(path: Path, repository: str) -> None:
    """Load the protected host-deploy artifact without exposing its value."""
    if valid_key(path):
        print(f"SIMORGH_FLEET_KEY_READY {path}", flush=True)
        return
    if shutil.which("gh") is None:
        raise RuntimeError("GitHub CLI (gh) is required to fetch the protected Agent key artifact")
    query = '[.[] | select(.conclusion=="success")][0].databaseId'
    listed = subprocess.run(
        [
            "gh", "run", "list", "--repo", repository,
            "--workflow", "simorgh-host-deploy.yml", "--limit", "20",
            "--json", "databaseId,conclusion", "--jq", query,
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    run_id = listed.stdout.strip()
    if listed.returncode != 0 or not run_id or run_id == "null":
        raise RuntimeError(
            "Could not find a successful Simorgh Host Deploy run. "
            "Ask the owner to run the host deployment; do not invent a key."
        )
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="simorgh-fleet-key-") as temp_dir:
        downloaded = subprocess.run(
            [
                "gh", "run", "download", run_id, "--repo", repository,
                "-n", "simorgh-agent-key", "-D", temp_dir,
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        source = Path(temp_dir) / "agent-key"
        if downloaded.returncode != 0 or not valid_key(source):
            raise RuntimeError(
                "The simorgh-agent-key artifact is unavailable. "
                "Do not ask for or create a replacement secret in chat."
            )
        shutil.copy2(source, path)
    path.chmod(0o600)
    print(f"SIMORGH_FLEET_KEY_READY {path}", flush=True)


def gh_json(args: list[str]):
    result = subprocess.run(
        ["gh", *args],
        capture_output=True,
        text=True,
        check=False,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or "GitHub CLI request failed")
    return json.loads(result.stdout or "[]")


def relay_runs(repository: str) -> list[dict]:
    payload = gh_json([
        "run", "list", "--repo", repository, "--workflow", RELAY_WORKFLOW,
        "--limit", "60", "--json", "databaseId,displayTitle,status,conclusion,createdAt",
    ])
    return payload if isinstance(payload, list) else []


def active_relay_for_slot(repository: str, slot: int) -> dict | None:
    title = f"Simorgh Agent Fleet Relay slot {slot:02d}"
    for run in relay_runs(repository):
        if str(run.get("displayTitle") or "") == title and str(run.get("status") or "") in ACTIVE_RUN_STATES:
            return run
    return None


def start_relay(repository: str, branch: str, slot: int, *, replace: bool) -> str:
    existing = active_relay_for_slot(repository, slot)
    if existing and not replace:
        raise RuntimeError(
            f"slot {slot:02d} already has active Relay run {existing.get('databaseId')}; "
            "choose another slot or pass --replace if this is your previous session"
        )
    # With --replace the new run's per-slot concurrency group cancels the
    # previous run only after the replacement has been accepted.  This avoids
    # deliberately creating a heartbeat gap.
    dispatched = subprocess.run(
        [
            "gh", "workflow", "run", RELAY_WORKFLOW, "--repo", repository,
            "--ref", branch, "-f", f"slot={slot:02d}",
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    if dispatched.returncode != 0:
        raise RuntimeError(dispatched.stderr.strip() or "could not dispatch the fleet Relay")
    deadline = time.time() + 45
    while time.time() < deadline:
        run = active_relay_for_slot(repository, slot)
        if run and str(run.get("databaseId") or "") != str(existing.get("databaseId") if existing else ""):
            return str(run["databaseId"])
        time.sleep(2)
    raise RuntimeError("the fleet Relay was dispatched but its run did not appear within 45 seconds")


def cancel_relay(repository: str, run_id: str) -> None:
    if not run_id:
        return
    subprocess.run(
        ["gh", "run", "cancel", run_id, "--repo", repository],
        capture_output=True,
        text=True,
        check=False,
    )


def pump(stream) -> None:
    try:
        for line in iter(stream.readline, ""):
            sys.stdout.write(line)
            sys.stdout.flush()
    finally:
        stream.close()


def stop_process(process: subprocess.Popen) -> None:
    if process.poll() is not None:
        return
    process.terminate()
    try:
        process.wait(timeout=8)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait(timeout=5)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--slot", type=int, required=True, help="Worker slot 02-31; slot 01 is the manager")
    parser.add_argument("--replace", action="store_true", help="Replace this slot's previous Relay after a disconnected session")
    parser.add_argument(
        "--agent-key-file",
        type=Path,
        default=Path(os.environ.get("SIMORGH_AGENT_KEY_FILE", str(DEFAULT_KEY_FILE))),
    )
    args = parser.parse_args()
    repository = str(CONFIG["repository"])
    branch = str(CONFIG["branch"])
    try:
        agent_id = agent_id_for_slot(args.slot)
        key_file = args.agent_key_file.resolve()
        ensure_agent_key(key_file, repository)
        relay_run_id = start_relay(repository, branch, args.slot, replace=args.replace)
    except Exception as exc:
        raise SystemExit(f"SIMORGH_FLEET_JOIN_FAILED {exc}") from exc

    env = os.environ.copy()
    env.update({
        "SIMORGH_AGENT_ID": agent_id,
        "SIMORGH_AGENT_NAME": f"سیمرغ ایجنت GitHub {args.slot:02d}",
        "SIMORGH_AGENT_KEY_FILE": str(key_file),
        "SIMORGH_PUBLIC_BASE": str(CONFIG["base_url"]),
        "GITHUB_REPOSITORY": repository,
    })
    monitor = subprocess.Popen(
        [
            sys.executable, "-u", str(ROOT / "scripts" / "simorgh_agent_monitor.py"),
            "--agent-id", agent_id,
            "--agent-key-file", str(key_file),
            "--interval", str(CONFIG.get("monitor_interval_seconds", 15)),
        ],
        cwd=str(ROOT),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
    )
    thread = threading.Thread(target=pump, args=(monitor.stdout,), daemon=True)
    thread.start()

    stopped = False
    stop_event = threading.Event()
    relay_lock = threading.Lock()
    renew_seconds = int(CONFIG.get("relay_renew_seconds", 2700))

    def request_stop(signum, frame) -> None:
        nonlocal stopped
        stopped = True
        stop_event.set()

    def renew_relay() -> None:
        nonlocal relay_run_id
        delay = renew_seconds
        while not stop_event.wait(delay):
            with relay_lock:
                if stopped:
                    return
                try:
                    relay_run_id = start_relay(repository, branch, args.slot, replace=True)
                    print(
                        "SIMORGH_FLEET_RELAY_RENEWED "
                        + json.dumps({"agent_id": agent_id, "relay_run_id": relay_run_id}),
                        flush=True,
                    )
                    delay = renew_seconds
                except Exception as exc:
                    print(f"SIMORGH_FLEET_RELAY_RENEW_FAILED {exc}", flush=True)
                    delay = 60

    signal.signal(signal.SIGTERM, request_stop)
    signal.signal(signal.SIGINT, request_stop)
    threading.Thread(target=renew_relay, daemon=True).start()
    ready = {
        "agent_id": agent_id,
        "slot": args.slot,
        "relay_run_id": relay_run_id,
        "monitor_pid": monitor.pid,
        "admin_panel": CONFIG.get("admin_panel"),
        "capacity": 1,
    }
    print("SIMORGH_FLEET_AGENT_READY " + json.dumps(ready, ensure_ascii=False), flush=True)
    exit_code = 0
    try:
        while not stopped:
            monitor_rc = monitor.poll()
            if monitor_rc is not None:
                print(f"SIMORGH_FLEET_MONITOR_EXITED rc={monitor_rc}", flush=True)
                exit_code = monitor_rc or 1
                break
            time.sleep(1)
    finally:
        stopped = True
        stop_event.set()
        stop_process(monitor)
        with relay_lock:
            cancel_relay(repository, relay_run_id)
        print("SIMORGH_FLEET_AGENT_STOPPED " + agent_id, flush=True)
    raise SystemExit(exit_code)


if __name__ == "__main__":
    main()