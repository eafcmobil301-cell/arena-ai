#!/usr/bin/env python3
"""Authenticated encryption for Simorgh's public GitHub issue relay.

Only the request/response ciphertext is written to GitHub.  The shared key is
derived from the ARTA Agent key, which stays in the hosting data directory and
in the ignored local runtime directory.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import subprocess

VERSION = "SIMORGH_RELAY_V1"


def b64url(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).decode("ascii").rstrip("=")


def from_b64url(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def relay_key(agent_key: str) -> bytes:
    return hashlib.sha256(b"Simorgh GitHub issue relay v1\0" + agent_key.encode("utf-8")).digest()


def encrypt_payload(payload: dict, agent_key: str) -> str:
    key = relay_key(agent_key)
    iv = secrets.token_bytes(16)
    plaintext = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    result = subprocess.run(
        ["openssl", "enc", "-aes-256-cbc", "-K", key.hex(), "-iv", iv.hex()],
        input=plaintext, capture_output=True, check=False,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.decode("utf-8", errors="replace") or "relay encryption failed")
    ciphertext = result.stdout
    mac = hmac.new(key, iv + ciphertext, hashlib.sha256).digest()
    packet = {
        "iv": base64.b64encode(iv).decode("ascii"),
        "data": base64.b64encode(ciphertext).decode("ascii"),
        "mac": base64.b64encode(mac).decode("ascii"),
    }
    return VERSION + " " + b64url(json.dumps(packet, separators=(",", ":")).encode("utf-8"))


def decrypt_payload(encoded: str, agent_key: str) -> dict:
    text = encoded.strip()
    prefix = VERSION + " "
    if not text.startswith(prefix):
        raise ValueError("unsupported relay payload")
    packet = json.loads(from_b64url(text[len(prefix):]))
    key = relay_key(agent_key)
    iv = base64.b64decode(str(packet["iv"]), validate=True)
    ciphertext = base64.b64decode(str(packet["data"]), validate=True)
    mac = base64.b64decode(str(packet["mac"]), validate=True)
    expected = hmac.new(key, iv + ciphertext, hashlib.sha256).digest()
    if not hmac.compare_digest(expected, mac):
        raise ValueError("relay payload authentication failed")
    result = subprocess.run(
        ["openssl", "enc", "-d", "-aes-256-cbc", "-K", key.hex(), "-iv", iv.hex()],
        input=ciphertext, capture_output=True, check=False,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.decode("utf-8", errors="replace") or "relay decryption failed")
    payload = json.loads(result.stdout.decode("utf-8"))
    if not isinstance(payload, dict):
        raise ValueError("relay payload is not an object")
    return payload


BLOB_MAGIC = b"SIMORGH_BLOB_V1\x00"


def encrypt_bytes(data: bytes, agent_key: str) -> bytes:
    """Encrypt a binary artifact for the GitHub Blob transport.

    The packet is authenticated with the same derived Relay key used for
    Issue messages.  Callers may base64-encode the returned bytes for the
    Git blob API; the media bytes themselves are never exposed in plaintext.
    """
    if not isinstance(data, bytes) or not data:
        raise ValueError("artifact bytes must be non-empty")
    key = relay_key(agent_key)
    iv = secrets.token_bytes(16)
    result = subprocess.run(
        ["openssl", "enc", "-aes-256-cbc", "-K", key.hex(), "-iv", iv.hex()],
        input=data,
        capture_output=True,
        check=False,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.decode("utf-8", errors="replace") or "artifact encryption failed")
    ciphertext = result.stdout
    mac = hmac.new(key, BLOB_MAGIC + iv + ciphertext, hashlib.sha256).digest()
    return BLOB_MAGIC + iv + mac + ciphertext


def decrypt_bytes(packet: bytes, agent_key: str) -> bytes:
    """Authenticate and decrypt a packet produced by :func:`encrypt_bytes`."""
    header_size = len(BLOB_MAGIC) + 16 + 32
    if not isinstance(packet, bytes) or len(packet) <= header_size:
        raise ValueError("invalid encrypted artifact packet")
    if not packet.startswith(BLOB_MAGIC):
        raise ValueError("unsupported encrypted artifact packet")
    key = relay_key(agent_key)
    offset = len(BLOB_MAGIC)
    iv = packet[offset:offset + 16]
    mac = packet[offset + 16:offset + 48]
    ciphertext = packet[offset + 48:]
    expected = hmac.new(key, BLOB_MAGIC + iv + ciphertext, hashlib.sha256).digest()
    if not hmac.compare_digest(mac, expected):
        raise ValueError("encrypted artifact authentication failed")
    result = subprocess.run(
        ["openssl", "enc", "-d", "-aes-256-cbc", "-K", key.hex(), "-iv", iv.hex()],
        input=ciphertext,
        capture_output=True,
        check=False,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.decode("utf-8", errors="replace") or "artifact decryption failed")
    if not result.stdout:
        raise ValueError("decrypted artifact is empty")
    return result.stdout
