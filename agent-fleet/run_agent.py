#!/usr/bin/env python3
"""Join one additional Simorgh tool-Agent to the fleet.

The Agent sandbox runs only the GitHub-facing Monitor.  A per-slot GitHub
Actions Relay performs the host transport, so Arena sandboxes do not need
direct access to the cPanel/host network.  Each slot has one Relay, one
Monitor and one identity; duplicate slots are rejected.
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import secrets
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FLEET = ROOT / "agent-fleet"
CONFIG = json.loads((FLEET / "fleet.json").read_text(encoding="utf-8"))
DEFAULT_KEY_FILE = ROOT / str(CONFIG.get("agent_key_path", "arta_studio/data/public-bridge/agent-key"))
RELAY_WORKFLOW = str(CONFIG.get("relay_workflow", "simorgh-agent-bridge.yml"))
RELAY_TITLE_PREFIX = str(CONFIG.get("relay_title_prefix", "Simorgh Agent Bridge"))
HOST_DEPLOY_WORKFLOW = str(CONFIG.get("host_deploy_workflow", "simorgh-host-deploy.yml"))
AGENT_KEY_ARTIFACT = str(CONFIG.get("agent_key_artifact", "simorgh-agent-key"))
KEY_BOOTSTRAP_WORKFLOW = str(CONFIG.get("key_bootstrap_workflow", "simorgh-agent-key-bootstrap.yml"))
ACTIVE_RUN_STATES = {"queued", "in_progress", "waiting", "pending", "requested"}


def agent_id_for_slot(slot: int) -> str:
    low = int(CONFIG.get("worker_slot_min", 2))
    high = int(CONFIG.get("worker_slot_max", 31))
    if slot < low or slot > high:
        raise ValueError(f"slot must be between {low} and {high}; got {slot}")
    return f"{CONFIG.get('agent_id_prefix', 'arena-github-agent')}-{slot:02d}"


def relay_title_for_slot(slot: int) -> str:
    return f"{RELAY_TITLE_PREFIX} slot {slot:02d}"


def current_git_branch() -> str:
    result = subprocess.run(
        ["git", "-C", str(ROOT), "branch", "--show-current"],
        capture_output=True,
        text=True,
        check=False,
    )
    return result.stdout.strip() if result.returncode == 0 else ""


def runtime_context() -> dict:
    """Identify a normal branch checkout or a bootstrap runtime.

    A bootstrap runtime is a read-only extraction of the configured branch.
    It lets an Arena session join the fleet without switching or creating a
    branch in that session's own repository.
    """
    expected = str(CONFIG["branch"])
    marker_path = ROOT / ".simorgh-fleet-runtime.json"
    if marker_path.is_file():
        try:
            marker = json.loads(marker_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            marker = {}
        source_branch = str(marker.get("source_branch") or "")
        source_repository = str(marker.get("source_repository") or "")
        return {
            "mode": "standalone",
            "expected": expected,
            "current": "",
            "source_branch": source_branch,
            "source_repository": source_repository,
            "source_commit": str(marker.get("source_commit") or ""),
            "runtime_root": str(ROOT),
            "ok": (
                source_branch == expected
                and source_repository == str(CONFIG["repository"])
            ),
        }
    current = current_git_branch()
    return {
        "mode": "git",
        "expected": expected,
        "current": current,
        "ok": current == expected,
        "runtime_root": str(ROOT),
    }


def ensure_expected_branch() -> None:
    context = runtime_context()
    if context["ok"]:
        return
    if context["mode"] == "standalone":
        raise RuntimeError(
            "standalone runtime source does not match fleet.json; "
            "run agent-fleet/bootstrap.py again"
        )
    raise RuntimeError(
        f"current branch is {context['current'] or 'detached HEAD'}; "
        f"check out {context['expected']} or run agent-fleet/bootstrap.py "
        "to use a read-only runtime without changing this session's branch"
    )


def agent_key_status(path: Path) -> dict:
    """Describe key presence and permissions without returning its value."""
    present = valid_key(path)
    mode = ""
    if path.is_file():
        try:
            mode = oct(stat.S_IMODE(path.stat().st_mode))
        except OSError:
            mode = "unknown"
    return {
        "path": str(path),
        "present": present,
        "mode": mode,
        "value_exposed": False,
    }


def valid_key(path: Path) -> bool:
    try:
        return path.is_file() and len(path.read_text(encoding="utf-8").strip()) >= 32
    except OSError:
        return False


def find_agent_key_file(root: Path) -> Path | None:
    """Find agent-key in both flat and gh-run-download nested layouts."""
    candidates = [root / "agent-key", root / AGENT_KEY_ARTIFACT / "agent-key"]
    try:
        candidates.extend(sorted(root.rglob("agent-key")))
    except OSError:
        pass
    seen: set[Path] = set()
    for candidate in candidates:
        if candidate in seen:
            continue
        seen.add(candidate)
        if valid_key(candidate):
            return candidate
    return None


def install_agent_key(source: Path, destination: Path) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, destination)
    destination.chmod(0o600)
    print(f"SIMORGH_FLEET_KEY_READY {destination}", flush=True)


def fetch_artifact_agent_key(path: Path, repository: str) -> None:
    """Try the protected Host Deploy artifact without exposing its value."""
    if shutil.which("gh") is None:
        raise RuntimeError("GitHub CLI (gh) is required")
    query = '[.[] | select(.conclusion=="success")][0].databaseId'
    listed = subprocess.run(
        [
            "gh", "run", "list", "--repo", repository,
            "--workflow", HOST_DEPLOY_WORKFLOW, "--limit", "20",
            "--json", "databaseId,conclusion", "--jq", query,
        ],
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )
    run_id = listed.stdout.strip()
    if listed.returncode != 0 or not run_id or run_id == "null":
        raise RuntimeError("no successful Host Deploy run was found")
    with tempfile.TemporaryDirectory(prefix="simorgh-fleet-key-") as temp_dir:
        downloaded = subprocess.run(
            [
                "gh", "run", "download", run_id, "--repo", repository,
                "-n", AGENT_KEY_ARTIFACT, "-D", temp_dir,
            ],
            capture_output=True,
            text=True,
            check=False,
            timeout=90,
        )
        if downloaded.returncode != 0:
            raise RuntimeError("the protected artifact could not be downloaded")
        source = find_agent_key_file(Path(temp_dir))
        if source is None:
            raise RuntimeError("the protected artifact has no valid agent-key file")
        install_agent_key(source, path)


def run_openssl(arguments: list[str], *, input_bytes: bytes | None = None) -> bytes:
    completed = subprocess.run(
        ["openssl", *arguments],
        input=input_bytes,
        capture_output=True,
        check=False,
        timeout=60,
    )
    if completed.returncode != 0:
        raise RuntimeError("local openssl operation failed")
    return completed.stdout


def bootstrap_agent_key(path: Path, repository: str, branch: str, slot: int) -> None:
    """Fetch the Bridge key encrypted to an ephemeral Agent-only RSA key.

    This fallback avoids GitHub Actions artifact blob storage, which some
    Agent sandboxes cannot reach.  Only the public key leaves the sandbox.
    """
    if shutil.which("gh") is None:
        raise RuntimeError("GitHub CLI (gh) is required")
    if shutil.which("openssl") is None:
        raise RuntimeError("openssl is required for encrypted key bootstrap")
    with tempfile.TemporaryDirectory(prefix="simorgh-fleet-key-bootstrap-") as temp_dir:
        temp = Path(temp_dir)
        private_key = temp / "agent-bootstrap-private.pem"
        public_key = temp / "agent-bootstrap-public.pem"
        run_openssl([
            "genpkey", "-algorithm", "RSA",
            "-pkeyopt", "rsa_keygen_bits:2048",
            "-out", str(private_key),
        ])
        run_openssl(["pkey", "-in", str(private_key), "-pubout", "-out", str(public_key)])
        request_id = secrets.token_hex(16)
        title = f"SIMORGH-KEY-{request_id}"
        print(
            "SIMORGH_FLEET_KEY_BOOTSTRAP_REQUEST "
            + json.dumps({"request_id": request_id, "slot": slot}),
            flush=True,
        )
        dispatched = subprocess.run(
            [
                "gh", "workflow", "run", KEY_BOOTSTRAP_WORKFLOW,
                "--repo", repository, "--ref", branch,
                "-f", f"slot={slot:02d}",
                "-f", f"request_id={request_id}",
                "-f", f"public_key={public_key.read_text(encoding='utf-8')}",
            ],
            capture_output=True,
            text=True,
            check=False,
            timeout=60,
        )
        if dispatched.returncode != 0:
            raise RuntimeError("could not dispatch encrypted key bootstrap")
        deadline = time.time() + 150
        payload: dict | None = None
        while time.time() < deadline:
            try:
                issues = gh_json([
                    "api", f"repos/{repository}/issues?state=all&per_page=100",
                ])
            except Exception:
                issues = []
            for issue in issues if isinstance(issues, list) else []:
                if str(issue.get("title") or "") != title:
                    continue
                try:
                    candidate = json.loads(str(issue.get("body") or "{}"))
                except json.JSONDecodeError:
                    continue
                if (
                    isinstance(candidate, dict)
                    and candidate.get("request_id") == request_id
                    and candidate.get("slot") == f"{slot:02d}"
                    and candidate.get("algorithm") == "RSA-OAEP-SHA256"
                    and candidate.get("ciphertext")
                ):
                    payload = candidate
                    break
            if payload is not None:
                break
            time.sleep(3)
        if payload is None:
            raise RuntimeError("encrypted key bootstrap timed out")
        try:
            ciphertext = base64.b64decode(str(payload["ciphertext"]), validate=True)
            plaintext = run_openssl(
                [
                    "pkeyutl", "-decrypt", "-inkey", str(private_key),
                    "-pkeyopt", "rsa_padding_mode:oaep",
                    "-pkeyopt", "rsa_oaep_md:sha256",
                ],
                input_bytes=ciphertext,
            )
            key = plaintext.decode("utf-8").strip()
        except Exception as exc:
            raise RuntimeError("could not decrypt the delivered Agent key") from exc
        if len(key) < 32:
            raise RuntimeError("decrypted Agent key is invalid")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(key + "\n", encoding="utf-8")
        path.chmod(0o600)
        print(f"SIMORGH_FLEET_KEY_READY {path} (encrypted-bootstrap)", flush=True)


def ensure_agent_key(
    path: Path,
    repository: str,
    *,
    slot: int | None = None,
    branch: str | None = None,
) -> None:
    """Load the protected Agent key without exposing its value.

    Normal runners use the Host Deploy artifact.  Sandboxes that cannot reach
    GitHub's artifact blob storage fall back to a one-time RSA-encrypted
    delivery through GitHub Actions and a closed GitHub issue.
    """
    if valid_key(path):
        try:
            path.chmod(0o600)
        except OSError:
            pass
        print(f"SIMORGH_FLEET_KEY_READY {path}", flush=True)
        return
    errors: list[str] = []
    try:
        fetch_artifact_agent_key(path, repository)
        return
    except Exception as exc:
        errors.append(f"artifact: {exc}")
    if slot is not None and branch:
        try:
            bootstrap_agent_key(path, repository, branch, slot)
            return
        except Exception as exc:
            errors.append(f"encrypted bootstrap: {exc}")
    raise RuntimeError(
        "Could not load the protected Agent key ("
        + "; ".join(errors)
        + "). Do not ask for or create a replacement secret in chat."
    )

def gh_json(args: list[str]):
    result = subprocess.run(
        ["gh", *args],
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or "GitHub CLI request failed")
    return json.loads(result.stdout or "[]")


def relay_runs(repository: str) -> list[dict]:
    payload = gh_json([
        "run", "list", "--repo", repository, "--workflow", RELAY_WORKFLOW,
        "--limit", str(int(CONFIG.get("relay_run_list_limit", 100))),
        "--json", "databaseId,displayTitle,status,conclusion,createdAt,url",
    ])
    return payload if isinstance(payload, list) else []


def active_relay_for_slot(repository: str, slot: int) -> dict | None:
    title = relay_title_for_slot(slot)
    for run in relay_runs(repository):
        if str(run.get("displayTitle") or "") == title and str(run.get("status") or "") in ACTIVE_RUN_STATES:
            return run
    return None


def status_snapshot(slot: int, key_file: Path) -> dict:
    """Return a secret-free view of this Worker's configuration and Relay.

    Heartbeat is reported by the Relay to Simorgh.  The per-Agent proof is the
    management panel row, which the owner can inspect without sharing the
    admin password with the Worker.
    """
    agent_id = agent_id_for_slot(slot)
    repository = str(CONFIG["repository"])
    runtime = runtime_context()
    expected = str(CONFIG["branch"])
    key = agent_key_status(key_file)
    github_auth_ok = False
    try:
        github_auth_ok = subprocess.run(
            ["gh", "auth", "status"],
            capture_output=True,
            text=True,
            check=False,
        ).returncode == 0
    except OSError:
        pass
    active = None
    latest = None
    error = ""
    try:
        runs = relay_runs(repository)
        title = relay_title_for_slot(slot)
        matching = [run for run in runs if str(run.get("displayTitle") or "") == title]
        latest = matching[0] if matching else None
        active = next(
            (run for run in matching if str(run.get("status") or "") in ACTIVE_RUN_STATES),
            None,
        )
    except Exception as exc:
        error = f"{type(exc).__name__}: {exc}"
    return {
        "agent_id": agent_id,
        "slot": slot,
        "repository": repository,
        "branch": {
            "expected": expected,
            "current": runtime.get("current", ""),
            "ok": runtime["ok"],
            "mode": runtime["mode"],
            "source_branch": runtime.get("source_branch", ""),
            "source_commit": runtime.get("source_commit", ""),
        },
        "runtime_root": runtime["runtime_root"],
        "github_auth_ok": github_auth_ok,
        "agent_key": key,
        "relay": {
            "active": active,
            "latest": latest,
            "error": error,
        },
        "heartbeat_verification": {
            "admin_panel": CONFIG.get("admin_panel"),
            "agent_name": f"سیمرغ ایجنت GitHub {slot:02d}",
            "ttl_seconds": int(CONFIG.get("heartbeat_ttl_seconds", 45)),
            "note": "Owner must confirm this Agent ID is online with bridge_enabled=true and a fresh last_heartbeat.",
        },
    }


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
        "--status",
        action="store_true",
        help="Print a secret-free configuration/Relay status and exit without starting a Monitor",
    )
    parser.add_argument(
        "--agent-key-file",
        type=Path,
        default=Path(os.environ.get("SIMORGH_AGENT_KEY_FILE", str(DEFAULT_KEY_FILE))),
    )
    args = parser.parse_args()
    repository = str(CONFIG["repository"])
    branch = str(CONFIG["branch"])
    if args.status:
        snapshot = status_snapshot(args.slot, args.agent_key_file.resolve())
        print(json.dumps(snapshot, ensure_ascii=False, indent=2))
        ok = (
            snapshot["branch"]["ok"]
            and snapshot["github_auth_ok"]
            and snapshot["agent_key"]["present"]
            and snapshot["relay"]["active"] is not None
        )
        raise SystemExit(0 if ok else 1)
    try:
        agent_id = agent_id_for_slot(args.slot)
        ensure_expected_branch()
        key_file = args.agent_key_file.resolve()
        ensure_agent_key(key_file, repository, slot=args.slot, branch=branch)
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
    def launch_monitor() -> subprocess.Popen:
        process = subprocess.Popen(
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
        threading.Thread(target=pump, args=(process.stdout,), daemon=True).start()
        return process

    monitor = launch_monitor()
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
        "capacity": int(CONFIG.get("default_capacity", 1)),
        "key_file": str(key_file),
    }
    print("SIMORGH_FLEET_AGENT_READY " + json.dumps(ready, ensure_ascii=False), flush=True)
    exit_code = 0
    restart_delay = 2
    try:
        while not stopped:
            monitor_rc = monitor.poll()
            if monitor_rc is not None:
                print(f"SIMORGH_FLEET_MONITOR_EXITED rc={monitor_rc}", flush=True)
                # A transient Monitor failure must not take the slot offline.
                # Keep the Relay alive and restore the Monitor until the
                # operator explicitly stops this long-running Agent process.
                if stop_event.wait(restart_delay):
                    break
                monitor = launch_monitor()
                restart_delay = min(30, max(2, restart_delay * 2))
                print(
                    "SIMORGH_FLEET_MONITOR_RESTARTED "
                    + json.dumps({
                        "agent_id": agent_id,
                        "monitor_pid": monitor.pid,
                        "relay_run_id": relay_run_id,
                        "next_restart_delay_seconds": restart_delay,
                    }),
                    flush=True,
                )
                continue
            restart_delay = 2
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