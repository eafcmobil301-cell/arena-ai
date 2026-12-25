import time
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

from arta_studio.agent import build_plan
from arta_studio.app import app
from arta_studio.director import build_storyboard, create_directed_video
from arta_studio.image_studio import generate_logo
from arta_studio.media import color_grade_video, probe_media, reverse_video
from arta_studio.motion import create_motion_video
from arta_studio.search_service import is_safe_remote_url


def _wait_job(client: TestClient, job_id: str, limit: int = 300) -> dict:
    for _ in range(limit):
        job = client.get(f"/api/jobs/{job_id}").json()["job"]
        if job["status"] in {"completed", "failed"}:
            return job
        time.sleep(0.1)
    return job


def test_high_level_self_intro_is_autonomously_directed():
    prompt = "یه ویدیو با موشن گرافیک خفن بساز توش خودت و قابلیت‌هات رو معرفی کن"
    plan = build_plan(prompt)
    assert plan["intent"] == "direct_video"
    # A selected demo/previous output must not turn a new-video request into an edit.
    with_media = build_plan(prompt, has_media=True, media_info={"kind": "video", "has_audio": True, "duration": 6})
    assert with_media["intent"] == "direct_video"
    scenes = build_storyboard(plan["director"]["prompt"])
    assert len(scenes) >= 5
    assert {scene["layout"] for scene in scenes} >= {"hero", "feature", "cards", "outro"}


def test_autonomous_director_renders_multiscene_video(tmp_path: Path):
    output = tmp_path / "directed.mp4"
    result = create_directed_video(
        output,
        prompt="خودت و قابلیت‌هاتو معرفی کن",
        aspect="9:16",
        total_duration=8,
        sound=True,
    )
    media = probe_media(output)
    assert result["scene_count"] >= 5
    assert media["valid"] is True
    assert media["width"] == 720
    assert media["height"] == 1280
    assert media["has_audio"] is True
    assert media["duration"] > 5


def test_agent_routes_image_logo_search_and_listen():
    image = build_plan("یک پوستر نئونی برای جشنواره موسیقی بساز", has_media=True, media_info={"kind": "video", "duration": 5})
    assert image["intent"] == "image_generate"
    assert image["image"]["style"] == "neon"

    logo = build_plan("یک لوگو برای برند «آرتا» با شعار خلاقیت بساز")
    assert logo["intent"] == "logo_generate"
    assert logo["logo"]["name"] == "آرتا"
    assert logo["logo"]["slogan"] == "خلاقیت"

    search = build_plan("در اینترنت جست‌وجو کن بهترین ابزار ادیت ویدیو")
    assert search["intent"] == "web_search"
    assert "ابزار" in search["search"]["query"]

    listen = build_plan("به این فایل گوش بده و ریتمش را تحلیل کن", has_media=True, media_info={"kind": "audio"})
    assert listen["intent"] == "listen_audio"


def test_logo_assets_include_svg_and_transparent_png(tmp_path: Path):
    assets = generate_logo(tmp_path, name="آرتا", slogan="خلاقیت، با یک دستور.", prefix="test-logo")
    svg = Path(assets["svg"])
    mark = Path(assets["mark_png"])
    assert svg.is_file()
    assert "<svg" in svg.read_text(encoding="utf-8")
    with Image.open(mark) as image:
        assert image.mode == "RGBA"
        assert image.getpixel((0, 0))[3] == 0


def test_compound_persian_request_becomes_one_agent_workflow():
    plan = build_plan("یه لوگو برای پرنده فروشی بساز و یه ویدیو بساز روش نوشته باشه آرتا")
    assert plan["intent"] == "agent_workflow"
    assert [task["intent"] for task in plan["tasks"]] == ["logo_generate", "direct_video"]
    logo, video = plan["tasks"]
    assert logo["logo"]["name"] == "آرتا"
    assert logo["logo"]["symbol"] == "bird"
    assert logo["logo"]["slogan"] == "پرنده فروشی"
    assert video["director"]["headline"] == "آرتا"
    assert video["director"]["subject"] == "پرنده فروشی"


def test_colloquial_overlay_text_and_english_planning():
    cases = {
        "یه ویدیو بساز برای پرنده فروشی که توش آرتا نوشته باشه": ("آرتا", "پرنده فروشی"),
        "یه ویدیو بساز توش نوشته باشه «آرتا» و پرنده فروشی رو معرفی کنه": ("آرتا", "پرنده فروشی"),
        "یه ویدیو بساز برای فروشگاه پرنده فروشی روش نوشته باشه آرتا": ("آرتا", "پرنده فروشی"),
    }
    for prompt, (headline, subject) in cases.items():
        plan = build_plan(prompt)
        assert plan["director"]["headline"] == headline
        assert plan["director"]["subject"] == subject

    logo_only = build_plan("یه لوگو برای پرنده فروشی بساز روش نوشته باشه آرتا")
    assert logo_only["intent"] == "logo_generate"
    assert logo_only["logo"]["name"] == "آرتا"
    assert logo_only["logo"]["slogan"] == "پرنده فروشی"

    desire = build_plan("یه ویدیو می‌خوام برای پرنده فروشی روش نوشته باشه آرتا")
    assert desire["intent"] == "direct_video"
    assert desire["director"]["headline"] == "آرتا"
    assert desire["director"]["subject"] == "پرنده فروشی"

    with_search = build_plan("یه ویدیو برای پرنده فروشی بساز، اول درباره‌اش جست‌وجو کن و روش بنویس آرتا")
    assert with_search["intent"] == "agent_workflow"
    assert [task["intent"] for task in with_search["tasks"]] == ["web_search", "direct_video"]
    assert with_search["tasks"][0]["search"]["query"] == "پرنده فروشی"
    assert with_search["tasks"][1]["director"]["headline"] == "آرتا"

    english = build_plan("make a logo for a bird shop and a video with ARTA on it")
    assert english["intent"] == "agent_workflow"
    logo, video = english["tasks"]
    assert logo["logo"]["name"] == "ARTA"
    assert logo["logo"]["symbol"] == "bird"
    assert logo["logo"]["slogan"] == "bird shop"
    assert video["director"]["headline"] == "ARTA"
    assert video["director"]["subject"] == "bird shop"


def test_custom_storyboard_uses_headline_and_subject():
    scenes = build_storyboard(
        "معرفی پرنده فروشی",
        headline="آرتا",
        subject="پرنده فروشی",
    )
    assert scenes[0]["title"] == "آرتا"
    assert scenes[0]["subtitle"] == "پرنده فروشی"
    assert scenes[-1]["title"] == "آرتا"


def test_video_effect_tools_render_real_outputs(tmp_path: Path):
    source = tmp_path / "tool-source.mp4"
    create_motion_video(source, title="ابزار", duration=2, sound=True)
    graded = tmp_path / "graded.mp4"
    reversed_path = tmp_path / "reversed.mp4"
    color_grade_video(source, graded, preset="cinematic")
    reverse_video(source, reversed_path)
    assert probe_media(graded)["valid"] is True
    assert probe_media(reversed_path)["has_audio"] is True


def test_tool_registry_srt_and_brand_kit():
    with TestClient(app) as client:
        tools = client.get("/api/tools").json()["tools"]
        tool_ids = {tool["id"] for tool in tools}
        assert {
            "video.grade", "video.freeze", "video.reverse", "audio.denoise",
            "audio.normalize", "video.watermark", "image.cutout", "image.upscale",
            "caption.srt", "brand.kit", "social.pack", "project.bundle",
        } <= tool_ids
        by_id = {tool["id"]: tool for tool in tools}
        assert by_id["video.grade"]["input"] == "video"
        assert by_id["image.cutout"]["input"] == "image"
        assert by_id["caption.srt"]["input"] == "none"

        response = client.post(
            "/api/tools/run",
            json={"tool": "caption.srt", "options": {"text": "سلام||خداحافظ", "duration": 4}},
        )
        assert response.status_code == 200, response.text
        job = _wait_job(client, response.json()["job"]["id"])
        assert job["status"] == "completed", job.get("error")
        assert job["result"]["primary"]["kind"] == "subtitle"
        srt = client.get(job["result"]["primary"]["url"])
        assert srt.status_code == 200
        assert "سلام" in srt.text

        response = client.post(
            "/api/tools/run",
            json={"tool": "brand.kit", "options": {"name": "آرتا", "symbol": "spark"}},
        )
        assert response.status_code == 200, response.text
        job = _wait_job(client, response.json()["job"]["id"])
        assert job["status"] == "completed", job.get("error")
        assert job["result"]["primary"]["kind"] == "video"
        assert len(job["result"]["artifacts"]) >= 6


def test_new_api_endpoints_and_search_status():
    with TestClient(app) as client:
        status = client.get("/api/search/status")
        assert status.status_code == 200
        assert "provider" in status.json()

        catalog = client.get("/api/music/catalog")
        assert catalog.status_code == 200
        assert len(catalog.json()["tracks"]) >= 4

        response = client.post(
            "/api/image/generate",
            json={"prompt": "پوستر مینیمال آرتا", "aspect": "1:1", "count": 1},
        )
        assert response.status_code == 200, response.text
        job = _wait_job(client, response.json()["job"]["id"])
        assert job["status"] == "completed", job.get("error")
        assert len(job["result"]["artifacts"]) == 1
        artifact_url = job["result"]["primary"]["url"]
        assert client.get(artifact_url).status_code == 200

def test_online_audio_download_rejects_unsafe_urls():
    assert is_safe_remote_url("http://127.0.0.1/song.mp3") is False
    assert is_safe_remote_url("https://localhost/song.mp3") is False
    assert is_safe_remote_url("file:///tmp/song.mp3") is False
    assert is_safe_remote_url("not-a-url") is False
