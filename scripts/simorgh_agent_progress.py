#!/usr/bin/env python3
"""Report truthful Agent work stages (and optional preview artifacts) to Simorgh.

Use this while executing a command so the user sees the current stage instead
of a perpetual "thinking" indicator.  With ``--artifact`` the generated image,
video or audio is uploaded immediately and shown in the progress area before
the final answer is delivered.
"""
from __future__ import annotations

import argparse
import json
import mimetypes
import os
import subprocess
import sys
import urllib.error
import urllib.request
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from agent_relay_crypto import encrypt_payload  # noqa: E402

PROGRESS_PREFIX = "SIMORGH_PROGRESS_V1 "
RELAY_PREFIX = "SIMORGH_RELAY_V1 "

KIND_BY_SUFFIX = {
    ".mp4": "video", ".mov": "video", ".mkv": "video", ".webm": "video", ".m4v": "video",
    ".mp3": "audio", ".wav": "audio", ".m4a": "audio", ".aac": "audio", ".ogg": "audio",
    ".jpg": "image", ".jpeg": "image", ".png": "image", ".webp": "image", ".gif": "image", ".svg": "image",
    ".srt": "subtitle", ".zip": "archive", ".pdf": "document", ".json": "document",
    ".txt": "document", ".md": "document",
}


def headers(agent_key: str, agent_id: str) -> dict[str, str]:
    return {
        "X-Simorgh-Agent-Key": agent_key,
        "X-ARTA-Agent-Key": agent_key,
        "X-Simorgh-Agent-Id": agent_id,
        "Cache-Control": "no-store",
    }


def post_json(base: str, path: str, payload: dict, agent_key: str, agent_id: str) -> dict:
    request = urllib.request.Request(
        base + path,
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        method="POST",
        headers={**headers(agent_key, agent_id), "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=90) as response:
        return json.loads(response.read().decode("utf-8"))


def upload(base: str, path: Path, request_id: str, agent_key: str, agent_id: str) -> dict:
    path = path.resolve()
    if not path.is_file() or path.stat().st_size <= 0:
        raise RuntimeError(f"Preview artifact is missing or empty: {path}")
    boundary = "----SimorghProgress" + uuid.uuid4().hex
    kind = KIND_BY_SUFFIX.get(path.suffix.lower(), "other")
    fields = {
        "request_id": request_id,
        "name": path.name,
        "kind": kind,
        "media": "{}",
    }
    chunks: list[bytes] = []
    for name, value in fields.items():
        chunks.append(
            (
                f"--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n"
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
        base + "/api/agent-bridge/artifacts",
        data=body,
        method="POST",
        headers={
            **headers(agent_key, agent_id),
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            "Content-Length": str(len(body)),
        },
    )
    with urllib.request.urlopen(request, timeout=300) as response:
        payload = json.loads(response.read().decode("utf-8"))
    record = payload.get("file") if isinstance(payload, dict) else None
    if not isinstance(record, dict) or not record.get("url"):
        raise RuntimeError("Simorgh did not return an uploaded artifact URL")
    return record


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--request-id", required=True)
    parser.add_argument("--issue", type=int, default=int(os.environ.get("SIMORGH_ISSUE_NUMBER", "0") or "0"),
                        help="GitHub Relay issue; enables progress when direct host access is unavailable")
    parser.add_argument("--repo", default=os.environ.get("GITHUB_REPOSITORY", "eafcmobil301-cell/arena-ai"))
    parser.add_argument("--transport", choices=("auto", "direct", "github"), default=os.environ.get("SIMORGH_PROGRESS_TRANSPORT", "auto"))
    parser.add_argument("--release-tag", default="simorgh-agent-artifacts")
    parser.add_argument("--stage", required=True, help="reading, searching, planning, image, video, coding, writing, finalizing, …")
    parser.add_argument("--message", default="", help="Persian user-facing description of the actual current work")
    parser.add_argument("--progress", type=float, default=0.5)
    parser.add_argument("--agent-id", default=os.environ.get("SIMORGH_AGENT_ID", "simorgh-tool-agent"))
    parser.add_argument(
        "--base-url",
        default=os.environ.get("SIMORGH_PUBLIC_BASE", "https://unlimited313.site/arta-studio"),
    )
    parser.add_argument(
        "--agent-key-file",
        type=Path,
        default=ROOT / "arta_studio/data/public-bridge/agent-key",
    )
    parser.add_argument("--artifact", type=Path, action="append", default=[])
    args = parser.parse_args()

    agent_key = args.agent_key_file.read_text(encoding="utf-8").strip()
    if len(agent_key) < 32:
        raise SystemExit("Simorgh Agent key is missing or invalid")
    base = args.base_url.rstrip("/")

    def deliver_direct() -> dict:
        files = [upload(base, path, args.request_id, agent_key, args.agent_id) for path in args.artifact]
        result: dict = {}
        if files:
            result = {"primary": files[0], "artifacts": files}
        response = post_json(
            base,
            f"/api/agent-bridge/requests/{args.request_id}/progress",
            {
                "agent_id": args.agent_id,
                "stage": args.stage,
                "message": args.message,
                "progress": args.progress,
                "result": result,
            },
            agent_key,
            args.agent_id,
        )
        return {
            "transport": "direct",
            "progress": response.get("request", {}).get("progress"),
            "preview_files": [{"id": item.get("id"), "url": item.get("url")} for item in files],
        }

    def deliver_github() -> dict:
        if args.issue <= 0:
            raise RuntimeError("GitHub progress transport requires --issue")
        # Reuse the exact artifact publisher used by the final reply.  The
        # relay will import these private-to-the-user files into Simorgh and
        # forward the stage to the same Job/Conversation.
        from simorgh_agent_reply import publish_artifact

        files = [
            publish_artifact(
                path,
                args.request_id,
                args.repo,
                args.release_tag,
                agent_key=agent_key,
            )
            for path in args.artifact
        ]
        result = {"primary": files[0], "artifacts": files} if files else {}
        packet = encrypt_payload({
            "kind": "progress",
            "request_id": args.request_id,
            "agent_id": args.agent_id,
            "stage": args.stage,
            "message": args.message,
            "progress": args.progress,
            "result": result,
        }, agent_key)
        if not packet.startswith(RELAY_PREFIX):
            raise RuntimeError("Unexpected relay encryption envelope")
        body = PROGRESS_PREFIX + packet[len(RELAY_PREFIX):]
        completed = subprocess.run(
            ["gh", "issue", "comment", str(args.issue), "--repo", args.repo, "--body", body],
            capture_output=True,
            text=True,
            check=False,
        )
        if completed.returncode != 0:
            raise RuntimeError(completed.stderr.strip() or "Could not post GitHub progress")
        return {
            "transport": "github",
            "progress": args.progress,
            "preview_files": [{
                "id": item.get("id"),
                "transport": item.get("transport", "github-release"),
                "source_url": (
                    ""
                    if str(item.get("source_url", "")).startswith(("data:", "github-blob://"))
                    else item.get("source_url")
                ),
            } for item in files],
        }

    errors: list[str] = []
    outcome = None
    if args.transport in {"auto", "direct"}:
        try:
            outcome = deliver_direct()
        except Exception as exc:
            errors.append(f"direct: {type(exc).__name__}: {exc}")
            if args.transport == "direct":
                raise SystemExit("Progress update failed: " + errors[-1]) from exc
    if outcome is None:
        try:
            outcome = deliver_github()
        except Exception as exc:
            errors.append(f"github: {type(exc).__name__}: {exc}")
            raise SystemExit("Progress update failed: " + " | ".join(errors)) from exc
    print(json.dumps({
        "ok": True,
        "request_id": args.request_id,
        "stage": args.stage,
        "transport": outcome["transport"],
        "progress": outcome["progress"],
        "preview_files": outcome["preview_files"],
        "fallback_reason": errors[0] if errors else "",
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()