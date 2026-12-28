import time
from pathlib import Path

from fastapi.testclient import TestClient

from arta_studio.app import app
from arta_studio.motion import create_motion_video


def test_api_upload_command_job_and_range(tmp_path: Path):
    source = tmp_path / "api-source.mp4"
    create_motion_video(source, title="تست API", duration=2, sound=True)
    with TestClient(app) as client:
        health = client.get("/api/health")
        assert health.status_code == 200
        assert health.json()["ok"] is True

        with source.open("rb") as handle:
            upload = client.post("/api/upload", files={"file": ("source.mp4", handle, "video/mp4")})
        assert upload.status_code == 200, upload.text
        file_id = upload.json()["file"]["id"]

        command = client.post(
            "/api/agent/command",
            json={"message": "۱ ثانیه اول را ۹:۱۶ کن و عنوان: آرتا", "file_id": file_id},
        )
        assert command.status_code == 200, command.text
        job_id = command.json()["job"]["id"]
        job = None
        for _ in range(80):
            job = client.get(f"/api/jobs/{job_id}").json()["job"]
            if job["status"] in {"completed", "failed"}:
                break
            time.sleep(0.15)
        assert job is not None
        assert job["status"] == "completed", job.get("error")
        primary = job["result"]["primary"]
        assert primary["media"]["width"] == 720
        assert primary["media"]["height"] == 1280

        media = client.get(primary["url"], headers={"Range": "bytes=0-999"})
        assert media.status_code == 206
        assert len(media.content) == 1000
        assert media.headers["content-range"].startswith("bytes 0-999/")

        plan = client.get(job["result"]["plan_url"])
        assert plan.status_code == 200


def test_invalid_github_url_is_rejected():
    with TestClient(app) as client:
        response = client.post("/api/github/import", json={"url": "https://example.com/a/b"})
        assert response.status_code == 400
