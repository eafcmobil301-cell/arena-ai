from pathlib import Path

from PIL import Image

from arta_studio.agent import build_plan
from arta_studio.director import build_storyboard
from arta_studio.research import _topic
from arta_studio.search_service import search_provider_status


def _reference(path: Path, color: tuple[int, int, int]) -> dict:
    Image.new("RGB", (900, 650), color).save(path, "JPEG")
    return {"path": str(path), "source": "test-reference"}


def test_topic_extraction_keeps_subject():
    assert _topic("یه ویدیوی معرفی دربارهٔ قهوه و کافه بساز") == "قهوه و کافه"
    assert _topic("یک ویدیوی حرفه‌ای دربارهٔ تاریخچه عکاسی بساز") == "تاریخچه عکاسی"
    assert _topic("Create a video about deep sea creatures") == "deep sea creatures"


def test_research_scenes_use_references_and_topic_art(tmp_path: Path):
    images = [
        _reference(tmp_path / "one.jpg", (120, 52, 28)),
        _reference(tmp_path / "two.jpg", (30, 90, 120)),
    ]
    research = {
        "query": "قهوه و کافه",
        "provider": "google",
        "facts": ["عطر قهوه به خاستگاه دانه و روش دم‌آوری بستگی دارد."],
        "sources": [{"title": "منبع", "url": "https://example.com"}],
        "images": images,
    }
    scenes = build_storyboard(
        "یه ویدیوی معرفی دربارهٔ قهوه و کافه بساز",
        subject="قهوه و کافه",
        research=research,
        seed=846995071,
    )
    assert any(scene.get("image_path") for scene in scenes)
    assert any(scene["layout"] in {"photo", "split", "collage", "quote"} for scene in scenes)
    assert all(scene["title"] != "یک نگاه تازه" for scene in scenes)
    assert scenes[0]["art_category"] == "coffee"
    assert scenes[0]["colors"] is not None


def test_different_subjects_get_different_visual_direction():
    coffee = {"query": "قهوه", "facts": [], "images": [], "sources": []}
    birds = {"query": "پرنده‌فروشی", "facts": [], "images": [], "sources": []}
    coffee_scenes = build_storyboard("قهوه", subject="قهوه", research=coffee, seed=846995071)
    bird_scenes = build_storyboard("پرنده‌فروشی", subject="پرنده‌فروشی", research=birds, seed=3912520656)
    assert [scene["layout"] for scene in coffee_scenes] != [scene["layout"] for scene in bird_scenes]
    assert [scene["art_category"] for scene in coffee_scenes] == ["coffee"] * len(coffee_scenes)
    assert [scene["art_category"] for scene in bird_scenes] == ["bird"] * len(bird_scenes)


def test_short_motion_keeps_requested_duration_and_exact_brand_text():
    plan = build_plan("یک موشن ۴ ثانیه‌ای عمودی با عنوان «آرتا» بساز")
    assert plan["intent"] == "create_motion"
    research = {"query": "آرتا", "facts": [], "images": [], "sources": []}
    scenes = build_storyboard(
        "یک موشن ۴ ثانیه‌ای عمودی با عنوان «آرتا» بساز",
        headline="آرتا",
        subject="آرتا",
        research=research,
        total_duration=4,
        seed=3,
    )
    assert len(scenes) == 3
    assert abs(sum(scene["duration"] for scene in scenes) - 4.0) < 0.01
    assert scenes[0]["title"] == "آرتا"
    assert scenes[-1]["title"] == "آرتا"


def test_google_provider_status_uses_credentials(monkeypatch):
    monkeypatch.setenv("GOOGLE_API_KEY", "test-key")
    monkeypatch.setenv("GOOGLE_CSE_ID", "test-cx")
    assert search_provider_status() == {"provider": "google", "configured": True}


def test_research_uses_google_web_images_and_video_references(monkeypatch, tmp_path: Path):
    import arta_studio.research as research_module

    reference = _reference(tmp_path / "google-ref.jpg", (50, 100, 70))

    def fake_google(query, limit=6, *, images=False):
        if images:
            return {
                "provider": "google-images",
                "configured": True,
                "results": [{"title": "تصویر مرجع", "url": "https://example.com/image.jpg", "source": "Google Images"}],
            }
        if "youtube" in query:
            return {
                "provider": "google",
                "configured": True,
                "results": [
                    {
                        "title": "ویدیوی آموزشی موضوع",
                        "url": "https://www.youtube.com/watch?v=abc",
                        "snippet": "توضیح ویدیوی مرجع برای استفاده در روایت",
                        "source": "Google",
                    }
                ],
            }
        return {
            "provider": "google",
            "configured": True,
            "results": [
                {
                    "title": "منبع معتبر",
                    "url": "https://example.com/source",
                    "snippet": "این یک توضیح مفید دربارهٔ موضوع است که در ساخت ویدیو استفاده می‌شود.",
                    "source": "Google",
                }
            ],
        }

    monkeypatch.setattr(research_module, "google_credentials", lambda: ("key", "cx"))
    monkeypatch.setattr(research_module, "google_search", fake_google)
    monkeypatch.setattr(research_module, "wikipedia_research", lambda *args, **kwargs: {"facts": [], "results": []})
    monkeypatch.setattr(research_module, "_download_assets", lambda results, limit: [reference])

    result = research_module.research_video("یک ویدیو دربارهٔ موضوع بساز", subject="موضوع")
    assert result["google_configured"] is True
    assert result["provider"].startswith("Google")
    assert result["images"] == [reference]
    assert result["reference_videos"][0]["url"] == "https://www.youtube.com/watch?v=abc"
    assert result["facts"]
    assert any(source.get("kind") == "video" for source in result["sources"])


def test_specialized_subjects_get_topic_art_and_relevant_references():
    from arta_studio.creative_brief import subject_brief, topic_category
    from arta_studio.research import local_reference_assets

    surf = "تاریخچه موج‌سواری در هاوایی"
    bread = "نان‌پزی خمیرترش"
    mapping = "نقشه‌برداری اعماق اقیانوس"
    perfume = "عطر عود و عنبر"

    assert topic_category(surf) == "surf"
    assert topic_category(bread) == "bread"
    assert topic_category(mapping) == "ocean_mapping"
    assert topic_category(perfume) == "perfume"

    for topic in (surf, bread, mapping, perfume):
        brief = subject_brief(topic, topic)
        assert len(brief["frames"]) >= 5
        assert brief["sources"]
        scenes = build_storyboard(
            topic,
            subject=topic,
            research={
                "query": topic,
                "facts": brief["facts"],
                "sources": brief["sources"],
                "images": local_reference_assets(topic, topic_category(topic), 4),
                "brief": brief,
            },
            seed=42,
        )
        assert scenes[0]["art_category"] == topic_category(topic)
        assert len({scene["layout"] for scene in scenes}) >= 4
        assert scenes[0]["design"]["id"]

    mapping_titles = {
        item["title"] for item in local_reference_assets(mapping, "ocean_mapping", 4)
    }
    assert "Colorful coral reef" not in mapping_titles
    assert any("multibeam" in title.casefold() or "sonar" in title.casefold() or "bathymetry" in title.casefold() for title in mapping_titles)


def test_film_and_teaser_requests_are_autonomous_video_jobs():
    film = build_plan("یک فیلم مستند درباره تاریخچه موج‌سواری در هاوایی بساز")
    assert film["intent"] == "direct_video"
    assert film["director"]["subject"] == "تاریخچه موج‌سواری در هاوایی"

    teaser = build_plan("یک تیزر سینمایی درباره نقشه‌برداری اعماق اقیانوس بساز")
    assert teaser["intent"] == "direct_video"
    assert teaser["director"]["subject"] == "نقشه‌برداری اعماق اقیانوس"

    social = build_plan("یک کلیپ آموزشی درباره نان‌پزی خمیرترش برای اینستاگرام بساز")
    assert social["intent"] == "direct_video"
    assert social["director"]["aspect"] == "9:16"
    assert social["director"]["subject"] == "نان‌پزی خمیرترش"
