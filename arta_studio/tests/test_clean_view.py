from fastapi.testclient import TestClient

from arta_studio.clean_view import clean_job


def test_clean_job_removes_code_logs_and_raw_error_details():
    job = {
        "id": "job-1",
        "status": "failed",
        "error": "Traceback: ffmpeg -i secret.mp4",
        "logs": [{"message": "ran ffmpeg -i secret.mp4"}],
        "activities": [
            {
                "id": "render-1",
                "type": "code",
                "status": "completed",
                "title": "ساخت ویدیو",
                "message": "ویدیوی نهایی ساخته شد",
                "command": "ffmpeg -i secret.mp4",
                "output": "frame= 120",
            }
        ],
        "result": {
            "answer": "ویدیو آماده است",
            "activities": [
                {
                    "id": "render-1",
                    "title": "ساخت ویدیو",
                    "message": "تمام شد",
                    "code": "print('hidden')",
                }
            ],
            "sections": [
                {
                    "title": "بخش اول",
                    "summary": "خلاصه",
                    "path": "/home/private/output.mp4",
                    "artifacts": [{"id": "video-1", "kind": "video", "url": "/api/files/1"}],
                }
            ],
        },
    }

    visible = clean_job(job)

    assert visible["logs"] == []
    assert visible["error"] == "انجام کار با خطا متوقف شد؛ دوباره تلاش کن."
    assert visible["activities"] == [
        {
            "id": "render-1",
            "type": "code",
            "status": "completed",
            "title": "ساخت ویدیو",
            "message": "ویدیوی نهایی ساخته شد",
        }
    ]
    assert "code" not in visible["result"]["activities"][0]
    assert "path" not in visible["result"]["sections"][0]
    assert visible["result"]["sections"][0]["artifacts"][0]["url"] == "/api/files/1"


def test_clean_display_mode_forces_arena_without_fast_path(monkeypatch):
    import arta_studio.app as app_module

    captured = {}

    def fake_submit(kind, title, worker, payload=None, *, display_mode="technical"):
        captured.update(
            kind=kind,
            title=title,
            payload=payload,
            display_mode=display_mode,
        )
        return {
            "id": "clean-job",
            "kind": kind,
            "title": title,
            "status": "queued",
            "progress": 0.0,
            "display_mode": display_mode,
        }

    monkeypatch.setattr(app_module.jobs, "submit", fake_submit)
    with TestClient(app_module.app) as client:
        response = client.post(
            "/api/agent/command",
            json={"message": "سلام", "display_mode": "clean"},
        )

    assert response.status_code == 200, response.text
    payload = response.json()
    assert captured["kind"] == "agent-bridge"
    assert captured["display_mode"] == "clean"
    assert captured["payload"]["agent_mode"] is True
    assert payload["job"]["display_mode"] == "clean"
    assert payload["agent"]["mode"] == "arena_100"
    assert "fast_path" not in payload


def test_agent_bridge_clean_contract_is_not_the_technical_contract(tmp_path, monkeypatch):
    import arta_studio.agent_bridge as module

    monkeypatch.setattr(module, "DATA_DIR", tmp_path)
    bridge = module.AgentBridge()

    clean = bridge.create("یک تیزر بساز", display_mode="clean")
    technical = bridge.create("یک تیزر بساز", display_mode="technical")

    assert clean["display_mode"] == "clean"
    assert "Do not report source code" in clean["execution_contract"]
    assert "code|command" not in clean["execution_contract"]
    assert technical["display_mode"] == "technical"
    assert "code|command" in technical["execution_contract"]


def test_technical_job_keeps_the_advanced_audit_view():
    from arta_studio.jobs import JobManager

    job = {
        "id": "job-technical",
        "display_mode": "technical",
        "logs": [{"message": "ffmpeg -i input.mp4"}],
        "activities": [
            {
                "id": "render-1",
                "type": "code",
                "title": "FFmpeg",
                "command": "ffmpeg -i input.mp4",
                "output": "ok",
            }
        ],
        "result": {"answer": "done", "code": "print('visible in advanced mode')"},
    }

    visible = JobManager.public(job)

    assert visible["logs"] == job["logs"]
    assert visible["activities"][0]["command"] == "ffmpeg -i input.mp4"
    assert visible["result"]["code"] == "print('visible in advanced mode')"
    # Sanitizing a clean job must never mutate the stored technical job.
    clean_job({**job, "display_mode": "clean"})
    assert job["activities"][0]["output"] == "ok"
