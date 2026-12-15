#!/usr/bin/env python3
"""Render the VANGAR 2.5D cinematic cut.

Pipeline
--------
1. build / refresh the timeline (``cinematic_timeline.py``)
2. render one moving shot per key plate (cached in ``output/tmp/shots``)
   - smooth zoompan push-in / pull-out / pan / tilt / orbit,
     handheld micro-shake, film grain, vignette, per-scene grade
3. cross-dissolve and hard-cut the shots together (``xfade``)
4. build a Persian ASS subtitle file + opening titles + end card
5. build the royalty-free score, mix narration over it, loudness-normalise
6. burn subtitles, add the 2.35:1 letterbox, mux and encode the deliverable

This is an honest 2.5D cinematic *motion* cut built from AI key plates.  It is
not Text-to-Video footage and the report says so explicitly.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from cinematic_timeline import (  # noqa: E402
    FPS,
    FRAME_Y,
    HEIGHT,
    LETTERBOX_H,
    TIMELINE_JSON,
    WIDTH,
    build_timeline,
)

import imageio_ffmpeg  # noqa: E402

try:  # libass in the static ffmpeg build has no fribidi/harfbuzz, so pre-shape here
    import arabic_reshaper  # type: ignore
    from bidi.algorithm import get_display  # type: ignore

    _RESHAPER = arabic_reshaper.ArabicReshaper(
        configuration={"delete_harakat": False, "support_ligatures": True, "use_unshaped_instead_of_isolated": True}
    )
except Exception:  # pragma: no cover - fallback keeps the pipeline alive
    arabic_reshaper = None  # type: ignore
    get_display = None  # type: ignore
    _RESHAPER = None


def fa(text: str) -> str:
    """Return presentation-form + visual-order Persian text for libass."""
    if _RESHAPER is None or get_display is None:
        return text
    return get_display(_RESHAPER.reshape(text))

ROOT = Path(__file__).resolve().parent.parent
SHOT_DIR = ROOT / "output" / "tmp" / "shots"
AUDIO_DIR = ROOT / "output" / "audio"
SUBS = ROOT / "output" / "VANGAR_Shahnameh_E01_2_5D.ass"
SUBS_SRT = ROOT / "output" / "VANGAR_Shahnameh_E01_2_5D.srt"
MASTER = ROOT / "output" / "tmp" / "master_video.mp4"
FINAL = ROOT / "output" / "VANGAR_Shahnameh_E01_2_5D_1080p.mp4"
PLAN_JSON = ROOT / "state" / "cinematic_render_plan.json"
FONTS = ROOT / "assets" / "fonts"
FRAMES = ROOT / "assets" / "frames"

FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
PIPELINE_VERSION = "cinematic-2.5d-v3"

GRADES = {
    "dawn": "eq=contrast=1.09:saturation=1.07:brightness=0.008,colorbalance=rs=0.035:gs=0.012:bs=-0.030",
    "cold_forest": "eq=contrast=1.13:saturation=0.80:brightness=-0.018,colorbalance=rs=-0.035:bs=0.075",
    "hearth": "eq=contrast=1.06:saturation=1.10:brightness=0.006,colorbalance=rs=0.055:gs=0.010:bm=-0.045",
    "battle": "eq=contrast=1.17:saturation=0.88:brightness=-0.004,colorbalance=rs=0.045:bs=-0.055",
    "grief": "eq=contrast=1.05:saturation=0.58:brightness=-0.030,colorbalance=bs=0.055:gs=0.008",
    "oath": "eq=contrast=1.11:saturation=0.94:brightness=0.004,colorbalance=rs=0.045:bs=0.030",
    "endcard": "eq=contrast=1.04:saturation=0.65:brightness=-0.010",
}

# zoompan expressions: (z, x, y) with N = last frame index
MOVES = {
    "push_in": ("1.030+0.100*on/{N}", "iw/2-(iw/zoom/2)", "ih/2-(ih/zoom/2)"),
    "pull_out": ("1.160-0.110*on/{N}", "iw/2-(iw/zoom/2)", "ih/2-(ih/zoom/2)"),
    "pan_right": ("1.150", "(iw-iw/zoom)*(0.12+0.76*on/{N})", "ih/2-(ih/zoom/2)"),
    "track_left": ("1.150", "(iw-iw/zoom)*(0.88-0.76*on/{N})", "ih/2-(ih/zoom/2)"),
    "tilt_up": ("1.140", "iw/2-(iw/zoom/2)", "(ih-ih/zoom)*(0.85-0.62*on/{N})"),
    "orbit_right": ("1.045+0.105*on/{N}", "(iw-iw/zoom)*(0.28+0.44*on/{N})", "ih/2-(ih/zoom/2)"),
    "aerial_push": ("1.020+0.130*on/{N}", "iw/2-(iw/zoom/2)", "(ih-ih/zoom)*(0.55-0.20*on/{N})"),
}


def run(cmd: list[str], label: str) -> None:
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        sys.stderr.write(f"[{label}] ffmpeg failed\n{proc.stderr[-4000:]}\n")
        raise SystemExit(1)


def probe_duration(path: Path) -> float:
    out = subprocess.run([FFMPEG, "-hide_banner", "-i", str(path)], capture_output=True, text=True).stderr
    for line in out.splitlines():
        if "Duration:" in line:
            h, m, s = line.split("Duration:")[1].split(",")[0].strip().split(":")
            return int(h) * 3600 + int(m) * 60 + float(s)
    return 0.0


def ensure_support_frames() -> None:
    """Create the end card plate if it does not exist (pure ffmpeg, no text)."""
    FRAMES.mkdir(parents=True, exist_ok=True)
    card = FRAMES / "S09_ENDCARD.jpg"
    if card.exists():
        return
    src = (
        "gradients=s=1376x768:c0=0x2a2118:c1=0x03040a:x0=900:y0=260:x1=140:y1=820:"
        "nb_colors=2:type=radial:duration=1:speed=0.0"
    )
    filt = "eq=contrast=1.06:brightness=0.02:saturation=0.55,colorbalance=rs=0.06:bs=-0.05,noise=alls=7:allf=t,format=yuv420p,setparams=range=tv"
    run([FFMPEG, "-y", "-hide_banner", "-f", "lavfi", "-i", src, "-vf", filt, "-frames:v", "1", str(card)], "endcard")


def render_shot(shot: dict) -> Path:
    out = SHOT_DIR / f"{shot['id']}.mp4"
    image = Path(shot["image"])
    if not image.exists():
        raise SystemExit(f"missing key plate: {image}")

    n = max(2, shot["frame_count"])
    dur = shot["duration_sec"]
    z, x, y = MOVES.get(shot["move"], MOVES["push_in"])
    z = z.format(N=n - 1)
    x = x.format(N=n - 1)
    y = y.format(N=n - 1)

    key = hashlib.sha256(
        json.dumps(
            [PIPELINE_VERSION, str(image), image.stat().st_mtime, dur, n, shot["move"], shot["grade"], z, x, y],
            ensure_ascii=False,
        ).encode()
    ).hexdigest()[:16]
    stamp = out.with_suffix(".key")
    if out.exists() and stamp.exists() and stamp.read_text().strip() == key:
        return out

    # micro handheld shake after the seamless camera move
    shake_x = "48+9*sin(t*0.83)+4*sin(t*2.11)"
    shake_y = "48+7*sin(t*1.07)+3*sin(t*2.63)"

    vf = ",".join(
        [
            f"scale={WIDTH * 2}:{HEIGHT * 2}:flags=lanczos:force_original_aspect_ratio=increase",
            f"crop={WIDTH * 2}:{HEIGHT * 2}",
            "setsar=1",
            f"zoompan=z='{z}':x='{x}':y='{y}':d={n}:s={WIDTH + 96}x{LETTERBOX_H + 96}:fps={FPS}",
            f"crop={WIDTH}:{LETTERBOX_H}:x='{shake_x}':y='{shake_y}'",
            "unsharp=5:5:0.55:5:5:0.0",
            GRADES.get(shot["grade"], GRADES["dawn"]),
            "vignette=PI/4.6",
            "noise=alls=6:allf=t+u",
            "format=yuv420p",
            "setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709",
        ]
    )

    SHOT_DIR.mkdir(parents=True, exist_ok=True)
    run(
        [
            FFMPEG,
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-loop",
            "1",
            "-framerate",
            str(FPS),
            "-t",
            f"{dur + 0.5:.3f}",
            "-i",
            str(image),
            "-vf",
            vf,
            "-frames:v",
            str(n),
            "-an",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "18",
            "-pix_fmt",
            "yuv420p",
            str(out),
        ],
        f"shot {shot['id']}",
    )
    stamp.write_text(key)
    return out


def concat_shots(shots: list[dict], clips: list[Path]) -> tuple[Path, list[float]]:
    """Cross-dissolve the shots and return the render-time start of every shot."""
    overlaps: list[float] = []
    starts = [0.0]
    for i in range(len(shots) - 1):
        overlap = 0.75 if shots[i]["transition_out"].startswith("fade") else 0.12
        overlaps.append(overlap)
        starts.append(starts[-1] + shots[i]["duration_sec"] - overlap)

    cmd = [FFMPEG, "-y", "-hide_banner", "-loglevel", "error"]
    for clip in clips:
        cmd += ["-i", str(clip)]
    total = starts[-1] + shots[-1]["duration_sec"]
    graph: list[str] = []
    for i, overlap in enumerate(overlaps):
        transition = "fade" if shots[i]["transition_out"].startswith("fade") else "fadeblack"
        if overlap <= 0.13:
            transition = "fade"
        src = "[0:v]" if i == 0 else f"[v{i}]"
        graph.append(
            f"{src}[{i + 1}:v]xfade=transition={transition}:duration={overlap:.3f}:"
            f"offset={starts[i + 1]:.3f}[v{i + 1}]"
        )
    last = f"[v{len(overlaps)}]"
    graph.append(f"{last}fade=t=in:st=0:d=1.4,fade=t=out:st={max(0.0, total - 1.9):.3f}:d=1.9,format=yuv420p[vout]")
    run(cmd + ["-filter_complex", ";".join(graph), "-map", "[vout]", "-r", str(FPS), "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", str(MASTER)], "concat")
    return MASTER, starts


def ts_ass(sec: float) -> str:
    sec = max(0.0, sec)
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = sec % 60
    return f"{h:d}:{m:02d}:{s:05.2f}"


def ts_srt(sec: float) -> str:
    sec = max(0.0, sec)
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = int(sec % 60)
    ms = int(round((sec - int(sec)) * 1000))
    if ms == 1000:
        ms = 0
        s += 1
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


ASS_HEADER = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {WIDTH}
PlayResY: {HEIGHT}
WrapStyle: 2
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Sub,Vazirmatn Medium,44,&H00F5F5F5,&H000000FF,&H00101010,&H96000000,0,0,0,0,100,100,0.4,0,1,2.8,1.4,2,140,140,52,1
Style: SubDim,Vazirmatn,40,&H00C6D2D9,&H000000FF,&H00101010,&H96000000,0,0,0,0,100,100,0.3,0,1,2.6,1.2,2,140,140,52,1
Style: Brand,Vazirmatn,34,&H006AB3D9,&H000000FF,&H00101010,&H96000000,-1,0,0,0,100,100,7,0,1,1.6,0.8,5,0,0,0,1
Style: TitleMain,Vazirmatn Black,104,&H00D6EDF7,&H000000FF,&H00101010,&H96000000,0,0,0,0,100,100,1.5,0,1,3.4,2.4,5,0,0,0,1
Style: TitleSub,Vazirmatn SemiBold,52,&H00C2DCE8,&H000000FF,&H00101010,&H96000000,0,0,0,0,100,100,0.8,0,1,2.4,1.6,5,0,0,0,1
Style: EndBig,Vazirmatn Black,88,&H00D6EDF7,&H000000FF,&H00101010,&H96000000,0,0,0,0,100,100,1.2,0,1,3.2,2.2,5,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""


def build_subs(plan: dict) -> None:
    events: list[str] = []
    cx = WIDTH // 2
    # opening signature over the first shot
    events.append(
        f"Dialogue: 0,{ts_ass(1.1)},{ts_ass(6.6)},Brand,,0,0,0,,"
        + "{\\an5\\fad(700,700)\\pos(%d,%d)}V A N G A R   O R I G I N A L" % (cx, int(HEIGHT * 0.17))
    )
    events.append(
        f"Dialogue: 0,{ts_ass(1.6)},{ts_ass(7.0)},TitleMain,,0,0,0,,"
        + "{\\an5\\fad(900,800)\\pos(%d,%d)}" % (cx, int(HEIGHT * 0.29))
        + fa('شاهنامه | قسمت اول')
    )
    events.append(
        f"Dialogue: 0,{ts_ass(2.2)},{ts_ass(7.4)},TitleSub,,0,0,0,,"
        + "{\\an5\\fad(900,800)\\pos(%d,%d)}" % (cx, int(HEIGHT * 0.385))
        + fa('کیومرث، نخستین شاه')
    )
    for cue in plan["cues"]:
        start = cue["final_start_sec"] - 0.25
        end = cue["final_end_sec"] + 0.35
        style = "SubDim" if cue["id"] in {"C08", "C09"} else "Sub"
        events.append(f"Dialogue: 0,{ts_ass(start)},{ts_ass(end)},{style},,0,0,0,,{fa(cue['text_fa'])}")

    end_scene = plan["scenes"][-1]
    es = end_scene["final_start_sec"] + 1.4
    events.append(
        f"Dialogue: 0,{ts_ass(es)},{ts_ass(es + 5.2)},EndBig,,0,0,0,,{{\\fad(900,700)}}" + fa('ادامه دارد…')
    )
    events.append(
        f"Dialogue: 0,{ts_ass(es + 1.9)},{ts_ass(es + 5.6)},TitleSub,,0,0,0,,{{\\fad(900,700)}}"
        + fa('قسمت دوم: خیزش هوشنگ')
    )
    events.append(
        f"Dialogue: 0,{ts_ass(end_scene['final_end_sec'] - 3.4)},{ts_ass(end_scene['final_end_sec'] - 0.3)},Brand,,0,0,0,,"
        + "{\\fad(600,600)}VANGAR ORIGINAL — 1080p24"
    )
    SUBS.write_text(ASS_HEADER + "\n".join(events) + "\n", encoding="utf-8")

    srt: list[str] = []
    for i, cue in enumerate(plan["cues"], start=1):
        srt.append(
            f"{i}\n{ts_srt(cue['final_start_sec'])} --> {ts_srt(cue['final_end_sec'])}\n\u202b{cue['text_fa']}\u202c\n"
        )
    SUBS_SRT.write_text("\n".join(srt), encoding="utf-8")


def build_audio(plan: dict) -> Path:
    score = AUDIO_DIR / "cinematic_score.wav"
    mix = AUDIO_DIR / "cinematic_mix.m4a"
    subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "build_cinematic_score.py"), "--plan", str(PLAN_JSON), "--out", str(score)],
        check=True,
    )

    cmd = [FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(score)]
    for cue in plan["cues"]:
        cmd += ["-i", cue["audio"]]

    graphs: list[str] = []
    mix_inputs = ["[0:a]"]
    for idx, cue in enumerate(plan["cues"], start=1):
        delay = int(round(cue["final_start_sec"] * 1000))
        graphs.append(
            f"[{idx}:a]aresample=48000,aformat=channel_layouts=stereo,"
            f"highpass=f=88,acompressor=threshold=-19dB:ratio=3:attack=6:release=200,"
            f"volume=1.22,aecho=0.82:0.68:55:0.11,"
            f"adelay={delay}|{delay},apad[vx{idx}]"
        )
        mix_inputs.append(f"[vx{idx}]")

    total = plan["total_duration_sec"]
    graphs.append(
        "".join(mix_inputs)
        + f"amix=inputs={len(mix_inputs)}:normalize=0:duration=longest,"
        + f"atrim=0:{total:.3f},asetpts=N/SR/TB,"
        + "loudnorm=I=-15:TP=-1.5:LRA=11,aresample=48000,"
        + f"afade=t=in:st=0:d=0.8,afade=t=out:st={max(0.0, total - 2.2):.3f}:d=2.2[aout]"
    )
    cmd += ["-filter_complex", ";".join(graphs), "-map", "[aout]", "-c:a", "aac", "-b:a", "256k", str(mix)]
    run(cmd, "audio mix")
    return mix


def encode_final(master: Path, mix: Path) -> Path:
    vf = f"pad={WIDTH}:{HEIGHT}:0:{FRAME_Y}:black,subtitles={SUBS.as_posix()}:fontsdir={FONTS.as_posix()}"
    run(
        [
            FFMPEG,
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(master),
            "-i",
            str(mix),
            "-vf",
            vf,
            "-map",
            "0:v",
            "-map",
            "1:a",
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            "21",
            "-profile:v",
            "high",
            "-level",
            "4.1",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "256k",
            "-ar",
            "48000",
            "-color_range",
            "tv",
            "-colorspace",
            "bt709",
            "-color_primaries",
            "bt709",
            "-color_trc",
            "bt709",
            "-shortest",
            "-movflags",
            "+faststart",
            str(FINAL),
        ],
        "final encode",
    )
    return FINAL


def final_time_map(plan_draft: dict) -> dict:
    """Map timeline seconds onto render seconds (crossfade overlaps shorten the cut)."""
    shots = [dict(s) for s in plan_draft["shots"]]
    overlaps = []
    for i in range(len(shots) - 1):
        overlaps.append(0.75 if shots[i]["transition_out"].startswith("fade") else 0.12)

    cum = [0.0]
    for i, ov in enumerate(overlaps):
        cum.append(cum[-1] + ov)

    def to_final(t: float, shot_index: int) -> float:
        return max(0.0, t - cum[shot_index])

    for i, shot in enumerate(shots):
        shot["final_start_sec"] = round(max(0.0, shot["start_sec"] - cum[i]), 3)
        shot["final_end_sec"] = round(max(0.0, shot["end_sec"] - cum[i]), 3)

    scenes = []
    for scene in plan_draft["scenes"]:
        first = next(i for i, s in enumerate(shots) if s["scene"] == scene["id"])
        last = max(i for i, s in enumerate(shots) if s["scene"] == scene["id"])
        scenes.append(
            {
                **scene,
                "final_start_sec": round(max(0.0, scene["start_sec"] - cum[first]), 3),
                "final_end_sec": round(max(0.0, scene["end_sec"] - cum[last]), 3),
            }
        )

    cues = []
    for cue in plan_draft["cues"]:
        idx = max(i for i, s in enumerate(shots) if s["start_sec"] <= cue["start_sec"])
        cues.append(
            {
                **cue,
                "final_start_sec": round(max(0.0, cue["start_sec"] - cum[idx]), 3),
                "final_end_sec": round(max(0.0, cue["end_sec"] - cum[idx]), 3),
            }
        )

    total = round(shots[-1]["final_end_sec"], 3)
    return {
        **plan_draft,
        "shots": shots,
        "scenes": scenes,
        "cues": cues,
        "total_duration_sec": total,
        "overlaps": overlaps,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--skip-shots", action="store_true", help="reuse cached shot renders")
    args = parser.parse_args()

    for d in (SHOT_DIR, AUDIO_DIR, (ROOT / "output" / "tmp")):
        d.mkdir(parents=True, exist_ok=True)

    ensure_support_frames()
    timeline = build_timeline()
    plan = final_time_map(timeline)
    PLAN_JSON.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    TIMELINE_JSON.write_text(json.dumps(timeline, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(f"[film] {len(plan['shots'])} shots, {plan['total_duration_sec']:.1f}s render duration")

    clips: list[Path] = []
    for i, shot in enumerate(plan["shots"], start=1):
        clip = render_shot(shot)
        clips.append(clip)
        print(f"[film] shot {i:02d}/{len(plan['shots'])} {shot['id']} -> {clip.name}")

    master, starts = concat_shots(plan["shots"], clips)
    print(f"[film] master video: {master}")

    build_subs(plan)
    print(f"[film] subtitles: {SUBS.name} / {SUBS_SRT.name}")

    mix = build_audio(plan)
    print(f"[film] audio mix: {mix}")

    final = encode_final(master, mix)
    report = {
        "deliverable": str(final.relative_to(ROOT)),
        "kind": "cinematic_2_5d_motion_cut",
        "honest_label": "AI key plates + real camera motion, not Text-to-Video footage",
        "duration_sec": round(probe_duration(final), 2),
        "resolution": f"{WIDTH}x{HEIGHT}",
        "fps": FPS,
        "letterbox": "2.35:1",
        "shots": len(plan["shots"]),
        "narration_cues": len(plan["cues"]),
        "subtitles": [str(SUBS_SRT.relative_to(ROOT)), str(SUBS.relative_to(ROOT))],
        "narration_voice": "Arena TTS (voice-00, fa-IR) — single majestic male Persian narrator",
        "score": "numpy synthesis, copyright-free",
    }
    (ROOT / "state" / "report_cinematic_2_5d.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    size_mb = final.stat().st_size / 1e6
    print(f"[film] DONE {final} ({size_mb:.1f} MB, {report['duration_sec']:.1f}s)")


if __name__ == "__main__":
    main()
