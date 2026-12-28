from pathlib import Path

from arta_studio.agent import build_plan


def test_media_search_query_keeps_subject_without_command_words():
    persian = build_plan("عکس و ویدیو از موج‌سواری در هاوایی پیدا کن")
    english = build_plan("Find photos and videos of deep sea creatures")

    assert persian["intent"] == "media_search"
    assert persian["media"] == {"query": "موج‌سواری هاوایی", "type": "all"}
    assert english["intent"] == "media_search"
    assert english["media"] == {"query": "deep sea creatures", "type": "all"}


def test_explore_request_uses_app_navigation_storyboard():
    from arta_studio.creative_brief import subject_brief, topic_category
    from arta_studio.director import build_storyboard

    prompt = "یک ویدیو درباره نحوه رسیدن به بخش Explore در اپلیکیشن بساز"
    category = topic_category(prompt)
    brief = subject_brief(prompt, prompt)
    scenes = build_storyboard(
        prompt,
        subject="نحوه رسیدن به بخش Explore در اپلیکیشن",
        research={"query": prompt, "facts": [], "images": [], "brief": brief},
        seed=4,
    )

    assert category == "app"
    assert any("Explore" in scene["title"] or "Explore" in scene["subtitle"] for scene in scenes)
    assert scenes[0]["art_category"] == "app"


def test_stock_search_preserves_provider_relevance(monkeypatch):
    import arta_studio.stock_media as stock_media

    monkeypatch.delenv("PEXELS_API_KEY", raising=False)
    monkeypatch.delenv("PIXABAY_API_KEY", raising=False)
    monkeypatch.setattr(
        stock_media,
        "_openverse_images",
        lambda query, limit: [
            {
                "id": "hit-1",
                "title": "A mobile application interface",
                "kind": "image",
                "media_type": "image",
                "url": "https://example.com/app.jpg",
                "download_url": "https://example.com/app.jpg",
                "source": "Openverse",
            }
        ],
    )
    result = stock_media.search_stock_media("explore app", "image", 4)
    assert len(result["results"]) == 1
    assert result["results"][0]["id"] == "hit-1"


def test_retired_github_models_is_not_reported_as_a_brain(monkeypatch):
    import arta_studio.brain as brain

    monkeypatch.setenv("GITHUB_TOKEN", "test-token")
    monkeypatch.delenv("ARTA_LLM_PROVIDER", raising=False)
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("ARTA_LLM_BASE_URL", raising=False)
    status = brain.brain_status()
    assert status["configured"] is False
    assert status["provider"] == "local-deterministic"
    assert "test-token" not in str(status)


def test_brain_json_plan_is_validated(monkeypatch):
    import arta_studio.brain as brain

    monkeypatch.setenv("ARTA_LLM_BASE_URL", "https://llm.example.com/v1")
    monkeypatch.setenv("ARTA_LLM_API_KEY", "test-key")
    monkeypatch.delenv("ARTA_LLM_PROVIDER", raising=False)
    monkeypatch.setattr(
        brain,
        "_chat",
        lambda *args, **kwargs: '''{
          "subject": "deep sea creatures",
          "title": "Life below",
          "aspect": "9:16",
          "art_direction": "dark editorial",
          "music_mood": "ambient",
          "visual_queries": ["deep sea bioluminescent creatures"],
          "scenes": [
            {"title": "The twilight zone", "text": "Light fades quickly.", "visual_query": "deep sea", "duration": 3.2},
            {"title": "Living light", "text": "Some animals make their own light.", "visual_query": "bioluminescence", "duration": 3.4}
          ]
        }''',
    )
    plan = brain.creative_direction("یک ویدیو درباره موجودات اعماق دریا")
    assert plan["provider"] == "custom"
    assert plan["subject"] == "deep sea creatures"
    assert plan["aspect"] == "9:16"
    assert len(plan["scenes"]) == 2


def test_media_download_writes_registered_file(tmp_path: Path, monkeypatch):
    import arta_studio.stock_media as stock_media

    image = tmp_path / "source.jpg"
    from PIL import Image

    Image.new("RGB", (640, 480), (30, 90, 120)).save(image, "JPEG")
    monkeypatch.setattr(stock_media, "is_safe_remote_url", lambda url: True)

    class Response:
        headers = {"Content-Type": "image/jpeg"}

        def __init__(self, data):
            self.data = data

        def read(self, size=-1):
            if not self.data:
                return b""
            chunk, self.data = self.data[:size], self.data[size:]
            return chunk

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    class Opener:
        def open(self, request, timeout=0):
            return Response(image.read_bytes())

    monkeypatch.setattr(stock_media.urllib.request, "build_opener", lambda *args: Opener())
    result = stock_media.download_remote_media(
        "https://example.com/image.jpg",
        destination_dir=tmp_path,
        media_type="image",
    )
    assert result.exists()
    assert result.suffix == ".jpg"

def test_deep_sea_never_uses_shallow_coral_as_a_default():
    from arta_studio.creative_brief import subject_brief, topic_category
    from arta_studio.research import local_reference_assets

    topic = "موجودات اعماق دریا"
    assert topic_category(topic) == "deep_sea"
    assert local_reference_assets(topic, "deep_sea", 4) == []
    titles = [frame[0] for frame in subject_brief(topic, topic)["frames"]]
    assert "نور زنده" in titles
