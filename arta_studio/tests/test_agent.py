from arta_studio.agent import build_plan


def test_greeting_is_not_confused_with_title():
    assert build_plan("سلام")["intent"] == "chat"
    plan = build_plan("عنوان: سلام آرتا", has_media=True, media_info={"duration": 10})
    assert plan["intent"] == "edit_media"
    assert plan["options"]["title"] == "سلام آرتا"


def test_compound_persian_command():
    plan = build_plan(
        "از ثانیه ۲ تا ۸ را ۹:۱۶ کن، سکوت‌ها را حذف کن و سرعت ۱.۲",
        has_media=True,
        media_info={"duration": 20},
    )
    assert plan["intent"] == "edit_media"
    assert plan["silence"] is True
    assert plan["options"]["start"] == 2
    assert plan["options"]["end"] == 8
    assert plan["options"]["aspect"] == "9:16"
    assert plan["options"]["speed"] == 1.2
    assert [step["tool"] for step in plan["steps"]] == ["audio.silence", "video.edit"]


def test_first_seconds_and_gif():
    plan = build_plan("۵ ثانیه اول را GIF کن", has_media=True, media_info={"duration": 20})
    assert plan["options"]["end"] == 5
    assert plan["gif"] is True
    assert plan["primary_output"] == "gif"


def test_motion_command():
    plan = build_plan("یک موشن ۴ ثانیه‌ای عمودی با عنوان «آرتا» بساز")
    assert plan["intent"] == "create_motion"
    assert plan["motion"]["title"] == "آرتا"
    assert plan["motion"]["aspect"] == "9:16"
    assert plan["motion"]["duration"] == 4


def test_github_import_is_plan_not_shell():
    plan = build_plan("این را بررسی کن https://github.com/example/project")
    assert plan["intent"] == "github_import"
    assert plan["url"] == "https://github.com/example/project"
    assert plan["steps"][0]["tool"] == "github.import"
