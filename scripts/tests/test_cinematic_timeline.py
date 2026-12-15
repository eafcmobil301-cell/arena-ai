#!/usr/bin/env python3
"""Sanity checks for the 2.5D cinematic timeline (no ffmpeg render required)."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from cinematic_timeline import MIN_SHOT_SEC, build_timeline  # noqa: E402


def test_timeline_shape() -> None:
    tl = build_timeline()
    assert 120.0 <= tl["total_duration_sec"] <= 180.0, tl["total_duration_sec"]
    assert len(tl["shots"]) == 17
    assert len(tl["scenes"]) == 9
    assert len(tl["cues"]) == 9


def test_shots_are_contiguous_and_long_enough() -> None:
    tl = build_timeline()
    shots = tl["shots"]
    for a, b in zip(shots, shots[1:]):
        assert abs(a["end_sec"] - b["start_sec"]) < 1e-6, (a["id"], b["id"])
    for shot in shots:
        if shot["id"].endswith("ENDCARD"):
            assert shot["duration_sec"] >= 6.0, shot
            continue
        assert shot["duration_sec"] >= MIN_SHOT_SEC - 1e-6, shot
        assert shot["frame_count"] == round(shot["duration_sec"] * tl["fps"])


def test_cues_stay_inside_the_film_and_do_not_overlap() -> None:
    tl = build_timeline()
    cues = tl["cues"]
    for cue in cues:
        assert cue["start_sec"] >= 0.0
        assert cue["end_sec"] <= tl["total_duration_sec"] + 1e-6
    for a, b in zip(cues, cues[1:]):
        assert a["end_sec"] <= b["start_sec"] + 1e-6, (a["id"], b["id"])


def test_narration_sits_inside_its_own_scene() -> None:
    tl = build_timeline()
    scene_of = {}
    for scene in tl["scenes"]:
        for shot in tl["shots"]:
            if shot["scene"] == scene["id"]:
                scene_of.setdefault(scene["id"], scene)
    cue_scene = {
        "C01": "SC1",
        "C02": "SC2",
        "C03": "SC3",
        "C04": "SC4",
        "C05": "SC5",
        "C06": "SC6",
        "C07": "SC7",
        "C08": "SC8",
        "C09": "SC8",
    }
    for cue in tl["cues"]:
        scene = scene_of[cue_scene[cue["id"]]]
        assert scene["start_sec"] - 1e-6 <= cue["start_sec"] <= scene["end_sec"] + 1e-6, cue
        assert scene["start_sec"] - 1e-6 <= cue["end_sec"] <= scene["end_sec"] + 1e-6, cue
