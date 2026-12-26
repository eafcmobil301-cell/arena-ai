from __future__ import annotations

import base64
import hashlib
import json
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent.parent
SCRIPTS = ROOT / "scripts"
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import agent_relay_crypto as crypto
import simorgh_agent_relay as relay
import simorgh_agent_reply as reply


def test_small_artifact_uses_encrypted_data_fallback(tmp_path, monkeypatch):
    artifact = tmp_path / "pixel.jpg"
    artifact.write_bytes(b"\xff\xd8\xff" + b"real-jpeg" * 20)
    monkeypatch.setattr(reply, "ensure_release", lambda *args, **kwargs: None)

    def blocked_upload(command, *args, **kwargs):
        raise RuntimeError("uploads.github.com blocked")

    monkeypatch.setattr(reply, "run", blocked_upload)
    result = reply.publish_artifact(artifact, "request-small", "owner/repo", "tag")
    assert result["transport"] == "encrypted-data-url"
    assert result["source_url"].startswith("data:image/jpeg;base64,")
    assert base64.b64decode(result["source_url"].split(",", 1)[1]) == artifact.read_bytes()


def test_large_artifact_does_not_silently_degrade(tmp_path, monkeypatch):
    artifact = tmp_path / "large.png"
    artifact.write_bytes(b"x" * (reply.DATA_URL_FALLBACK_MAX_BYTES + 1))
    monkeypatch.setattr(reply, "ensure_release", lambda *args, **kwargs: None)
    monkeypatch.setattr(reply, "run", lambda *args, **kwargs: (_ for _ in ()).throw(RuntimeError("blocked")))
    with pytest.raises(RuntimeError, match="too large"):
        reply.publish_artifact(artifact, "request-large", "owner/repo", "tag")


def test_relay_materializes_data_artifact_once(tmp_path, monkeypatch):
    payload = b"\xff\xd8\xffreal-image"
    source_url = "data:image/jpeg;base64," + base64.b64encode(payload).decode("ascii")
    monkeypatch.setattr(relay, "ARTIFACT_DIR", tmp_path)
    uploads = []

    def fake_upload(path, name, kind, request_id, key, media):
        uploads.append((name, kind, request_id, Path(path).read_bytes()))
        return {"id": "private-file-1", "url": "/arta-studio/api/files/private-file-1"}

    monkeypatch.setattr(relay, "upload_artifact", fake_upload)
    cache = {}
    result = {"primary": {"name": "pixel.jpg", "kind": "image", "source_url": source_url}}
    first = relay.materialize_result(result, "request-data", "key", cache)
    second = relay.materialize_result(result, "request-data", "key", cache)
    assert first["primary"]["url"] == "/arta-studio/api/files/private-file-1"
    assert second["primary"]["id"] == "private-file-1"
    assert len(uploads) == 1
    assert uploads[0][3] == payload



def test_binary_artifact_encryption_roundtrip_and_tamper_detection():
    key = "test-agent-key-" + "x" * 40
    original = b"\x00\xff real image bytes" * 1000
    packet = crypto.encrypt_bytes(original, key)
    assert packet.startswith(crypto.BLOB_MAGIC)
    assert original not in packet
    assert crypto.decrypt_bytes(packet, key) == original
    damaged = packet[:-1] + bytes([packet[-1] ^ 1])
    with pytest.raises(ValueError, match="authentication"):
        crypto.decrypt_bytes(damaged, key)


def test_large_artifact_uses_full_quality_encrypted_blob(tmp_path, monkeypatch):
    artifact = tmp_path / "large.mp4"
    artifact.write_bytes(b"real-mp4" * 10000)
    key = "test-agent-key-" + "x" * 40
    monkeypatch.setattr(reply, "ensure_release", lambda *args, **kwargs: (_ for _ in ()).throw(RuntimeError("blocked")))
    monkeypatch.setattr(
        reply,
        "create_encrypted_github_blob",
        lambda path, repo, agent_key: "github-blob://" + "a" * 40,
    )
    result = reply.publish_artifact(
        artifact,
        "request-large",
        "owner/repo",
        "tag",
        agent_key=key,
    )
    assert result["transport"] == "encrypted-github-blob"
    assert result["source_url"] == "github-blob://" + "a" * 40
    assert result["size_bytes"] == artifact.stat().st_size
    assert result["sha256"] == hashlib.sha256(artifact.read_bytes()).hexdigest()


def test_encrypted_blob_payload_is_not_plaintext(tmp_path, monkeypatch):
    artifact = tmp_path / "original.jpg"
    original = b"\xff\xd8\xff" + b"original-jpeg" * 1000
    artifact.write_bytes(original)
    key = "test-agent-key-" + "x" * 40
    calls = []
    real_run = subprocess.run

    def fake_run(command, **kwargs):
        if command and command[0] == "openssl":
            return real_run(command, **kwargs)
        calls.append((command, kwargs))
        return subprocess.CompletedProcess(command, 0, stdout=json.dumps({"sha": "b" * 40}), stderr="")

    monkeypatch.setattr(reply.subprocess, "run", fake_run)
    source_url = reply.create_encrypted_github_blob(artifact, "owner/repo", key)
    assert source_url == "github-blob://" + "b" * 40
    sent = json.loads(calls[0][1]["input"])
    packet = base64.b64decode(sent["content"])
    assert sent["encoding"] == "base64"
    assert original not in packet
    assert crypto.decrypt_bytes(packet, key) == original


def test_relay_materializes_encrypted_blob_once_and_verifies_original(tmp_path, monkeypatch):
    payload = b"\xff\xd8\xffreal-image" * 100
    digest = hashlib.sha256(payload).hexdigest()
    monkeypatch.setattr(relay, "ARTIFACT_DIR", tmp_path)

    def fake_download(source_url, target, agent_key):
        assert source_url == "github-blob://" + "c" * 40
        assert agent_key == "key"
        target.write_bytes(payload)
        return target

    uploads = []

    def fake_upload(path, name, kind, request_id, key, media):
        uploads.append(Path(path).read_bytes())
        return {
            "id": "private-file-blob",
            "url": "/arta-studio/api/files/private-file-blob",
            "size_bytes": len(payload),
        }

    monkeypatch.setattr(relay, "download_github_blob", fake_download)
    monkeypatch.setattr(relay, "upload_artifact", fake_upload)
    result = {
        "primary": {
            "name": "original.jpg",
            "kind": "image",
            "source_url": "github-blob://" + "c" * 40,
            "sha256": digest,
            "size_bytes": len(payload),
        }
    }
    cache = {}
    first = relay.materialize_result(result, "request-blob", "key", cache)
    second = relay.materialize_result(result, "request-blob", "key", cache)
    assert first["primary"]["url"] == "/arta-studio/api/files/private-file-blob"
    assert first["primary"]["size_bytes"] == len(payload)
    assert second["primary"]["id"] == "private-file-blob"
    assert uploads == [payload]



def test_relay_reads_legacy_encrypted_payload_blob(tmp_path, monkeypatch):
    payload = b"full-quality-video" * 500
    digest = hashlib.sha256(payload).hexdigest()
    key = "test-agent-key-" + "x" * 40
    legacy_packet = crypto.encrypt_payload(
        {
            "format": "simorgh-legacy-blob-v1",
            "data": base64.b64encode(payload).decode("ascii"),
            "sha256": digest,
        },
        key,
    )
    encoded_blob = base64.b64encode(legacy_packet.encode("utf-8")).decode("ascii")
    real_run = subprocess.run

    def fake_run(command, **kwargs):
        if command and command[0] == "openssl":
            return real_run(command, **kwargs)
        return subprocess.CompletedProcess(
            command,
            0,
            stdout=json.dumps({"content": encoded_blob, "encoding": "base64"}),
            stderr="",
        )

    monkeypatch.setattr(relay.subprocess, "run", fake_run)
    target = tmp_path / "legacy.mp4"
    relay.download_github_blob("github-blob://" + "d" * 40, target, key)
    assert target.read_bytes() == payload
