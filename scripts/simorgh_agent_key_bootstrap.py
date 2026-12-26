#!/usr/bin/env python3
"""Deliver the shared Bridge key encrypted to one Agent's ephemeral key.

This runs only in GitHub Actions.  The Agent generates an RSA key pair and
sends only its public key.  The workflow reads the protected host key, encrypts
it with RSA-OAEP-SHA256, and leaves the ciphertext in a short-lived GitHub
issue.  The private key never leaves the Agent sandbox.

No plaintext Agent key is printed, written to the repository, or included in
the issue.  The issue is closed immediately and is used only as a transport
for the authenticated ciphertext.
"""
from __future__ import annotations

import base64
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from simorgh_agent_relay import cpanel_agent_key  # noqa: E402

REPOSITORY = os.environ.get("GITHUB_REPOSITORY", "eafcmobil301-cell/arena-ai")
REQUEST_ID = os.environ.get("SIMORGH_AGENT_KEY_REQUEST_ID", "").strip()
SLOT = os.environ.get("SIMORGH_AGENT_KEY_SLOT", "").strip()
PUBLIC_KEY = os.environ.get("SIMORGH_AGENT_KEY_PUBLIC_KEY", "").strip()


def gh_api(path: str, *, method: str = "GET", fields: dict | None = None) -> dict:
    command = ["gh", "api", path]
    if method != "GET":
        command += ["-X", method]
    for key, value in (fields or {}).items():
        command += ["-f", f"{key}={value}"]
    result = subprocess.run(command, capture_output=True, text=True, check=False)
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or "GitHub API request failed")
    return json.loads(result.stdout or "{}")


def encrypt_for_agent(agent_key: str, public_key: str) -> str:
    if shutil_which("openssl") is None:
        raise RuntimeError("openssl is required for encrypted key delivery")
    with tempfile.TemporaryDirectory(prefix="simorgh-key-encrypt-") as temp_dir:
        public_path = Path(temp_dir) / "agent-public.pem"
        public_path.write_text(public_key + "\n", encoding="utf-8")
        validated = subprocess.run(
            ["openssl", "rsa", "-pubin", "-in", str(public_path), "-noout"],
            capture_output=True,
            check=False,
            timeout=30,
        )
        if validated.returncode != 0:
            raise RuntimeError("Agent public key is invalid")
        encrypted = subprocess.run(
            [
                "openssl", "pkeyutl", "-encrypt", "-pubin",
                "-inkey", str(public_path),
                "-pkeyopt", "rsa_padding_mode:oaep",
                "-pkeyopt", "rsa_oaep_md:sha256",
            ],
            input=agent_key.encode("utf-8"),
            capture_output=True,
            check=False,
            timeout=30,
        )
        if encrypted.returncode != 0:
            raise RuntimeError("Could not encrypt the Agent key for this Agent")
        return base64.b64encode(encrypted.stdout).decode("ascii")


def shutil_which(name: str) -> str | None:
    for directory in os.environ.get("PATH", "").split(os.pathsep):
        candidate = Path(directory) / name
        if candidate.is_file() and os.access(candidate, os.X_OK):
            return str(candidate)
    return None


def main() -> None:
    if not re.fullmatch(r"[a-f0-9]{16,32}", REQUEST_ID):
        raise SystemExit("invalid key request id")
    if not re.fullmatch(r"(0[2-9]|[12][0-9]|3[01])", SLOT):
        raise SystemExit("invalid Agent slot")
    if "BEGIN PUBLIC KEY" not in PUBLIC_KEY or len(PUBLIC_KEY) > 20000:
        raise SystemExit("invalid Agent public key")

    agent_key = cpanel_agent_key()
    if len(agent_key.strip()) < 32:
        raise SystemExit("protected Agent key is unavailable")
    ciphertext = encrypt_for_agent(agent_key.strip(), PUBLIC_KEY)
    payload = {
        "request_id": REQUEST_ID,
        "slot": SLOT,
        "algorithm": "RSA-OAEP-SHA256",
        "ciphertext": ciphertext,
        "key_exposed": False,
    }
    issue = gh_api(
        f"repos/{REPOSITORY}/issues",
        method="POST",
        fields={
            "title": f"SIMORGH-KEY-{REQUEST_ID}",
            "body": json.dumps(payload, separators=(",", ":")),
        },
    )
    number = int(issue.get("number") or 0)
    if number <= 0:
        raise SystemExit("could not create encrypted key transport issue")
    gh_api(
        f"repos/{REPOSITORY}/issues/{number}",
        method="PATCH",
        fields={"state": "closed"},
    )
    print(json.dumps({
        "key_request_id": REQUEST_ID,
        "slot": SLOT,
        "issue": number,
        "encrypted": True,
        "key_exposed": False,
    }))


if __name__ == "__main__":
    main()