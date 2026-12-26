from __future__ import annotations

import base64
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
SCRIPTS = ROOT / "scripts"
FLEET = ROOT / "agent-fleet"
for path in (SCRIPTS, FLEET):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))

import simorgh_agent_relay as relay
import run_agent as fleet
import bootstrap
import simorgh_agent_key_bootstrap as key_bootstrap


def test_fleet_slots_are_unique_and_reserve_manager():
    assert fleet.agent_id_for_slot(2) == "arena-github-agent-02"
    assert fleet.agent_id_for_slot(31) == "arena-github-agent-31"
    assert fleet.agent_id_for_slot(2) != fleet.agent_id_for_slot(3)
    try:
        fleet.agent_id_for_slot(1)
    except ValueError as exc:
        assert "between 2 and 31" in str(exc)
    else:
        raise AssertionError("manager slot 01 must not be available to workers")


def test_fleet_relay_titles_match_workflow_run_name():
    assert fleet.relay_title_for_slot(2) == "Simorgh Agent Bridge slot 02"
    assert fleet.relay_title_for_slot(31) == "Simorgh Agent Bridge slot 31"


def test_branch_guard_rejects_wrong_branch(monkeypatch):
    monkeypatch.setattr(fleet, "current_git_branch", lambda: "main")
    try:
        fleet.ensure_expected_branch()
    except RuntimeError as exc:
        assert fleet.CONFIG["branch"] in str(exc)
        assert "main" in str(exc)
    else:
        raise AssertionError("worker must not start on the wrong branch")


def test_standalone_runtime_marker_allows_branch_independent_session(tmp_path, monkeypatch):
    monkeypatch.setattr(fleet, "ROOT", tmp_path)
    marker = {
        "source_repository": fleet.CONFIG["repository"],
        "source_branch": fleet.CONFIG["branch"],
        "source_commit": "abc123",
    }
    (tmp_path / ".simorgh-fleet-runtime.json").write_text(
        json.dumps(marker), encoding="utf-8"
    )
    context = fleet.runtime_context()
    assert context["mode"] == "standalone"
    assert context["ok"] is True
    fleet.ensure_expected_branch()


def test_standalone_runtime_marker_rejects_wrong_source(tmp_path, monkeypatch):
    monkeypatch.setattr(fleet, "ROOT", tmp_path)
    (tmp_path / ".simorgh-fleet-runtime.json").write_text(json.dumps({
        "source_repository": fleet.CONFIG["repository"],
        "source_branch": "some-other-branch",
    }), encoding="utf-8")
    assert fleet.runtime_context()["ok"] is False


def test_agent_key_status_never_exposes_value(tmp_path):
    secret = "test-fleet-key-0123456789abcdef-0123456789abcdef"
    key_file = tmp_path / "agent-key"
    key_file.write_text(secret + "\n", encoding="utf-8")
    key_file.chmod(0o600)
    status = fleet.agent_key_status(key_file)
    assert status["present"] is True
    assert status["value_exposed"] is False
    assert secret not in json.dumps(status)


def test_status_snapshot_is_secret_free_and_finds_active_relay(tmp_path, monkeypatch):
    secret = "test-fleet-key-0123456789abcdef-0123456789abcdef"
    key_file = tmp_path / "agent-key"
    key_file.write_text(secret + "\n", encoding="utf-8")
    monkeypatch.setattr(fleet, "current_git_branch", lambda: fleet.CONFIG["branch"])
    monkeypatch.setattr(fleet, "relay_runs", lambda repository: [{
        "databaseId": 123,
        "displayTitle": "Simorgh Agent Bridge slot 02",
        "status": "in_progress",
        "url": "https://github.com/eafcmobil301-cell/arena-ai/actions/runs/123",
    }])

    class AuthResult:
        returncode = 0

    monkeypatch.setattr(fleet.subprocess, "run", lambda *args, **kwargs: AuthResult())
    snapshot = fleet.status_snapshot(2, key_file)
    encoded = json.dumps(snapshot, ensure_ascii=False)
    assert snapshot["agent_id"] == "arena-github-agent-02"
    assert snapshot["branch"]["ok"] is True
    assert snapshot["relay"]["active"]["databaseId"] == 123
    assert snapshot["heartbeat_verification"]["ttl_seconds"] == 45
    assert secret not in encoded


def test_relay_key_file_works_without_cpanel(tmp_path, monkeypatch):
    key_file = tmp_path / "agent-key"
    key = "test-fleet-key-0123456789abcdef-0123456789abcdef"
    key_file.write_text(key + "\n", encoding="utf-8")
    monkeypatch.setattr(relay, "CPANEL_PASS", "")
    monkeypatch.setenv("SIMORGH_AGENT_KEY_FILE", str(key_file))
    monkeypatch.delenv("SIMORGH_AGENT_KEY", raising=False)
    assert relay.configured_agent_key() == key


def test_relay_ignores_issues_owned_by_other_fleet_agents(monkeypatch):
    monkeypatch.setattr(relay, "AGENT_ID", "arena-github-agent-02")
    state = {"issue_agents": {"request-a": "arena-github-agent-02", "request-b": "arena-github-agent-03"}}
    assert relay.request_belongs_to_this_relay(state, "request-a") is True
    assert relay.request_belongs_to_this_relay(state, "request-b") is False
    assert relay.request_belongs_to_this_relay(state, "unknown") is True

def test_bootstrap_cli_exposes_slot_and_status():
    completed = subprocess.run(
        [sys.executable, str(FLEET / "bootstrap.py"), "--help"],
        capture_output=True,
        text=True,
        check=False,
    )
    assert completed.returncode == 0
    assert "--slot" in completed.stdout
    assert "--status" in completed.stdout


def test_agent_key_artifact_nested_layout_is_supported(tmp_path):
    key = "test-fleet-key-0123456789abcdef-0123456789abcdef"
    nested = tmp_path / "simorgh-agent-key"
    nested.mkdir()
    key_file = nested / "agent-key"
    key_file.write_text(key + "\n", encoding="utf-8")
    assert fleet.find_agent_key_file(tmp_path) == key_file


def test_encrypted_key_delivery_roundtrip_without_exposing_plaintext(tmp_path):
    private_key = tmp_path / "private.pem"
    public_key = tmp_path / "public.pem"
    fleet.run_openssl([
        "genpkey", "-algorithm", "RSA",
        "-pkeyopt", "rsa_keygen_bits:2048",
        "-out", str(private_key),
    ])
    fleet.run_openssl(["pkey", "-in", str(private_key), "-pubout", "-out", str(public_key)])
    plaintext = "test-fleet-key-0123456789abcdef-0123456789abcdef"
    ciphertext = key_bootstrap.encrypt_for_agent(
        plaintext,
        public_key.read_text(encoding="utf-8"),
    )
    assert plaintext not in ciphertext
    decrypted = fleet.run_openssl(
        [
            "pkeyutl", "-decrypt", "-inkey", str(private_key),
            "-pkeyopt", "rsa_padding_mode:oaep",
            "-pkeyopt", "rsa_oaep_md:sha256",
        ],
        input_bytes=base64.b64decode(ciphertext),
    ).decode("utf-8")
    assert decrypted == plaintext
