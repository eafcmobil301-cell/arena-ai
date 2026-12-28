from pathlib import Path

from arta_studio.media import (
    cues_from_text,
    edit_video,
    extract_audio,
    make_thumbnail,
    probe_media,
    write_ass,
)
from arta_studio.motion import create_motion_video


def test_motion_and_compound_edit(tmp_path: Path):
    source = tmp_path / "source.mp4"
    result = create_motion_video(
        source,
        title="سلام آرتا",
        subtitle="تست خودکار",
        duration=2,
        sound=True,
    )
    assert result["media"]["valid"] is True
    assert result["media"]["has_audio"] is True
    assert source.stat().st_size > 10_000

    ass = tmp_path / "overlay.ass"
    cues = cues_from_text("زیرنویس اول||زیرنویس دوم", 1.5)
    assert len(cues) == 2
    write_ass(ass, width=720, height=1280, cues=cues, title="آرتا", total_duration=1.5)
    output = tmp_path / "edited.mp4"
    edited = edit_video(
        source,
        output,
        {
            "start": 0,
            "end": 1.8,
            "aspect": "9:16",
            "speed": 1.2,
            "title": "آرتا",
            "overlay_ass": str(ass),
            "fade": True,
        },
    )
    assert edited["media"]["valid"] is True
    assert edited["media"]["width"] == 720
    assert edited["media"]["height"] == 1280
    assert output.stat().st_size > 10_000

    mp3 = tmp_path / "audio.mp3"
    extract_audio(output, mp3)
    assert probe_media(mp3)["has_audio"] is True

    cover = tmp_path / "cover.jpg"
    make_thumbnail(output, cover, title="آرتا")
    assert cover.stat().st_size > 2_000
    assert probe_media(cover)["has_video"] is True
