#!/usr/bin/env python3
"""Simorgh Agent Bridge relay.

The public application writes encrypted user commands to GitHub issues.  A
connected tool-using Agent reads them with ``simorgh_agent_monitor.py`` and
answers with ``simorgh_agent_reply.py``.  This relay performs the transport in
both directions; it never invents an answer.

Artifacts referenced by a response are downloaded from the Agent's GitHub
release, uploaded to the protected Simorgh file store, and returned as normal
private ``/api/files/...`` URLs in the originating conversation.
"""
from __future__ import annotations

import base64
import hashlib
import json
import mimetypes
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from agent_relay_crypto import decrypt_bytes, decrypt_payload, encrypt_payload  # noqa: E402

HOST = os.environ.get("SIMORGH_CPANEL_HOST", os.environ.get("ARTA_CPANEL_HOST", "765433128.cloudylink.com"))
CPANEL_USER = os.environ.get("SIMORGH_CPANEL_USER", os.environ.get("ARTA_CPANEL_USER", "unsite"))
CPANEL_PASS = os.environ.get("SIMORGH_CPANEL_PASS", os.environ.get("ARTA_CPANEL_PASS", ""))
DATA_DIR = os.environ.get("SIMORGH_DATA_DIR", os.environ.get("ARTA_DATA_DIR", "/home/unsite/arta-studio-data-3b4707a6"))
BASE = os.environ.get("SIMORGH_PUBLIC_BASE", os.environ.get("ARTA_PUBLIC_BASE", "https://unlimited313.site/arta-studio")).rstrip("/")
REPO = os.environ.get("GITHUB_REPOSITORY", "eafcmobil301-cell/arena-ai")
ISSUE_PREFIX = "SIMORGH-REQ-"
PROGRESS_PREFIX = "SIMORGH_PROGRESS_V1 "
RELAY_PREFIX = "SIMORGH_RELAY_V1 "
AGENT_ID = os.environ.get("SIMORGH_AGENT_ID", "simorgh-tool-agent").strip() or "simorgh-tool-agent"
AGENT_NAME = os.environ.get("SIMORGH_AGENT_NAME", AGENT_ID).strip() or AGENT_ID
AGENT_CAPACITY = max(1, int(os.environ.get("SIMORGH_AGENT_CAPACITY", "1") or "1"))
AGENT_MANAGER = os.environ.get("SIMORGH_AGENT_MANAGER", "").strip().lower() in {"1", "true", "yes", "on"}
POLL_SECONDS = max(5.0, float(os.environ.get("SIMORGH_RELAY_POLL_SECONDS", "20") or "20"))
_STATE_SLUG = re.sub(r"[^A-Za-z0-9_.-]+", "-", AGENT_ID) or "agent"
STATE_PATH = Path(os.environ.get("SIMORGH_RELAY_STATE", f"/tmp/simorgh_agent_relay_state_{_STATE_SLUG}.json"))
ARTIFACT_DIR = Path(os.environ.get("SIMORGH_ARTIFACT_DIR", f"/tmp/simorgh-agent-artifacts/{_STATE_SLUG}"))
GITHUB_BLOB_SCHEME = "github-blob://"


def log(message: str) -> None:
    print(f"[simorgh-bridge] {message}", flush=True)


def cpanel_agent_key() -> str:
    query = urllib.parse.urlencode({"dir": DATA_DIR, "file": "agent-key"})
    request = urllib.request.Request(
        f"https://{HOST}:2083/execute/Fileman/get_file_content?{query}",
        headers={"Authorization": "Basic " + base64.b64encode(f"{CPANEL_USER}:{CPANEL_PASS}".encode()).decode()},
    )
    with urllib.request.urlopen(request, timeout=45) as response:
        data = json.loads(response.read().decode("utf-8"))
    key = str((data.get("data") or {}).get("content") or "").strip()
    if data.get("status") != 1 or len(key) < 32:
        raise RuntimeError("Could not retrieve the Simorgh Agent key from protected hosting storage")
    return key


def configured_agent_key() -> str:
    """Load the shared Bridge key without requiring cPanel in Agent sandboxes.

    The main GitHub-hosted Relay keeps using protected cPanel storage.  A
    fleet Agent that was given this repository can instead use the same
    protected Actions artifact as the monitor, or an explicit environment
    value.  The key is never printed or written to Git.
    """
    direct = os.environ.get("SIMORGH_AGENT_KEY", "").strip()
    if len(direct) >= 32:
        return direct
    key_file = Path(os.environ.get(
        "SIMORGH_AGENT_KEY_FILE",
        str(ROOT / "arta_studio" / "data" / "public-bridge" / "agent-key"),
    ))
    if key_file.is_file():
        key = key_file.read_text(encoding="utf-8").strip()
        if len(key) >= 32:
            return key
    if CPANEL_PASS:
        return cpanel_agent_key()
    raise SystemExit(
        "Simorgh Agent key is unavailable. Run agent-fleet/run_agent.py so it "
        "can load the protected simorgh-agent-key artifact, or set "
        "SIMORGH_AGENT_KEY_FILE."
    )


def bridge(path: str, key: str, *, method: str = "GET", payload: dict | None = None) -> dict:
    body = None if payload is None else json.dumps(payload, ensure_ascii=False).encode("utf-8")
    request = urllib.request.Request(
        BASE + path,
        data=body,
        method=method,
        headers={
            "X-Simorgh-Agent-Key": key,
            "X-ARTA-Agent-Key": key,
            "X-Simorgh-Agent-Id": AGENT_ID,
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
        },
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        return json.loads(response.read().decode("utf-8"))


def gh_api(
    path: str,
    *,
    method: str = "GET",
    fields: dict | None = None,
    cache_seconds: int = 0,
) -> dict | list:
    command = ["gh", "api"]
    if method == "GET" and cache_seconds > 0:
        # Comment polling is the hot path.  A short local cache keeps several
        # fleet Relays below the shared GitHub App installation rate limit.
        command += ["--cache", f"{max(1, int(cache_seconds))}s"]
    command += [path]
    if method != "GET":
        command += ["-X", method]
    for key, value in (fields or {}).items():
        command += ["-f", f"{key}={value}"]
    result = subprocess.run(command, capture_output=True, text=True, check=False)
    if result.returncode != 0:
        detail = result.stderr.strip() or "GitHub API request failed"
        if "rate limit" in detail.lower():
            # The installation quota is shared by every Relay.  Back off
            # instead of multiplying 403 responses across the whole fleet.
            log("GitHub API rate limit reached; backing off for 300 seconds")
            time.sleep(300)
        raise RuntimeError(detail)
    return json.loads(result.stdout or "{}")


def load_state() -> dict:
    try:
        value = json.loads(STATE_PATH.read_text())
        return value if isinstance(value, dict) else {}
    except Exception:
        return {"issues": {}, "answered": []}


def save_state(state: dict) -> None:
    STATE_PATH.write_text(json.dumps(state))


def request_belongs_to_this_relay(state: dict, request_id: str) -> bool:
    """Return whether a recovered GitHub Issue belongs to this Agent.

    A fleet uses one repository for transport.  Without this check a Relay
    could see another Agent's Issue, read its answer comment and try to
    deliver that answer as itself.  The server rejects that, but the polling
    loop would keep retrying; ownership keeps each Relay on its own Jobs.
    """
    owners = state.get("issue_agents") if isinstance(state.get("issue_agents"), dict) else {}
    owner = str(owners.get(request_id, AGENT_ID) or "")
    return owner == AGENT_ID


def http_error_detail(exc: urllib.error.HTTPError) -> str:
    """Read a short API error body for logs without exposing credentials."""
    try:
        body = exc.read().decode("utf-8", errors="replace").strip()
    except Exception:
        body = ""
    return body[:400]


def close_issue(issue_number: int, reason: str) -> None:
    """Close a transport Issue after its request was completed elsewhere."""
    try:
        gh_api(f"repos/{REPO}/issues/{issue_number}/comments", method="POST", fields={
            "body": f"SIMORGH_RELAY_V1 {reason}",
        })
    except Exception:
        pass
    gh_api(f"repos/{REPO}/issues/{issue_number}", method="PATCH", fields={"state": "closed"})


def find_open_request_issue(request_id: str, agent_key: str) -> tuple[int, str] | None:
    """Find an already-open transport Issue before creating a duplicate.

    Several Relays poll the same Bridge.  If a request moves while it is still
    pending, the new owner must reuse or retire the old transport Issue instead
    of publishing a second copy of the same command.
    """
    expected_title = f"{ISSUE_PREFIX}{request_id}"
    try:
        issues = gh_api(f"repos/{REPO}/issues?state=open&per_page=100")
    except Exception as exc:
        log(f"open Issue lookup for {request_id} failed: {type(exc).__name__}: {exc}")
        return None
    for issue in issues if isinstance(issues, list) else []:
        if str(issue.get("title") or "") != expected_title:
            continue
        try:
            payload = decrypt_payload(str(issue.get("body") or ""), agent_key)
        except Exception:
            continue
        return int(issue.get("number") or 0), str(payload.get("assigned_agent_id") or "")
    return None


def retire_unusable_request_issue(request_id: str, issue_number: int, agent_key: str) -> bool:
    """Close an Issue whose request is completed or owned by another Agent."""
    try:
        current = bridge(f"/api/agent-bridge/requests/{request_id}", agent_key)
        request = current.get("request") if isinstance(current.get("request"), dict) else {}
    except Exception as exc:
        log(f"request status lookup for {request_id} failed: {type(exc).__name__}: {exc}")
        return False
    status = str(request.get("status") or "")
    assigned = str(request.get("assigned_agent_id") or "")
    if status == "completed" or (assigned and assigned != AGENT_ID) or status not in {"pending", "claimed"}:
        close_issue(issue_number, f"request no longer deliverable (status={status or 'unknown'}, assigned={assigned or 'none'})")
        log(f"closed stale issue #{issue_number} for {request_id} status={status or 'unknown'} assigned={assigned or 'none'}")
        return True
    return False


def download_github_blob(source_url: str, target: Path, agent_key: str) -> Path:
    """Fetch and decrypt an original artifact from the GitHub Blob fallback."""
    if not agent_key:
        raise RuntimeError("Encrypted GitHub Blob transport requires the Agent key")
    blob_sha = source_url[len(GITHUB_BLOB_SCHEME):].strip().lower()
    if len(blob_sha) != 40 or any(char not in "0123456789abcdef" for char in blob_sha):
        raise RuntimeError("Invalid encrypted GitHub Blob reference")
    result = subprocess.run(
        ["gh", "api", f"repos/{REPO}/git/blobs/{blob_sha}"],
        capture_output=True,
        text=True,
        check=False,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or "Could not read encrypted GitHub Blob")
    payload = json.loads(result.stdout or "{}")
    encoded = str(payload.get("content") or "")
    if not encoded or str(payload.get("encoding") or "") != "base64":
        raise RuntimeError("Encrypted GitHub Blob has no base64 content")
    packet = base64.b64decode(encoded)
    try:
        legacy_text = packet.decode("utf-8")
    except UnicodeDecodeError:
        legacy_text = ""
    if legacy_text.startswith("SIMORGH_RELAY_V1 "):
        # Backward-compatible path for a Worker whose read-only runtime only
        # has encrypt_payload().  The plaintext media still never leaves the
        # Worker; it is base64-encoded inside an authenticated Relay envelope.
        payload = decrypt_payload(legacy_text, agent_key)
        if str(payload.get("format") or "") != "simorgh-legacy-blob-v1":
            raise RuntimeError("Unsupported legacy encrypted GitHub Blob payload")
        encoded_media = str(payload.get("data") or "")
        media = base64.b64decode(encoded_media, validate=True)
        expected = str(payload.get("sha256") or "").strip().lower()
        actual = hashlib.sha256(media).hexdigest()
        if not expected or actual != expected:
            raise RuntimeError("Legacy encrypted GitHub Blob checksum mismatch")
        target.write_bytes(media)
    else:
        target.write_bytes(decrypt_bytes(packet, agent_key))
    return target


def download_artifact(
    source_url: str,
    request_id: str,
    name: str,
    agent_key: str = "",
) -> Path:
    ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)
    target_dir = ARTIFACT_DIR / request_id
    target_dir.mkdir(parents=True, exist_ok=True)
    safe_name = Path(name).name or ("artifact-" + uuid.uuid4().hex[:8])
    target = target_dir / safe_name
    if source_url.startswith(GITHUB_BLOB_SCHEME):
        download_github_blob(source_url, target, agent_key)
    else:
        request = urllib.request.Request(source_url, headers={"User-Agent": "Simorgh-Agent-Bridge/2"})
        with urllib.request.urlopen(request, timeout=240) as response, target.open("wb") as output:
            while True:
                chunk = response.read(1024 * 1024)
                if not chunk:
                    break
                output.write(chunk)
    if target.stat().st_size <= 0:
        raise RuntimeError("Downloaded artifact is empty")
    return target


def upload_artifact(path: Path, name: str, kind: str, request_id: str, key: str, media: dict) -> dict:
    boundary = "----SimorghAgent" + uuid.uuid4().hex
    fields = {
        "request_id": request_id,
        "name": name,
        "kind": kind,
        "media": json.dumps(media or {}, ensure_ascii=False),
    }
    chunks: list[bytes] = []
    for key_name, value in fields.items():
        chunks.append(
            (
                f"--{boundary}\r\nContent-Disposition: form-data; name=\"{key_name}\"\r\n\r\n"
                f"{value}\r\n"
            ).encode("utf-8")
        )
    mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    chunks.append(
        (
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; "
            f"filename=\"{path.name}\"\r\nContent-Type: {mime}\r\n\r\n"
        ).encode("utf-8")
    )
    chunks.append(path.read_bytes())
    chunks.append(f"\r\n--{boundary}--\r\n".encode("utf-8"))
    body = b"".join(chunks)
    request = urllib.request.Request(
        BASE + "/api/agent-bridge/artifacts",
        data=body,
        method="POST",
        headers={
            "X-Simorgh-Agent-Key": key,
            "X-ARTA-Agent-Key": key,
            "X-Simorgh-Agent-Id": AGENT_ID,
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            "Content-Length": str(len(body)),
            "Cache-Control": "no-store",
        },
    )
    with urllib.request.urlopen(request, timeout=300) as response:
        payload = json.loads(response.read().decode("utf-8"))
    record = payload.get("file") if isinstance(payload, dict) else None
    if not isinstance(record, dict) or not record.get("url"):
        raise RuntimeError("Simorgh did not return an artifact URL")
    return record


def materialize_result(
    result: dict,
    request_id: str,
    key: str,
    shared_cache: dict[str, dict] | None = None,
) -> dict:
    """Replace Agent-hosted artifact references with private Simorgh URLs.

    ``shared_cache`` is reused across staged progress and the final answer so
    the same real file is imported once, not duplicated in the user's store.
    """
    cache: dict[str, dict] = shared_cache if isinstance(shared_cache, dict) else {}

    def materialize(item):
        if not isinstance(item, dict):
            return item
        source_url = str(item.get("source_url") or item.get("github_url") or "")
        if source_url == "":
            return item
        if source_url in cache:
            stored = cache[source_url]
        else:
            name = str(item.get("name") or Path(urllib.parse.urlparse(source_url).path).name or "artifact.bin")
            kind = str(item.get("kind") or "other")
            media = item.get("media") if isinstance(item.get("media"), dict) else {}
            local = download_artifact(source_url, request_id, name, agent_key=key)
            expected_digest = str(item.get("sha256") or "").strip().lower()
            if expected_digest:
                actual_digest = hashlib.sha256(local.read_bytes()).hexdigest()
                if actual_digest != expected_digest:
                    raise RuntimeError(
                        f"Artifact checksum mismatch for {name}: "
                        f"expected {expected_digest}, got {actual_digest}"
                    )
            stored = upload_artifact(local, name, kind, request_id, key, media)
            stored_size = int(stored.get("size_bytes") or 0)
            if stored_size and stored_size != local.stat().st_size:
                raise RuntimeError(
                    f"Artifact size changed in Simorgh storage for {name}: "
                    f"{local.stat().st_size} -> {stored_size}"
                )
            cache[source_url] = stored
            log(
                f"artifact stored for {request_id}: {stored.get('name')} -> "
                f"{stored.get('url')} bytes={local.stat().st_size} sha256={expected_digest or 'not-supplied'}"
            )
        merged = {key_name: value for key_name, value in item.items() if key_name not in {"source_url", "github_url"}}
        merged.update(stored)
        if isinstance(item.get("media"), dict) and not merged.get("media"):
            merged["media"] = item["media"]
        return merged

    result = dict(result)
    if isinstance(result.get("primary"), dict):
        result["primary"] = materialize(result["primary"])
    artifacts = result.get("artifacts")
    if isinstance(artifacts, list):
        result["artifacts"] = [materialize(item) for item in artifacts]
    sections = result.get("sections")
    if isinstance(sections, list):
        updated_sections = []
        for section in sections:
            if not isinstance(section, dict):
                continue
            section = dict(section)
            if isinstance(section.get("primary"), dict):
                section["primary"] = materialize(section["primary"])
            if isinstance(section.get("artifacts"), list):
                section["artifacts"] = [materialize(item) for item in section["artifacts"]]
            updated_sections.append(section)
        result["sections"] = updated_sections
    return result


def main() -> None:
    agent_key = configured_agent_key()
    state = load_state()
    state.setdefault("issues", {})
    state.setdefault("answered", [])
    state.setdefault("progress_comments", [])
    state.setdefault("issue_agents", {})
    state.setdefault("artifact_cache", {})
    state.setdefault("staged_previews", {})
    log(f"Simorgh tool-agent relay connected; agent={AGENT_ID} capacity={AGENT_CAPACITY}; waiting for user commands")

    while True:
        try:
            # Report capacity from the server's current assignment view, not
            # from stale GitHub Issues.  A request may have been reassigned to
            # another Agent after its Issue was published; counting that old
            # Issue would make this Agent look permanently busy.
            reported_active = max(0, int(state.get("active_jobs", 0) or 0))
            heartbeat = {
                "agent_id": AGENT_ID,
                "name": AGENT_NAME,
                "capacity": AGENT_CAPACITY,
                "active_jobs": min(reported_active, AGENT_CAPACITY),
                "bridge_enabled": True,
                "version": "simorgh-bridge-relay-4",
                "metadata": {"transport": "github-issue-relay", "manager": AGENT_MANAGER},
            }
            if AGENT_MANAGER:
                heartbeat["is_manager"] = True
            heartbeat_ack = bridge("/api/agent-bridge/heartbeat", agent_key, method="POST", payload=heartbeat)
            if not state.get("heartbeat_logged"):
                ack_agent = heartbeat_ack.get("agent") if isinstance(heartbeat_ack.get("agent"), dict) else {}
                log("heartbeat ok " + json.dumps({
                    "agent_id": AGENT_ID,
                    "at": heartbeat_ack.get("at"),
                    "online": heartbeat_ack.get("online"),
                    "bridge_enabled": ack_agent.get("bridge_enabled"),
                    "capacity": ack_agent.get("capacity", AGENT_CAPACITY),
                }, ensure_ascii=False))
                state["heartbeat_logged"] = True
                save_state(state)
            inbox = bridge("/api/agent-bridge/inbox?agent_id=" + urllib.parse.quote(AGENT_ID), agent_key)
            pending = inbox.get("requests") or []
            # The inbox is the authoritative set of pending Jobs currently
            # assigned to this Agent.  Store it for the next heartbeat so the
            # dispatcher sees real capacity even after reassignments.
            state["active_jobs"] = min(len(pending), AGENT_CAPACITY)
            save_state(state)

            # Recover issue numbers before publishing any pending request.
            # A restarted runner must reuse an open issue, not create a
            # duplicate command for the same Simorgh Job.
            if not state["issues"]:
                open_issues = gh_api(f"repos/{REPO}/issues?state=open&per_page=100")
                for issue in open_issues if isinstance(open_issues, list) else []:
                    title = str(issue.get("title") or "")
                    number = int(issue.get("number") or 0)
                    if title.startswith(ISSUE_PREFIX):
                        recovered_id = title.removeprefix(ISSUE_PREFIX)
                        try:
                            recovered = decrypt_payload(str(issue.get("body") or ""), agent_key)
                            recovered_agent = str(recovered.get("assigned_agent_id") or "")
                        except Exception:
                            recovered_agent = ""
                        if recovered_agent not in ("", AGENT_ID):
                            continue
                        state["issues"][recovered_id] = number
                        state["issue_agents"][recovered_id] = recovered_agent or AGENT_ID
                        save_state(state)

            for item in pending:
                request_id = str(item.get("id") or "")
                if not request_id or request_id in state["issues"]:
                    continue
                assigned = str(item.get("assigned_agent_id") or "")
                if assigned and assigned != AGENT_ID:
                    continue
                existing = find_open_request_issue(request_id, agent_key)
                if existing is not None:
                    existing_number, existing_owner = existing
                    if existing_number and existing_owner in {"", AGENT_ID}:
                        state["issues"][request_id] = existing_number
                        state["issue_agents"][request_id] = AGENT_ID
                        save_state(state)
                        log(f"reusing existing issue #{existing_number} for {request_id}")
                        continue
                    if existing_number:
                        close_issue(existing_number, f"superseded by reassignment to {AGENT_ID}")
                        log(f"closed superseded issue #{existing_number} for {request_id} (was {existing_owner or 'unassigned'})")
                history = item.get("history") if isinstance(item.get("history"), list) else []
                messages = item.get("messages") if isinstance(item.get("messages"), list) else []
                encrypted = encrypt_payload({
                    "request_id": request_id,
                    "message": str(item.get("message") or ""),
                    "created_at": str(item.get("created_at") or ""),
                    "file_id": item.get("file_id"),
                    "subtitle_file_id": item.get("subtitle_file_id"),
                    "conversation_id": item.get("conversation_id"),
                    "job_id": item.get("job_id"),
                    "model": item.get("model"),
                    "route": "assistant",
                    "assigned_agent_id": AGENT_ID,
                    "history": history,
                    "messages": messages,
                }, agent_key)
                issue = gh_api(f"repos/{REPO}/issues", method="POST", fields={
                    "title": f"{ISSUE_PREFIX}{request_id}",
                    "body": encrypted,
                })
                state["issues"][request_id] = int(issue["number"])
                state["issue_agents"][request_id] = AGENT_ID
                save_state(state)
                log(f"published encrypted request {request_id} as issue #{issue['number']} for {AGENT_ID}")
                try:
                    bridge(
                        f"/api/agent-bridge/requests/{request_id}/progress",
                        agent_key,
                        method="POST",
                        payload={
                            "agent_id": AGENT_ID,
                            "stage": "reading",
                            "message": f"Agent دستور را گرفت؛ {len(history)} پیام قبلی این گفت‌وگو در حال بررسی است…",
                            "progress": 0.16,
                        },
                    )
                except Exception as exc:
                    log(f"progress update for {request_id} failed: {type(exc).__name__}: {exc}")

            for request_id, issue_number in list(state["issues"].items()):
                if request_id in state["answered"]:
                    continue
                if not request_belongs_to_this_relay(state, request_id):
                    continue
                try:
                    comments = gh_api(
                        f"repos/{REPO}/issues/{issue_number}/comments?per_page=100",
                        cache_seconds=45,
                    )
                    answer_payload = None
                    for comment in comments if isinstance(comments, list) else []:
                        body = str(comment.get("body") or "").strip()
                        comment_id = int(comment.get("id") or 0)
                        if body.startswith(PROGRESS_PREFIX):
                            if comment_id in state["progress_comments"]:
                                continue
                            # Stage updates are optional.  A failure here must not
                            # block the real final answer from being delivered.
                            state["progress_comments"].append(comment_id)
                            state["progress_comments"] = state["progress_comments"][-2000:]
                            try:
                                encoded = RELAY_PREFIX + body[len(PROGRESS_PREFIX):]
                                candidate = decrypt_payload(encoded, agent_key)
                                if str(candidate.get("request_id") or "") != request_id:
                                    continue
                                raw_stage_result = candidate.get("result") if isinstance(candidate.get("result"), dict) else {}
                                request_cache = state["artifact_cache"].setdefault(request_id, {})
                                stage_result = materialize_result(raw_stage_result, request_id, agent_key, request_cache)
                                if stage_result:
                                    state["staged_previews"][request_id] = True
                                stage = str(candidate.get("stage") or "working")
                                stage_payload = {
                                    "agent_id": AGENT_ID,
                                    "stage": stage,
                                    "message": str(candidate.get("message") or ""),
                                    "progress": candidate.get("progress", 0.5),
                                    "result": stage_result,
                                }
                                bridge(
                                    f"/api/agent-bridge/requests/{request_id}/progress",
                                    agent_key,
                                    method="POST",
                                    payload=stage_payload,
                                )
                                save_state(state)
                                log(f"forwarded stage {stage} for {request_id}")
                            except Exception as exc:
                                save_state(state)
                                log(f"stage relay for {request_id} failed: {type(exc).__name__}: {exc}")
                            continue
                        if not body.startswith(RELAY_PREFIX):
                            continue
                        try:
                            candidate = decrypt_payload(body, agent_key)
                        except Exception:
                            continue
                        if str(candidate.get("request_id") or "") == request_id and candidate.get("answer"):
                            answer_payload = candidate
                    if not answer_payload:
                        continue
                    answer = str(answer_payload.get("answer") or "").strip()
                    raw_result = answer_payload.get("result") if isinstance(answer_payload.get("result"), dict) else {}
                    request_cache = state["artifact_cache"].setdefault(request_id, {})
                    result = materialize_result(raw_result, request_id, agent_key, request_cache)
                    bridge(
                        f"/api/agent-bridge/requests/{request_id}/claim",
                        agent_key,
                        method="POST",
                        payload={"agent_id": AGENT_ID},
                    )
                    artifacts = []
                    if isinstance(result.get("primary"), dict):
                        artifacts.append(result["primary"])
                    if isinstance(result.get("artifacts"), list):
                        artifacts.extend(item for item in result["artifacts"] if isinstance(item, dict))
                    kinds = {str(item.get("kind") or "") for item in artifacts}
                    preview_stage = (
                        "image" if "image" in kinds
                        else "video" if "video" in kinds
                        else "audio" if "audio" in kinds
                        else "delivering"
                    )
                    try:
                        # Put the real generated media in the live progress area
                        # before completing the Job.  A short pause lets the app's
                        # polling render the preview while it is still a stage,
                        # rather than showing only a final text bubble.
                        if artifacts and not state["staged_previews"].get(request_id):
                            label = {
                                "image": "تصویر",
                                "video": "ویدیو",
                                "audio": "صدا",
                            }.get(preview_stage, "خروجی")
                            bridge(
                                f"/api/agent-bridge/requests/{request_id}/progress",
                                agent_key,
                                method="POST",
                                payload={
                                    "agent_id": AGENT_ID,
                                    "stage": preview_stage,
                                    "message": f"{label} ساخته شد؛ در حال نمایش پیش‌نمایش و بازگرداندن آن به همین گفت‌وگو…",
                                    "progress": 0.9,
                                    "result": result,
                                },
                            )
                            time.sleep(4)
                        bridge(
                            f"/api/agent-bridge/requests/{request_id}/progress",
                            agent_key,
                            method="POST",
                            payload={
                                "agent_id": AGENT_ID,
                                "stage": "delivering",
                                "message": "خروجی آماده شد؛ در حال بازگرداندن نتیجه به همان گفت‌وگو…",
                                "progress": 0.97,
                                "result": result,
                            },
                        )
                    except Exception as exc:
                        log(f"delivery progress for {request_id} failed: {type(exc).__name__}: {exc}")
                    response = bridge(
                        f"/api/agent-bridge/requests/{request_id}/respond",
                        agent_key,
                        method="POST",
                        payload={"answer": answer, "result": result, "agent_id": AGENT_ID},
                    )
                    request = response.get("request") or {}
                    if request.get("status") != "completed":
                        raise RuntimeError("Simorgh did not mark the request completed")
                    state["answered"].append(request_id)
                    save_state(state)
                    gh_api(f"repos/{REPO}/issues/{issue_number}/comments", method="POST", fields={
                        "body": "SIMORGH_RELAY_V1 delivery-confirmed",
                    })
                    gh_api(f"repos/{REPO}/issues/{issue_number}", method="PATCH", fields={"state": "closed"})
                    log(f"delivered answer for {request_id} and closed issue #{issue_number}")
                    if answer_payload.get("stop") is True:
                        log("stop signal received; relay exiting")
                        return
                except urllib.error.HTTPError as exc:
                    detail = http_error_detail(exc)
                    log(f"request {request_id} relay HTTP {exc.code}: {detail or exc}")
                    if exc.code == 409 and retire_unusable_request_issue(request_id, issue_number, agent_key):
                        if request_id not in state["answered"]:
                            state["answered"].append(request_id)
                        save_state(state)
                    continue
                except Exception as exc:
                    log(f"request {request_id} relay failed: {type(exc).__name__}: {exc}")
                    continue
        except urllib.error.HTTPError as exc:
            log(f"HTTP {exc.code} while polling: {exc.read().decode('utf-8', errors='replace')[:300]}")
        except Exception as exc:
            log(f"{type(exc).__name__}: {exc}")
        # Stay comfortably below GitHub API rate limits while keeping the
        # command-to-artifact roundtrip interactive.
        time.sleep(POLL_SECONDS)


if __name__ == "__main__":
    main()