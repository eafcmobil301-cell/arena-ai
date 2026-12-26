from __future__ import annotations

import base64
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent.parent
SCRIPTS = ROOT / "scripts"
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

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
