#!/usr/bin/env python3
"""Build encrypted GET URLs for ARTA's public Agent bridge.

The public bridge is reachable from the web tool even when this sandbox cannot
open direct sockets to the hosting domain.  Requests are hybrid-encrypted with
the server's public key, so the URL contains ciphertext rather than the Agent
key or the answer text.  Each payload carries a timestamp and one-time nonce.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import hmac
import json
import secrets
import subprocess
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_KEY_DIR = ROOT / "arta_studio" / "data" / "public-bridge"
DEFAULT_BASE = "https://unlimited313.site/arta-studio"


def b64(value: bytes) -> str:
    return base64.b64encode(value).decode("ascii")


def b64url(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).decode("ascii").rstrip("=")


def openssl(args: list[str], data: bytes) -> bytes:
    result = subprocess.run(
        ["openssl", *args],
        input=data,
        capture_output=True,
        check=False,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.decode("utf-8", errors="replace") or "openssl failed")
    return result.stdout


def build_url(
    *,
    action: str,
    agent_key: str,
    public_key: Path,
    base: str,
    request_id: str = "",
    job_id: str = "",
    answer: str = "",
    message: str = "",
    result: dict | None = None,
) -> str:
    payload = {
        "action": action,
        "key": agent_key,
        "ts": int(time.time()),
        "nonce": secrets.token_hex(16),
        "request_id": request_id,
        "job_id": job_id,
        "answer": answer,
        "message": message,
        "result": result or {},
    }
    plaintext = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    aes_key = secrets.token_bytes(32)
    iv = secrets.token_bytes(16)
    ciphertext = openssl(
        ["enc", "-aes-256-cbc", "-K", aes_key.hex(), "-iv", iv.hex()],
        plaintext,
    )
    encrypted_key = openssl(
        [
            "pkeyutl", "-encrypt", "-pubin", "-inkey", str(public_key),
            "-pkeyopt", "rsa_padding_mode:oaep",
        ],
        aes_key,
    )
    mac = hmac.new(aes_key, iv + ciphertext, hashlib.sha256).digest()
    packet = {
        "key": b64(encrypted_key),
        "iv": b64(iv),
        "data": b64(ciphertext),
        "mac": b64(mac),
    }
    encoded = b64url(json.dumps(packet, separators=(",", ":")).encode("utf-8"))
    return base.rstrip("/") + "/api/agent-bridge/web?payload=" + encoded


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--action", required=True,
                        choices=["heartbeat", "status", "inbox", "claim", "respond", "request", "job", "command"])
    parser.add_argument("--request-id", default="")
    parser.add_argument("--job-id", default="")
    parser.add_argument("--answer", default="")
    parser.add_argument("--message", default="")
    parser.add_argument("--answer-file", type=Path)
    parser.add_argument("--result-json", default="")
    parser.add_argument("--base", default=DEFAULT_BASE)
    parser.add_argument("--public-key", type=Path, default=DEFAULT_KEY_DIR / "web-public.pem")
    parser.add_argument("--agent-key-file", type=Path, default=DEFAULT_KEY_DIR / "agent-key")
    args = parser.parse_args()

    answer = args.answer_file.read_text(encoding="utf-8") if args.answer_file else args.answer
    result = json.loads(args.result_json) if args.result_json else {}
    url = build_url(
        action=args.action,
        agent_key=args.agent_key_file.read_text(encoding="utf-8").strip(),
        public_key=args.public_key,
        base=args.base,
        request_id=args.request_id,
        job_id=args.job_id,
        answer=answer,
        message=args.message,
        result=result,
    )
    print(url)


if __name__ == "__main__":
    main()
