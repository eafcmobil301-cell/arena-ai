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
import sys
import urllib.error
import urllib.request
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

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
    files = [upload(base, path, args.request_id, agent_key, args.agent_id) for path in args.artifact]
    result: dict = {}
    if files:
        result = {"primary": files[0], "artifacts": files}
    payload = {
        "agent_id": args.agent_id,
        "stage": args.stage,
        "message": args.message,
        "progress": args.progress,
        "result": result,
    }
    try:
        response = post_json(
            base,
            f"/api/agent-bridge/requests/{args.request_id}/progress",
            payload,
            agent_key,
            args.agent_id,
        )
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")
        raise SystemExit(f"Progress update failed (HTTP {exc.code}): {detail}") from exc
    print(json.dumps({
        "ok": True,
        "request_id": args.request_id,
        "stage": args.stage,
        "progress": response.get("request", {}).get("progress"),
        "preview_files": [{"id": item.get("id"), "url": item.get("url")} for item in files],
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()