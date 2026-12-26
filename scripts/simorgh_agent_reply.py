#!/usr/bin/env python3
"""Send a real tool-using Agent answer back to its Simorgh conversation.

Artifacts are first attached to a GitHub release (no generated binaries are
committed to Git).  The encrypted response carries their source URLs; the
Simorgh relay imports them into the user's private file store before completing
the Job, so the final conversation uses normal authenticated Simorgh URLs.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import json
import mimetypes
import shutil
import subprocess
import sys
import tempfile
import urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from agent_relay_crypto import encrypt_bytes, encrypt_payload  # noqa: E402

# GitHub's release upload endpoint is a separate host from the API.  Some
# connected-Agent sandboxes can use the API but not uploads.github.com.  Small
# real artifacts can still cross the encrypted Relay as a data URL; the Relay
# immediately imports them into Simorgh's private file store.  Larger files
# use an authenticated encrypted Git Blob through the GitHub API, preserving
# every original byte even when the Release upload host is unreachable.
DATA_URL_FALLBACK_MAX_BYTES = 28000
# When uploads.github.com is unreachable, full-quality media can still cross
# the GitHub API as an encrypted, unreferenced Git blob.  Simorgh's Relay
# imports it into the private file store before completing the Job.
ENCRYPTED_BLOB_MAX_BYTES = 48 * 1024 * 1024
GITHUB_BLOB_SCHEME = "github-blob://"

KINDS = {
    ".mp4": "video", ".mov": "video", ".mkv": "video", ".webm": "video", ".avi": "video", ".m4v": "video",
    ".mp3": "audio", ".wav": "audio", ".m4a": "audio", ".aac": "audio", ".ogg": "audio",
    ".jpg": "image", ".jpeg": "image", ".png": "image", ".webp": "image", ".gif": "image", ".svg": "image",
    ".srt": "subtitle", ".zip": "archive", ".pdf": "document", ".json": "document",
    ".txt": "document", ".md": "document",
}


def run(command: list[str]) -> str:
    result = subprocess.run(command, capture_output=True, text=True, check=False)
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or "command failed: " + " ".join(command))
    return result.stdout


def ensure_release(repo: str, tag: str) -> None:
    check = subprocess.run(
        ["gh", "release", "view", tag, "--repo", repo],
        capture_output=True,
        text=True,
        check=False,
    )
    if check.returncode != 0:
        run([
            "gh", "release", "create", tag, "--repo", repo,
            "--title", "Simorgh Agent artifacts",
            "--notes", "Temporary artifacts produced by the connected Simorgh tool-using Agent.",
        ])


def create_encrypted_github_blob(path: Path, repo: str, agent_key: str) -> str:
    """Store encrypted original bytes in an unreferenced GitHub Git blob.

    The blob SHA is returned only inside the encrypted Relay response.  The
    public repository never receives plaintext media or an uploaded file name.
    """
    size = path.stat().st_size
    if size > ENCRYPTED_BLOB_MAX_BYTES:
        raise RuntimeError(
            f"Artifact is {size} bytes; the full-quality encrypted Blob limit is "
            f"{ENCRYPTED_BLOB_MAX_BYTES} bytes"
        )
    packet = encrypt_bytes(path.read_bytes(), agent_key)
    body = json.dumps({
        "content": base64.b64encode(packet).decode("ascii"),
        "encoding": "base64",
    })
    result = subprocess.run(
        ["gh", "api", f"repos/{repo}/git/blobs", "--input", "-"],
        input=body,
        capture_output=True,
        text=True,
        check=False,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or "GitHub encrypted Blob upload failed")
    payload = json.loads(result.stdout or "{}")
    sha = str(payload.get("sha") or "")
    if len(sha) != 40 or any(char not in "0123456789abcdef" for char in sha.lower()):
        raise RuntimeError("GitHub did not return a valid Blob SHA")
    return GITHUB_BLOB_SCHEME + sha


def publish_artifact(
    path: Path,
    request_id: str,
    repo: str,
    tag: str,
    agent_key: str = "",
) -> dict:
    path = path.resolve()
    if not path.is_file() or path.stat().st_size <= 0:
        raise RuntimeError(f"Artifact is missing or empty: {path}")
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    suffix = path.suffix.lower()
    kind = KINDS.get(suffix, "other")
    remote_name = f"{request_id}-{digest[:10]}{suffix or '.bin'}"
    source_url = f"https://github.com/{repo}/releases/download/{urllib.parse.quote(tag)}/{urllib.parse.quote(remote_name)}"
    mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    transport = "github-release"
    try:
        ensure_release(repo, tag)
        with tempfile.TemporaryDirectory(prefix="simorgh-release-") as temp_dir:
            upload_path = Path(temp_dir) / remote_name
            shutil.copy2(path, upload_path)
            run(["gh", "release", "upload", tag, str(upload_path), "--repo", repo, "--clobber"])
    except RuntimeError as exc:
        size = path.stat().st_size
        if size <= DATA_URL_FALLBACK_MAX_BYTES:
            encoded = base64.b64encode(path.read_bytes()).decode("ascii")
            source_url = f"data:{mime};base64,{encoded}"
            transport = "encrypted-data-url"
        elif agent_key:
            source_url = create_encrypted_github_blob(path, repo, agent_key)
            transport = "encrypted-github-blob"
        else:
            raise RuntimeError(
                "GitHub Release upload failed and the artifact is too large "
                "for the legacy fallback; no full-quality encrypted Blob "
                "credential is available: " + str(exc)
            ) from exc
    return {
        "id": f"agent-{digest[:16]}",
        "name": path.name,
        "kind": kind,
        "size_bytes": path.stat().st_size,
        "source_url": source_url,
        "sha256": digest,
        "mime": mime,
        "remote_name": remote_name,
        "transport": transport,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--issue", type=int, required=True)
    parser.add_argument("--request-id", required=True)
    parser.add_argument("--answer", default="")
    parser.add_argument("--answer-file", type=Path)
    parser.add_argument("--result-json", default="")
    parser.add_argument("--artifact", type=Path, action="append", default=[])
    parser.add_argument("--release-tag", default="simorgh-agent-artifacts")
    parser.add_argument("--stop", action="store_true")
    parser.add_argument("--repo", default="eafcmobil301-cell/arena-ai")
    parser.add_argument(
        "--agent-key-file",
        type=Path,
        default=ROOT / "arta_studio/data/public-bridge/agent-key",
    )
    args = parser.parse_args()
    answer = args.answer_file.read_text(encoding="utf-8") if args.answer_file else args.answer
    if not answer.strip():
        raise SystemExit("Answer is empty")
    result = json.loads(args.result_json) if args.result_json else {}
    if not isinstance(result, dict):
        raise SystemExit("Result JSON must be an object")

    agent_key = args.agent_key_file.read_text(encoding="utf-8").strip()
    published = [
        publish_artifact(path, args.request_id, args.repo, args.release_tag, agent_key=agent_key)
        for path in args.artifact
    ]
    if published:
        artifacts = result.get("artifacts") if isinstance(result.get("artifacts"), list) else []
        artifacts.extend(published)
        result["artifacts"] = artifacts
        if not isinstance(result.get("primary"), dict):
            result["primary"] = published[0]
        result.setdefault("summary", answer.strip())
        result.setdefault("source", "simorgh-tool-agent")

    body = encrypt_payload({
        "request_id": args.request_id,
        "answer": answer,
        "result": result,
        "stop": bool(args.stop),
    }, agent_key)
    subprocess.run(
        ["gh", "issue", "comment", str(args.issue), "--repo", args.repo, "--body", body],
        check=True,
    )
    print(json.dumps({
        "encrypted_answer_sent": True,
        "issue": args.issue,
        "request_id": args.request_id,
        "artifacts": [{
            "name": item["name"],
            "transport": item.get("transport", "github-release"),
            "source_url": (
                ""
                if str(item.get("source_url", "")).startswith(("data:", GITHUB_BLOB_SCHEME))
                else item["source_url"]
            ),
        } for item in published],
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()