#!/usr/bin/env python3
"""Real production E2E for the Simorgh tool-using Agent Bridge.

Registers a user, creates a conversation, sends an actual command with
``route=assistant`` and waits for the connected Agent to build the requested
artifact.  The command is not answered by this script and no result is mocked.
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from real_worker_e2e import BASE, Client  # noqa: E402

MESSAGE = os.environ.get(
    "SIMORGH_TOOL_MESSAGE",
    "ابهت تخت جمشید را با حال‌وهوای آهنگ «من زادگاه کورش» به یک ویدیوی سینمایی کوتاه تبدیل کن و خروجی را همین‌جا بفرست.",
)
EXPECTED_KIND = os.environ.get("SIMORGH_TOOL_KIND", "video")
TARGET_AGENT = os.environ.get("SIMORGH_TOOL_TARGET_AGENT", "").strip()
TIMEOUT = int(os.environ.get("SIMORGH_TOOL_TIMEOUT", "900"))
REQUIRE_MEDIA = os.environ.get("SIMORGH_TOOL_REQUIRE_MEDIA", "0").strip().lower() in {"1", "true", "yes", "on"}
REPORT_PATH = Path("/tmp/simorgh-tool-e2e-report.json")
START_PATH = Path("/tmp/simorgh-tool-e2e-start.json")
DELIVERED_DIR = Path("/tmp/simorgh-delivered")
CHECK_NAME = "simorgh-agent-tool-e2e"
CURRENT_REPORT: dict = {}


def gh_check(payload: dict) -> None:
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    if not repo or not os.environ.get("GH_TOKEN"):
        return
    path = Path("/tmp/simorgh-tool-check.json")
    path.write_text(json.dumps(payload, ensure_ascii=False))
    subprocess.run(
        ["gh", "api", f"repos/{repo}/check-runs", "--input", str(path)],
        capture_output=True,
        text=True,
        check=False,
    )


def check_payload(title: str, summary: dict, conclusion: str | None = None) -> dict:
    output = {"title": title, "summary": "```json\n" + json.dumps(summary, ensure_ascii=False, indent=2)[:60000] + "\n```"}
    payload = {"name": CHECK_NAME, "head_sha": os.environ.get("GITHUB_SHA", ""), "output": output}
    if conclusion is None:
        payload.update({"status": "in_progress"})
    else:
        payload.update({"status": "completed", "conclusion": conclusion})
    return payload


def download(client: Client, path: str) -> tuple[int, bytes, str]:
    if path.startswith("http"):
        url = path
    elif path.startswith("/arta-studio/"):
        url = BASE.removesuffix("/arta-studio") + path
    else:
        url = BASE + (path if path.startswith("/") else "/" + path)
    req = urllib.request.Request(url, headers={"Cache-Control": "no-store"})
    try:
        with client.opener.open(req, timeout=180) as response:
            return response.status, response.read(), str(response.headers.get("Content-Type") or "")
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read(), str(exc.headers.get("Content-Type") or "")


def media_probe(path: Path) -> dict:
    """Return secret-free container metadata for a delivered media file."""
    executable = shutil.which("ffprobe")
    if not executable:
        return {"available": False}
    completed = subprocess.run(
        [
            executable, "-v", "error", "-show_streams", "-show_format",
            "-of", "json", str(path),
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    if completed.returncode != 0:
        return {"available": True, "ok": False, "error": completed.stderr.strip()[:500]}
    try:
        payload = json.loads(completed.stdout or "{}")
    except json.JSONDecodeError:
        return {"available": True, "ok": False, "error": "invalid ffprobe JSON"}
    streams = []
    for stream in payload.get("streams") if isinstance(payload.get("streams"), list) else []:
        if not isinstance(stream, dict):
            continue
        streams.append({
            "index": stream.get("index"),
            "codec_type": stream.get("codec_type"),
            "codec_name": stream.get("codec_name"),
            "width": stream.get("width"),
            "height": stream.get("height"),
            "avg_frame_rate": stream.get("avg_frame_rate"),
            "sample_rate": stream.get("sample_rate"),
            "channels": stream.get("channels"),
            "language": (stream.get("tags") or {}).get("language") if isinstance(stream.get("tags"), dict) else None,
        })
    fmt = payload.get("format") if isinstance(payload.get("format"), dict) else {}
    return {
        "available": True,
        "ok": True,
        "duration_seconds": float(fmt.get("duration") or 0),
        "streams": streams,
        "has_video": any(item.get("codec_type") == "video" for item in streams),
        "has_audio": any(item.get("codec_type") == "audio" for item in streams),
        "has_subtitle": any(item.get("codec_type") == "subtitle" for item in streams),
    }


def validate_media_requirements(kind: str, path: Path, probe: dict, record: dict) -> None:
    if not REQUIRE_MEDIA or kind != "video":
        return
    if not probe.get("available") or not probe.get("ok"):
        raise RuntimeError(f"Cannot verify delivered video streams: {probe}")
    video_streams = [item for item in probe.get("streams", []) if item.get("codec_type") == "video"]
    primary = video_streams[0] if video_streams else {}
    width = int(primary.get("width") or 0)
    height = int(primary.get("height") or 0)
    if width < 1280 or height < 720:
        raise RuntimeError(f"Delivered video was downscaled below 1280x720: {record}")
    if not probe.get("has_audio"):
        raise RuntimeError(f"Delivered video has no audio stream for the authorized song: {record}")
    if not probe.get("has_subtitle"):
        raise RuntimeError(f"Delivered video has no subtitle stream: {record}")


def valid_magic(kind: str, data: bytes) -> bool:
    if kind == "video":
        return len(data) > 1000 and (b"ftyp" in data[:64] or data[:4] == b"\x1aE\xdf\xa3" or data[:4] == b"RIFF")
    if kind == "image":
        return data.startswith(b"\x89PNG\r\n\x1a\n") or data.startswith(b"\xff\xd8\xff") or data.startswith(b"RIFF")
    if kind == "audio":
        return data.startswith(b"RIFF") or data.startswith(b"ID3") or data.startswith(b"OggS")
    return len(data) > 0


def main() -> None:
    report = {
        "message": MESSAGE,
        "expected_kind": EXPECTED_KIND,
        "transport": "Simorgh conversation → Agent Bridge → tool execution → private Simorgh artifacts",
        "checks": {},
    }
    global CURRENT_REPORT
    CURRENT_REPORT = report
    client = Client()
    user = client.register("tool-agent")
    if TARGET_AGENT:
        _, sent, _ = client.call(
            "/api/meetings",
            method="POST",
            expected=201,
            body={"type": "agent", "agent_id": TARGET_AGENT, "message": MESSAGE},
        )
        meeting = sent.get("meeting") if isinstance(sent.get("meeting"), dict) else {}
        message = sent.get("message") if isinstance(sent.get("message"), dict) else {}
        request_id = str(message.get("request_id") or "")
        conversation_id = str(meeting.get("agent_conversation_id") or "")
        _, detail, _ = client.call(f"/api/conversations/{conversation_id}")
        messages = detail.get("messages") if isinstance(detail.get("messages"), list) else []
        user_message = next(
            (item for item in messages if str(item.get("request_id") or "") == request_id),
            {},
        )
        job_id = str(user_message.get("job_id") or "")
        route = "assistant"
        conversation = {"id": conversation_id}
    else:
        _, created, _ = client.call(
            "/api/conversations",
            method="POST",
            expected=201,
            body={"model": "simorgh-1", "title": "آزمون ابزار Agent Bridge"},
        )
        conversation = created["conversation"]
        _, sent, _ = client.call(
            f"/api/conversations/{conversation['id']}/messages",
            method="POST",
            expected=201,
            body={"content": MESSAGE, "file_ids": [], "route": "assistant"},
        )
        request_id = str(sent.get("request_id") or "")
        job_id = str((sent.get("job") or {}).get("id") or "")
        route = str(sent.get("route") or "")
    if not request_id or not job_id or route != "assistant":
        raise RuntimeError("Command was not routed to the tool-using Agent Bridge: " + json.dumps(sent, ensure_ascii=False)[:2000])
    start = {
        "conversation_id": conversation["id"],
        "request_id": request_id,
        "job_id": job_id,
        "route": route,
        "target_agent_id": TARGET_AGENT,
        "message": MESSAGE,
        "test_account_email": user["email"],
        "test_account_user_id": (user.get("user") or {}).get("id"),
    }
    START_PATH.write_text(json.dumps(start, ensure_ascii=False, indent=2))
    report["start"] = start
    REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2))
    gh_check(check_payload("Tool-using Agent command in progress", {"stage": "waiting_for_tool_agent", **start}))
    print("SIMORGH_TOOL_E2E_STARTED " + json.dumps(start, ensure_ascii=False), flush=True)

    deadline = time.time() + TIMEOUT
    job = {}
    while time.time() < deadline:
        _, payload, _ = client.call(f"/api/jobs/{job_id}")
        job = payload.get("job") or {}
        status = str(job.get("status") or "")
        print(f"poll job={job_id} status={status} progress={job.get('progress')}", flush=True)
        if status in {"completed", "failed"}:
            break
        time.sleep(5)
    report["job"] = {
        "id": job_id,
        "status": job.get("status"),
        "error": job.get("error"),
        "result": job.get("result"),
    }
    if job.get("status") != "completed":
        raise RuntimeError("Tool-using Agent did not complete the Job: " + json.dumps(job, ensure_ascii=False)[:3000])

    result = job.get("result") or {}
    answer = str(result.get("answer") or "")
    bridge = result.get("bridge") or {}
    if not answer.strip() or bridge.get("status") != "answered" or bridge.get("route") != "assistant":
        raise RuntimeError("Job lacks a real Agent Bridge completion: " + json.dumps(result, ensure_ascii=False)[:3000])

    _, detail, _ = client.call(f"/api/conversations/{conversation['id']}")
    messages = detail.get("messages") or []
    users = [m for m in messages if m.get("role") == "user" and m.get("request_id") == request_id]
    assistants = [m for m in messages if m.get("role") == "assistant" and m.get("request_id") == request_id]
    if len(users) != 1 or len(assistants) != 1 or assistants[0].get("content") != answer:
        raise RuntimeError("Answer is not exactly once in the originating conversation")

    artifacts = []
    if isinstance(result.get("primary"), dict):
        artifacts.append(result["primary"])
    if isinstance(result.get("artifacts"), list):
        artifacts.extend(item for item in result["artifacts"] if isinstance(item, dict))
    unique = []
    seen = set()
    for item in artifacts:
        key = str(item.get("id") or item.get("url") or "")
        if key and key not in seen:
            seen.add(key)
            unique.append(item)
    if not unique:
        raise RuntimeError("The Agent completed with text only; no artifact was delivered")
    downloads = []
    matching_kind = 0
    DELIVERED_DIR.mkdir(parents=True, exist_ok=True)
    for index, artifact in enumerate(unique, 1):
        url = str(artifact.get("url") or "")
        kind = str(artifact.get("kind") or "")
        if not url:
            continue
        status, data, content_type = download(client, url)
        valid = status == 200 and valid_magic(kind, data)
        suffix = Path(str(artifact.get("name") or "artifact.bin")).suffix
        if not suffix or len(suffix) > 12:
            suffix = ".bin"
        saved_path = DELIVERED_DIR / f"{index:02d}-{artifact.get('id') or 'artifact'}{suffix}"
        saved_path.write_bytes(data)
        digest = hashlib.sha256(data).hexdigest() if data else ""
        expected_sha = str(artifact.get("sha256") or "").strip().lower()
        expected_bytes = int(artifact.get("size_bytes") or 0)
        source_hash_matches = not expected_sha or digest == expected_sha
        source_size_matches = not expected_bytes or len(data) == expected_bytes
        probe = media_probe(saved_path) if kind in {"video", "audio"} else {"available": False}
        record = {
            "id": artifact.get("id"),
            "name": artifact.get("name"),
            "kind": kind,
            "url": url,
            "http": status,
            "content_type": content_type,
            "bytes": len(data),
            "sha256": digest,
            "reported_sha256": expected_sha,
            "reported_bytes": expected_bytes,
            "source_sha256_matches": source_hash_matches,
            "source_size_matches": source_size_matches,
            "media": probe,
            "valid_magic": valid,
            "downloaded_evidence": str(saved_path),
        }
        downloads.append(record)
        if not valid or not source_hash_matches or not source_size_matches:
            raise RuntimeError(f"Artifact download/validation failed: {record}")
        validate_media_requirements(kind, saved_path, probe, record)
        if kind == EXPECTED_KIND:
            matching_kind += 1
    if matching_kind < 1:
        raise RuntimeError(f"No delivered artifact has expected kind {EXPECTED_KIND}: " + json.dumps(downloads, ensure_ascii=False))

    report["checks"] = {
        "route_assistant": True,
        "same_conversation": True,
        "exactly_once": True,
        "answer_characters": len(answer),
        "artifacts_delivered": len(downloads),
        "expected_kind_count": matching_kind,
        "original_source_bytes_verified": True,
        "media_requirements_verified": REQUIRE_MEDIA,
    }
    report["downloads"] = downloads
    report["ok"] = True
    REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    error = ""
    try:
        main()
    except Exception as exc:
        error = f"{type(exc).__name__}: {exc}"
        print("SIMORGH_TOOL_E2E_FAILED " + error, file=sys.stderr, flush=True)
    report = {}
    if REPORT_PATH.exists():
        try:
            report = json.loads(REPORT_PATH.read_text())
        except Exception:
            report = {}
    if not report:
        report = {"message": MESSAGE, "expected_kind": EXPECTED_KIND, "ok": False, "error": error}
    report["ok"] = bool(report.get("ok")) and not error
    if error:
        report["error"] = error
    REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2))
    gh_check(check_payload("Simorgh tool-using Agent artifact delivery", report, "success" if report["ok"] else "failure"))
    print(json.dumps(report, ensure_ascii=False, indent=2))
    raise SystemExit(0 if report["ok"] else 1)