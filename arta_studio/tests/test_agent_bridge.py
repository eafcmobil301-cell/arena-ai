from pathlib import Path


def test_agent_bridge_queue_round_trip(tmp_path: Path, monkeypatch):
    import arta_studio.agent_bridge as module

    monkeypatch.setattr(module, "DATA_DIR", tmp_path)
    bridge = module.AgentBridge()

    assert bridge.is_online() is False
    assert bridge.valid_key("wrong") is False
    key = bridge.token_path.read_text(encoding="utf-8").strip()
    assert bridge.valid_key(key) is True

    heartbeat = bridge.heartbeat()
    assert heartbeat["online"] is True
    assert bridge.is_online() is True

    request = bridge.create("یک جواب برای کاربر پیدا کن", file_id=None)
    assert bridge.inbox()[0]["id"] == request["id"]
    claimed = bridge.claim(request["id"])
    assert claimed["status"] == "claimed"
    assert bridge.inbox() == []

    answered = bridge.respond(
        request["id"],
        "پاسخ مستقیم Agent با منبع.",
        {"summary": "خلاصه", "artifacts": []},
    )
    assert answered["status"] == "completed"
    assert bridge.get(request["id"])["response"]["answer"].startswith("پاسخ مستقیم")
    status = bridge.status()
    assert status["online"] is True
    assert status["completed"] == 1


def test_brain_status_only_uses_bridge_when_enabled(tmp_path: Path, monkeypatch):
    import arta_studio.agent_bridge as bridge_module
    import arta_studio.brain as brain

    monkeypatch.setattr(bridge_module, "DATA_DIR", tmp_path)
    fake = bridge_module.AgentBridge()
    fake.heartbeat()
    monkeypatch.setattr(bridge_module, "bridge", fake)
    monkeypatch.setenv("ARTA_BRIDGE_MODE", "off")
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("ARTA_LLM_BASE_URL", raising=False)
    assert brain.brain_status()["provider"] == "local-deterministic"

    monkeypatch.setenv("ARTA_BRIDGE_MODE", "auto")
    status = brain.brain_status()
    assert status["configured"] is True
    assert status["provider"] == "arena-agent-bridge"

def test_agent_bridge_merges_real_activity_updates(tmp_path: Path, monkeypatch):
    import arta_studio.agent_bridge as module

    monkeypatch.setattr(module, "DATA_DIR", tmp_path)
    bridge = module.AgentBridge()
    request = bridge.create("یک خروجی واقعی بساز", file_id=None)

    running = bridge.record_progress(
        request["id"],
        {
            "activity": {
                "id": "render-1",
                "type": "code",
                "status": "running",
                "title": "FFmpeg",
                "message": "رندر واقعی روی سرور",
                "command": "ffmpeg -i input.mp4 output.mp4",
            },
            "message": "رندر واقعی روی سرور",
            "stage": "coding",
        },
    )
    assert running["progress_stage"] == "coding"
    assert running["activities"][0]["status"] == "running"

    completed = bridge.record_progress(
        request["id"],
        {
            "activity": {
                "id": "render-1",
                "type": "code",
                "status": "completed",
                "output": "exit 0",
            }
        },
    )
    activities = completed["activities"]
    assert len(activities) == 1
    assert activities[0]["status"] == "completed"
    assert activities[0]["command"] == "ffmpeg -i input.mp4 output.mp4"
    assert activities[0]["output"] == "exit 0"
