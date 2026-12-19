"""Pure-python tests for the V2 renderer (no ffmpeg required)."""

from __future__ import annotations

from pathlib import Path

from render_v2 import _ass_time, _sanitize, build_overlay_ass, parse_srt

ROOT = Path(__file__).resolve().parent.parent.parent
SRT_PATH = ROOT / "output" / "VANGAR_Shahnameh_E01.srt"


def test_ass_time_format():
    assert _ass_time(0) == "0:00:00.00"
    assert _ass_time(62.7) == "0:01:02.70"
    assert _ass_time(87.99) == "0:01:27.99"


def test_parse_real_srt():
    cues = parse_srt(SRT_PATH)
    assert len(cues) >= 10
    assert abs(cues[0]["start"] - 0.9) < 0.01
    assert "خداوند" in cues[0]["text"]
    # monotonic starts
    starts = [c["start"] for c in cues]
    assert starts == sorted(starts)


def test_build_overlay_ass(tmp_path: Path):
    cues = parse_srt(SRT_PATH)
    out = tmp_path / "overlay.ass"
    build_overlay_ass(cues, out, width=1920, height=1080)
    content = out.read_text(encoding="utf-8")

    assert "[Script Info]" in content
    assert "Style: Default,Vazirmatn" in content
    assert "Style: Title," in content
    assert "Style: Chapter," in content
    assert "Style: EndCard," in content
    # motion graphics events
    assert "شاهنامه\n" in content or "شاهنامه\r\n" in content or "}شاهنامه" in content
    assert "خون‌خواهیِ هوشنگ" in content
    assert "ادامه دارد" in content
    # subtitles are RLE/PDF wrapped for BiDi
    assert "\u202b" in content and "\u202c" in content
    # one Dialogue per cue for layer 0
    sub_lines = [ln for ln in content.splitlines() if ln.startswith("Dialogue: 0,")]
    assert len(sub_lines) == len(cues)


def test_sanitize_strips_ass_injection():
    assert _sanitize("{\\b1}x") == "(\\b1)x"
    assert _sanitize("a\nb") == "a\\Nb"
