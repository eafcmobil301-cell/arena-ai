"""Unit and integration tests for the VANGAR Shahnameh Episode 1 pipeline."""

from __future__ import annotations

import json
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent.parent
SCRIPTS_DIR = ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import assemble_film
import build_score
import build_screenplay_and_shotlist as bss
import common
import generate_shots
import render_branding


def test_shotlist_and_prompts_integrity() -> None:
    sl = bss.build_shotlist(preserve_existing=False)
    shots = sl["shots"]
    assert len(shots) == 16
    assert sl["planned_story_duration_sec"] == pytest.approx(82.0)
    assert sl["planned_total_duration_sec"] == pytest.approx(88.0)
    assert 75.0 <= sl["planned_total_duration_sec"] <= 90.0

    # Verify strict prompt hygiene: no static image phrases, no logo requests
    forbidden = ("film still", "static image", "slideshow", "vangar logo", "draw text")
    seen_ids = set()
    cursor = 0.0
    for s in shots:
        assert s["id"] not in seen_ids
        seen_ids.add(s["id"])
        assert s["start_sec"] == pytest.approx(cursor)
        assert s["end_sec"] - s["start_sec"] == pytest.approx(s["target_duration_sec"])
        cursor = s["end_sec"]
        low = s["prompt"].lower()
        for phrase in forbidden:
            assert phrase not in low, f"Forbidden phrase '{phrase}' in {s['id']}"
        assert "zero text or logos" in low
        assert s["seed"] >= 100000
    assert cursor == pytest.approx(82.0)


def test_redact_secrets(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("HF_TOKEN", "hf_SuperSecretTestValue12345")
    sample = "Failed calling with hf_SuperSecretTestValue12345 and Bearer abcdefghijklmnop1234 and ghp_ABCDEFGH1234567890"
    cleaned = common.redact_secrets(sample)
    assert "SuperSecretTestValue" not in cleaned
    assert "ghp_ABCDEFGH" not in cleaned
    assert "abcdefghijklmnop" not in cleaned
    assert "REDACTED" in cleaned


def test_quota_detection_and_reset_parsing() -> None:
    msg = "You have exceeded your free GPU quota (120s requested vs. 30s left). Try again in 14:22:10."
    assert generate_shots.is_quota_error(msg) is True
    hint, resume_iso = generate_shots.parse_quota_reset_utc(msg)
    assert hint == "try again in 14:22:10"
    assert resume_iso is not None
    assert generate_shots.is_quota_error("Connection reset by peer") is False


def test_generate_shots_skips_succeeded_and_fails_fast_on_quota(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    clips_dir = tmp_path / "clips"
    clips_dir.mkdir()
    existing_clip = clips_dir / "S01_01.mp4"
    existing_clip.write_bytes(b"real-video-bytes-placeholder")
    sha = common.sha256_file(existing_clip)

    sl_path = tmp_path / "shotlist.json"
    sl = bss.build_shotlist(preserve_existing=False)
    sl["shots"] = sl["shots"][:3]
    sl["shots"][0]["status"] = "succeeded"
    sl["shots"][0]["clip_file"] = str(existing_clip)
    sl["shots"][0]["clip_sha256"] = sha
    common.save_json(sl_path, sl)

    monkeypatch.setattr(generate_shots, "SHOTLIST_PATH", sl_path)
    monkeypatch.setattr(generate_shots, "CLIPS_DIR", clips_dir)
    monkeypatch.setattr(
        generate_shots,
        "probe_space_status",
        lambda sid: {"id": sid, "stage": "RUNNING", "hardware": "zero-a10g", "reachable": True},
    )

    calls: list[str] = []

    class FakeClient:
        def __init__(self, sid: str):
            self.sid = sid

        def view_api(self, **kwargs):
            return {
                "named_endpoints": {
                    "/text_to_video": {
                        "parameters": [{"parameter_name": "prompt", "type": "str"}],
                        "returns": [{"label": "video"}],
                    }
                }
            }

        def predict(self, *args, **kwargs):
            calls.append(self.sid)
            raise RuntimeError("You have exceeded your GPU quota. Try again in 08:15:00.")

    monkeypatch.setattr(generate_shots, "make_gradio_client", lambda sid, tok: FakeClient(sid))
    res = generate_shots.generate_missing_shots()
    # Fail fast: only ONE call attempted across ALL Spaces when quota hit!
    assert len(calls) == 1
    assert res["verified_existing"] == 1
    assert res["pending_count"] == 2
    assert res["quota_reset_hint"] == "try again in 08:15:00"
    updated = common.load_json(sl_path)
    assert updated["shots"][0]["status"] == "succeeded"  # preserved!
    assert updated["shots"][1]["status"] == "blocked_quota"
    assert updated["shots"][2]["status"] == "pending"


def test_srt_contains_persian_rtl_and_valid_timestamps(tmp_path: Path) -> None:
    srt = tmp_path / "test.srt"
    bss.write_srt(bss.AUDIO_CUES, srt)
    content = srt.read_text(encoding="utf-8")
    assert "کیومرث" in content
    assert "سیامک" in content
    assert "هوشنگ" in content
    assert "\u202b" in content
    assert "00:00:00,900 --> 00:00:06,400" in content
    assert content.count("-->") == len(bss.AUDIO_CUES)


def test_score_synthesis_valid_and_no_clipping(tmp_path: Path) -> None:
    out_wav = tmp_path / "score_test.wav"
    build_score.synthesize_score(duration_sec=10.0, out_wav=out_wav)
    assert out_wav.exists()
    with wave.open(str(out_wav), "rb") as wf:
        assert wf.getnchannels() == 2
        assert wf.getframerate() == 48000
        frames = wf.getnframes()
        assert frames == 480000
        data = np.frombuffer(wf.readframes(frames), dtype="<i2").astype(np.float32) / 32767.0
    assert float(np.max(np.abs(data))) < 0.99
    assert float(np.sqrt(np.mean(data ** 2))) > 0.01


def test_branding_and_logo_preservation(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(render_branding, "BRANDING_DIR", tmp_path)
    # Missing original asset -> reported honestly
    opening = render_branding.render_opening_title_overlay(width=640, height=360, out_path=tmp_path / "open.png")
    corner, info = render_branding.render_corner_mark_overlay(width=640, height=360, out_path=tmp_path / "corner.png")
    assert opening.exists() and corner.exists()
    assert info["status"] in ("missing_original_asset", "original_found")

    # Test logo aspect ratio preservation when an original file exists
    fake_logo = tmp_path / "vangar_profile_logo.png"
    Image.new("RGBA", (400, 200), (212, 164, 74, 255)).save(fake_logo)
    monkeypatch.setattr(render_branding, "ORIGINAL_LOGO_PATH", fake_logo)
    monkeypatch.setattr(common, "ORIGINAL_LOGO_PATH", fake_logo)
    resized, rinfo = render_branding._load_logo_rgba(120, 120)
    assert rinfo["status"] == "original_found"
    assert resized is not None
    assert resized.size == (120, 60)  # exact 2:1 aspect preserved!


def test_strict_gate_rejects_incomplete_and_static_clips(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    sl_path = tmp_path / "shotlist.json"
    sl = bss.build_shotlist(preserve_existing=False)
    common.save_json(sl_path, sl)
    monkeypatch.setattr(assemble_film, "SHOTLIST_PATH", sl_path)
    res = assemble_film.assemble_episode(out_mp4=tmp_path / "final.mp4")
    assert res["assembled"] is False
    assert not (tmp_path / "final.mp4").exists()

    # Static clip must fail check_clip_has_motion
    ffmpeg = common.get_ffmpeg_exe()
    static_mp4 = tmp_path / "static.mp4"
    subprocess.run(
        [
            ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
            "-f", "lavfi", "-i", "color=c=#334455:s=320x180:d=2.0:r=12",
            "-c:v", "libx264", "-pix_fmt", "yuv420p", str(static_mp4),
        ],
        check=True,
    )
    motion = common.check_clip_has_motion(static_mp4)
    assert motion["ok"] is False
    assert motion["reason"] == "static_or_frozen_frames"


def test_libass_persian_rtl_renders_clean_frame(tmp_path: Path) -> None:
    ffmpeg = common.get_ffmpeg_exe()
    ass_path = tmp_path / "fa.ass"
    assemble_film.build_ass_subtitles(bss.AUDIO_CUES[:1], ass_path, width=1280, height=720)
    out_png = tmp_path / "sub_check.png"
    esc_ass = assemble_film._escape_ffmpeg_path(ass_path)
    esc_fonts = assemble_film._escape_ffmpeg_path(common.FONTS_DIR)
    subprocess.run(
        [
            ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
            "-f", "lavfi", "-i", "color=c=#141820:s=1280x720:d=3.0:r=24",
            "-ss", "1.5", "-frames:v", "1",
            "-vf", f"ass='{esc_ass}':fontsdir='{esc_fonts}'",
            str(out_png),
        ],
        check=True,
    )
    assert out_png.exists()
    arr = np.asarray(Image.open(out_png).convert("RGB"))
    # Subtitle text should introduce bright pixels near bottom center
    bottom_band = arr[540:700, 200:1080]
    assert float(bottom_band.max()) > 180.0
