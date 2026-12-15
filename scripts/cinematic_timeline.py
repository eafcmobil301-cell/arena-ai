#!/usr/bin/env python3
"""Timeline builder for the VANGAR 2.5D cinematic cut.

The 2.5D cut is an honest, clearly-labelled alternative deliverable: a
cinematic *motion* piece built from AI-generated key plates with real camera
moves (push-in / pull-out / pan / tilt + handheld micro-shake), film grain,
letterbox and graded contrast.  It is **not** Text-to-Video footage and it is
never advertised as such.

Timeline rules
--------------
* every scene owns one narration cue (the oath scene owns two);
* scene length = max(needed-for-narration, shots * MIN_SHOT_SEC);
* a single cue is centred inside its scene, so the cut breathes;
* when a scene has one cue per shot, each cue is centred inside its own shot.
"""

from __future__ import annotations

import json
import math
import subprocess
from pathlib import Path

FPS = 24
WIDTH = 1920
HEIGHT = 1080
LETTERBOX_H = 817          # 1920 / 2.35 => 2.35:1 cinematic frame
FRAME_Y = (HEIGHT - LETTERBOX_H) // 2

MIN_SHOT_SEC = 9.0
LEAD_IN_SEC = 1.4
TAIL_SEC = 2.2
CUE_GAP_SEC = 0.9

ROOT = Path(__file__).resolve().parent.parent
FRAMES = ROOT / "assets" / "frames"
VOICE_DIR = ROOT / "output" / "audio" / "voice"
TIMELINE_JSON = ROOT / "state" / "cinematic_timeline.json"


def _ffprobe_duration(path: Path) -> float:
    import imageio_ffmpeg

    exe = imageio_ffmpeg.get_ffmpeg_exe()
    out = subprocess.run([exe, "-hide_banner", "-i", str(path)], capture_output=True, text=True).stderr
    for line in out.splitlines():
        if "Duration:" in line:
            stamp = line.split("Duration:")[1].split(",")[0].strip()
            h, m, s = stamp.split(":")
            return int(h) * 3600 + int(m) * 60 + float(s)
    raise RuntimeError(f"cannot probe duration of {path}")


CUES = {
    "C01": "به نام خداوند جان و خرد، کزین برتر اندیشه برنگذرد.",
    "C02": "آنگاه که جهان هنوز جوان بود، کیومرث بر فراز کوهساران برآمد؛ نخستین شاه و نگهبان مردمان.",
    "C03": "در کنار او، سیامک، فرزند دلیرش، پاسدار مردمان شد. و سیامک سوگند خورد: تا جان در تن دارم، از مردمان پاسداری می‌کنم.",
    "C04": "اما در تاریکی، دیوی سیاه در کمین بود؛ دشمنی که آرامش جهان نوپا را برنمی‌تابید.",
    "C05": "شبانگاه، کیومرث به پسر گفت: فرزندم، خرد را پیشاپیش شمشیرت بگذار. و سیامک پاسخ داد: برای آرامش مردم بازمی‌گردم.",
    "C06": "در برابر دیو سیاه، سیامک بی‌هراس ایستاد. نبردی سهمگین درگرفت…",
    "C07": "اما سرنوشت، سخت‌تر از بازوی پهلوان بود. سیامک به دست دیو سیاه جان باخت و اندوه بر جهان نشست.",
    "C08": "هوشنگ، نوهٔ کیومرث، شمشیر پدر را برداشت و گفت: خون پدر بی‌پاسخ نمی‌ماند.",
    "C09": "و بدین‌سان، هوشنگ برای خون‌خواهی سیامک برخاست.",
}

# scene -> (title_fa, grade, shots[(id, move, transition_out)], cues)
SCENES: list[dict] = [
    {
        "id": "SC1",
        "title_fa": "سپیده‌دم جهان",
        "grade": "dawn",
        "cues": ["C01"],
        "shots": [("S01_01", "aerial_push", "fade")],
    },
    {
        "id": "SC2",
        "title_fa": "نخستین شاه",
        "grade": "dawn",
        "cues": ["C02"],
        "shots": [("S02_01", "push_in", "cut"), ("S02_02", "push_in", "fade")],
    },
    {
        "id": "SC3",
        "title_fa": "پدر و پسر",
        "grade": "dawn",
        "cues": ["C03"],
        "shots": [("S03_01", "pan_right", "cut"), ("S03_02", "track_left", "fade")],
    },
    {
        "id": "SC4",
        "title_fa": "سایهٔ دیو سیاه",
        "grade": "cold_forest",
        "cues": ["C04"],
        "shots": [("S04_01", "push_in", "cut"), ("S04_02", "pull_out", "fade")],
    },
    {
        "id": "SC5",
        "title_fa": "انتخاب سیامک",
        "grade": "hearth",
        "cues": ["C05"],
        "shots": [("S05_01", "push_in", "cut"), ("S05_02", "tilt_up", "fade")],
    },
    {
        "id": "SC6",
        "title_fa": "نبرد نخست",
        "grade": "battle",
        "cues": ["C06"],
        "shots": [
            ("S06_01", "track_left", "cut"),
            ("S06_02", "push_in", "cut"),
            ("S06_03", "pull_out", "fade"),
        ],
    },
    {
        "id": "SC7",
        "title_fa": "سوگ",
        "grade": "grief",
        "cues": ["C07"],
        "shots": [("S07_01", "pull_out", "cut"), ("S07_02", "push_in", "fade")],
    },
    {
        "id": "SC8",
        "title_fa": "سوگند هوشنگ",
        "grade": "oath",
        "cues": ["C08", "C09"],
        "shots": [("S08_01", "push_in", "cut"), ("S08_02", "orbit_right", "fade")],
    },
]

ENDCARD = {"id": "S09_ENDCARD", "move": "push_in", "duration_sec": 8.5, "transition_out": "fade_black"}


def _round_frame(sec: float) -> float:
    return round(sec * FPS) / FPS


def build_timeline() -> dict:
    cue_durations: dict[str, float] = {}
    missing: list[str] = []
    for cue in CUES:
        path = VOICE_DIR / f"{cue}.mp3"
        if path.exists():
            cue_durations[cue] = _ffprobe_duration(path)
        else:
            cue_durations[cue] = 4.0
            missing.append(cue)

    scenes_out: list[dict] = []
    shots_out: list[dict] = []
    cues_out: list[dict] = []
    cursor = 0.0

    for scene in SCENES:
        cue_ids = scene["cues"]
        narrated = sum(cue_durations[c] for c in cue_ids)
        needed = LEAD_IN_SEC + narrated + CUE_GAP_SEC * (len(cue_ids) - 1) + TAIL_SEC
        scene_dur = max(needed, MIN_SHOT_SEC * len(scene["shots"]))
        scene_dur = _round_frame(scene_dur)
        shot_dur = _round_frame(scene_dur / len(scene["shots"]))
        scene_dur = _round_frame(shot_dur * len(scene["shots"]))

        scene_start = cursor
        for idx, (shot_id, move, transition) in enumerate(scene["shots"]):
            start = _round_frame(scene_start + idx * shot_dur)
            end = _round_frame(start + shot_dur)
            shots_out.append(
                {
                    "id": shot_id,
                    "scene": scene["id"],
                    "title_fa": scene["title_fa"],
                    "grade": scene["grade"],
                    "move": move,
                    "transition_out": transition,
                    "image": str(FRAMES / f"{shot_id}.jpg"),
                    "start_sec": start,
                    "end_sec": end,
                    "duration_sec": _round_frame(end - start),
                    "start_frame": int(round(start * FPS)),
                    "frame_count": int(round((end - start) * FPS)),
                }
            )

        if len(cue_ids) == len(scene["shots"]) and len(cue_ids) > 1:
            for cue_id, shot in zip(cue_ids, shots_out[-len(cue_ids):]):
                dur = cue_durations[cue_id]
                start = _round_frame(shot["start_sec"] + max(0.0, (shot["duration_sec"] - dur) / 2))
                cues_out.append(
                    {
                        "id": cue_id,
                        "text_fa": CUES[cue_id],
                        "start_sec": start,
                        "end_sec": _round_frame(start + dur),
                        "duration_sec": round(dur, 3),
                        "audio": str(VOICE_DIR / f"{cue_id}.mp3"),
                    }
                )
        else:
            block_start = scene_start + (scene_dur - narrated - CUE_GAP_SEC * (len(cue_ids) - 1)) / 2
            offset = block_start
            for cue_id in cue_ids:
                dur = cue_durations[cue_id]
                cues_out.append(
                    {
                        "id": cue_id,
                        "text_fa": CUES[cue_id],
                        "start_sec": _round_frame(offset),
                        "end_sec": _round_frame(offset + dur),
                        "duration_sec": round(dur, 3),
                        "audio": str(VOICE_DIR / f"{cue_id}.mp3"),
                    }
                )
                offset += dur + CUE_GAP_SEC

        scenes_out.append(
            {
                "id": scene["id"],
                "title_fa": scene["title_fa"],
                "grade": scene["grade"],
                "start_sec": _round_frame(scene_start),
                "end_sec": _round_frame(scene_start + scene_dur),
                "duration_sec": round(scene_dur, 3),
            }
        )
        cursor = _round_frame(scene_start + scene_dur)

    end_start = cursor
    shots_out.append(
        {
            "id": ENDCARD["id"],
            "scene": "SC9",
            "title_fa": "پایان قسمت اول",
            "grade": "endcard",
            "move": ENDCARD["move"],
            "transition_out": ENDCARD["transition_out"],
            "image": str(FRAMES / f"{ENDCARD['id']}.jpg"),
            "start_sec": end_start,
            "end_sec": _round_frame(end_start + ENDCARD["duration_sec"]),
            "duration_sec": ENDCARD["duration_sec"],
            "start_frame": int(round(end_start * FPS)),
            "frame_count": int(round(ENDCARD["duration_sec"] * FPS)),
        }
    )
    scenes_out.append(
        {
            "id": "SC9",
            "title_fa": "کارت پایانی",
            "grade": "endcard",
            "start_sec": end_start,
            "end_sec": _round_frame(end_start + ENDCARD["duration_sec"]),
            "duration_sec": ENDCARD["duration_sec"],
        }
    )
    total = shots_out[-1]["end_sec"]

    # crossfade overlaps: 0.75s for fades, 0.12s (near-cut) for cuts
    overlap_total = 0.0
    for shot in shots_out:
        overlap_total += 0.75 if shot["transition_out"].startswith("fade") else 0.12

    timeline = {
        "fps": FPS,
        "width": WIDTH,
        "height": HEIGHT,
        "letterbox_height": LETTERBOX_H,
        "frame_y": FRAME_Y,
        "total_duration_sec": round(total, 3),
        "render_duration_sec": round(total - overlap_total, 3),
        "scenes": scenes_out,
        "shots": shots_out,
        "cues": cues_out,
        "missing_narration": missing,
        "missing_images": [s["id"] for s in shots_out if not Path(s["image"]).exists()],
    }
    return timeline


def write_timeline(timeline: dict | None = None) -> dict:
    timeline = timeline or build_timeline()
    TIMELINE_JSON.parent.mkdir(parents=True, exist_ok=True)
    TIMELINE_JSON.write_text(json.dumps(timeline, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return timeline


if __name__ == "__main__":
    tl = write_timeline()
    print(f"total {tl['total_duration_sec']:.1f}s  render {tl['render_duration_sec']:.1f}s  shots {len(tl['shots'])}")
    for sc in tl["scenes"]:
        print(f"  {sc['id']} {sc['start_sec']:>7.2f} - {sc['end_sec']:>7.2f}  {sc['title_fa']}")
    if tl["missing_images"]:
        print("missing images:", ", ".join(tl["missing_images"]))
    if tl["missing_narration"]:
        print("missing narration:", ", ".join(tl["missing_narration"]))
