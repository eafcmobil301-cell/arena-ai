from __future__ import annotations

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