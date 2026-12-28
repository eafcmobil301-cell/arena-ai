"""Real media tools used by the Simorgh agent.

The agent never executes shell strings.  It calls these typed Python functions,
which build argument lists for a pinned FFmpeg binary.
"""

from __future__ import annotations

import json
import math
import re
import shlex
import shutil
import subprocess
import tempfile
import threading
import uuid
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Iterable, Sequence

from PIL import Image, ImageDraw

from .config import FONT_DIR, OUTPUT_DIR, TMP_DIR

_ACTIVITY_SINK: ContextVar[Callable[..., object] | None] = ContextVar(
    "simorgh_media_activity_sink", default=None
)


@contextmanager
def activity_sink(callback: Callable[..., object] | None):
    """Send real media-operation events to the owning Job, if any."""
    token = _ACTIVITY_SINK.set(callback)
    try:
        yield
    finally:
        _ACTIVITY_SINK.reset(token)


def _emit_activity(**fields: object) -> None:
    callback = _ACTIVITY_SINK.get()
    if callback is None:
        return
    try:
        callback(**fields)
    except Exception:
        # Activity display must never break a real render.
        pass
from .text_utils import draw_centered_lines, load_font, shape_fa, wrap_text

ProgressCallback = Callable[[float, str], None]


class MediaError(RuntimeError):
    pass


def ffmpeg_exe() -> str:
    system = shutil.which("ffmpeg")
    if system:
        return system
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception as exc:
        raise MediaError(f"FFmpeg در دسترس نیست: {exc}") from exc


def ffmpeg_version() -> str:
    try:
        result = subprocess.run(
            [ffmpeg_exe(), "-version"],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        return (result.stdout or result.stderr).splitlines()[0]
    except Exception as exc:
        return f"unavailable: {exc}"


def new_output(prefix: str, suffix: str, directory: Path = OUTPUT_DIR) -> Path:
    directory.mkdir(parents=True, exist_ok=True)
    return directory / f"{prefix}-{uuid.uuid4().hex[:12]}{suffix}"


def _duration_from_ffmpeg_text(text: str) -> float:
    match = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", text)
    if not match:
        return 0.0
    return int(match.group(1)) * 3600 + int(match.group(2)) * 60 + float(match.group(3))


def probe_media(path: Path) -> dict:
    """Read media metadata using ffprobe when present, FFmpeg stderr otherwise."""
    path = Path(path)
    if not path.exists() or path.stat().st_size == 0:
        return {"valid": False, "exists": False, "duration": 0.0}

    ffprobe = shutil.which("ffprobe")
    if ffprobe:
        result = subprocess.run(
            [
                ffprobe,
                "-v",
                "error",
                "-show_entries",
                "format=duration:stream=codec_type,width,height,r_frame_rate,codec_name",
                "-of",
                "json",
                str(path),
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        if result.returncode == 0:
            try:
                payload = json.loads(result.stdout or "{}")
                streams = payload.get("streams", [])
                video = next((s for s in streams if s.get("codec_type") == "video"), None)
                audio = next((s for s in streams if s.get("codec_type") == "audio"), None)
                duration = float((payload.get("format") or {}).get("duration") or 0.0)
                return {
                    "valid": bool(video or audio),
                    "exists": True,
                    "duration": round(duration, 3),
                    "width": int(video.get("width") or 0) if video else 0,
                    "height": int(video.get("height") or 0) if video else 0,
                    "fps": _parse_fps(video.get("r_frame_rate")) if video else 0.0,
                    "has_video": video is not None,
                    "has_audio": audio is not None,
                    "video_codec": video.get("codec_name") if video else None,
                    "audio_codec": audio.get("codec_name") if audio else None,
                    "size_bytes": path.stat().st_size,
                }
            except (ValueError, TypeError, json.JSONDecodeError):
                pass

    result = subprocess.run(
        [ffmpeg_exe(), "-hide_banner", "-i", str(path)],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    text = (result.stdout or "") + "\n" + (result.stderr or "")
    duration = _duration_from_ffmpeg_text(text)
    video_match = re.search(r"Stream #.*?Video:\s*([^,\n]+).*?(\d{2,5})x(\d{2,5})", text, re.DOTALL)
    audio_match = re.search(r"Stream #.*?:\s*Audio:\s*([^,\n]+)", text)
    fps_match = re.search(r"(\d+(?:\.\d+)?)\s*fps", text)
    is_image = path.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}
    return {
        "valid": bool(video_match or audio_match or is_image),
        "exists": True,
        "duration": round(duration, 3),
        "width": int(video_match.group(2)) if video_match else 0,
        "height": int(video_match.group(3)) if video_match else 0,
        "fps": float(fps_match.group(1)) if fps_match else 0.0,
        "has_video": bool(video_match or is_image),
        "has_audio": bool(audio_match),
        "video_codec": video_match.group(1).strip() if video_match else None,
        "audio_codec": audio_match.group(1).strip() if audio_match else None,
        "is_image": is_image,
        "size_bytes": path.stat().st_size,
    }


def _parse_fps(value: str | None) -> float:
    if not value:
        return 0.0
    try:
        if "/" in value:
            num, den = value.split("/", 1)
            return round(float(num) / max(float(den), 1.0), 3)
        return float(value)
    except ValueError:
        return 0.0


def _run_ffmpeg(args: Sequence[str], *, duration: float = 0.0, progress: ProgressCallback | None = None) -> str:
    command = [
        ffmpeg_exe(),
        "-hide_banner",
        "-y",
        "-nostats",
        "-progress",
        "pipe:1",
        *map(str, args),
    ]
    activity_id = uuid.uuid4().hex[:16]
    _emit_activity(
        activity_id=activity_id,
        type="code",
        title="FFmpeg · اجرای واقعی رندر",
        message="فرمان رندر روی سرور در حال اجراست",
        command=shlex.join(command),
        status="running",
    )
    process = subprocess.Popen(
        command,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        errors="replace",
        bufsize=1,
    )
    assert process.stdout is not None
    assert process.stderr is not None
    stderr_lines: list[str] = []

    def consume_stderr() -> None:
        for line in process.stderr:
            stderr_lines.append(line)
            if len(stderr_lines) > 500:
                del stderr_lines[:100]

    thread = threading.Thread(target=consume_stderr, daemon=True)
    thread.start()
    for line in process.stdout:
        if progress and line.startswith("out_time_ms="):
            try:
                seconds = int(line.strip().split("=", 1)[1]) / 1_000_000.0
                if duration > 0:
                    progress(min(0.99, max(0.0, seconds / duration)), "در حال رندر")
            except ValueError:
                pass
    return_code = process.wait()
    thread.join(timeout=2)
    log = "".join(stderr_lines)
    if return_code != 0:
        tail = "\n".join(log.strip().splitlines()[-16:])
        _emit_activity(
            activity_id=activity_id,
            status="failed",
            output=tail,
        )
        raise MediaError(f"FFmpeg ناموفق بود (کد {return_code}).\n{tail}")
    _emit_activity(
        activity_id=activity_id,
        status="completed",
        output="FFmpeg با کد خروج ۰ تمام شد.",
    )
    if progress:
        progress(1.0, "رندر کامل شد")
    return log


def _run_capture(args: Sequence[str], timeout: int = 180) -> subprocess.CompletedProcess:
    command = [ffmpeg_exe(), "-hide_banner", "-y", *map(str, args)]
    activity_id = uuid.uuid4().hex[:16]
    _emit_activity(
        activity_id=activity_id,
        type="code",
        title="FFmpeg · پردازش رسانه",
        message="فرمان واقعی پردازش رسانه روی سرور اجرا شد",
        command=shlex.join(command),
        status="running",
    )
    result = subprocess.run(
        command,
        capture_output=True,
        text=True,
        errors="replace",
        timeout=timeout,
        check=False,
    )
    _emit_activity(
        activity_id=activity_id,
        status="completed" if result.returncode == 0 else "failed",
        output=(result.stderr or "")[-2500:],
    )
    return result


def _even(value: int) -> int:
    return max(2, int(value) // 2 * 2)


def aspect_dimensions(aspect: str | None, source_width: int = 0, source_height: int = 0) -> tuple[int, int]:
    presets = {
        "9:16": (720, 1280),
        "16:9": (1280, 720),
        "1:1": (960, 960),
        "4:5": (864, 1080),
    }
    if aspect in presets:
        return presets[aspect]
    width = source_width or 1280
    height = source_height or 720
    # Avoid very large software renders in the preview environment.
    scale = min(1.0, 1280 / max(width, height))
    return _even(width * scale), _even(height * scale)


def _atempo_chain(speed: float) -> list[str]:
    if abs(speed - 1.0) < 0.001:
        return []
    remaining = speed
    filters: list[str] = []
    while remaining > 2.0:
        filters.append("atempo=2.0")
        remaining /= 2.0
    while remaining < 0.5:
        filters.append("atempo=0.5")
        remaining /= 0.5
    filters.append(f"atempo={remaining:.5f}")
    return filters


def _ass_timestamp(seconds: float) -> str:
    seconds = max(0.0, seconds)
    hours = int(seconds // 3600)
    minutes = int((seconds % 3600) // 60)
    secs = int(seconds % 60)
    centiseconds = int(round((seconds - math.floor(seconds)) * 100))
    if centiseconds >= 100:
        secs += 1
        centiseconds = 0
    return f"{hours}:{minutes:02d}:{secs:02d}.{centiseconds:02d}"


def _ass_escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("{", "\\{").replace("}", "\\}").replace("\n", "\\N")


@dataclass
class SubtitleCue:
    start: float
    end: float
    text: str


def cues_from_text(text: str, duration: float, max_chars: int = 44) -> list[SubtitleCue]:
    """Split user-supplied lines/sentences into evenly-timed subtitle cues."""
    raw_parts = [p.strip() for p in re.split(r"\n+|\s*\|\|\s*", text) if p.strip()]
    if not raw_parts:
        return []
    parts: list[str] = []
    for part in raw_parts:
        if len(part) <= max_chars:
            parts.append(part)
            continue
        words = part.split()
        current = ""
        for word in words:
            candidate = f"{current} {word}".strip()
            if len(candidate) <= max_chars:
                current = candidate
            else:
                if current:
                    parts.append(current)
                current = word
        if current:
            parts.append(current)
    start_at = min(0.3, duration * 0.05)
    usable = max(0.3, duration - start_at - 0.2)
    slot = usable / max(len(parts), 1)
    cues: list[SubtitleCue] = []
    for index, part in enumerate(parts):
        start = start_at + index * slot
        end = min(duration, start + max(0.6, slot - 0.06))
        cues.append(SubtitleCue(start=start, end=end, text=part))
    return cues


def parse_srt(path: Path) -> list[SubtitleCue]:
    text = Path(path).read_text(encoding="utf-8-sig", errors="replace")
    blocks = re.split(r"\n\s*\n", text.replace("\r\n", "\n"))
    cues: list[SubtitleCue] = []
    pattern = re.compile(
        r"(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)"
    )
    for block in blocks:
        lines = block.strip().splitlines()
        if len(lines) < 2:
            continue
        match = pattern.search(lines[1] if "-->" in lines[1] else lines[0])
        if not match:
            continue
        values = list(map(int, match.groups()))
        start = values[0] * 3600 + values[1] * 60 + values[2] + values[3] / 1000
        end = values[4] * 3600 + values[5] * 60 + values[6] + values[7] / 1000
        content_start = 2 if "-->" in lines[1] else 1
        content = " ".join(line.strip() for line in lines[content_start:] if line.strip())
        if content and end > start:
            cues.append(SubtitleCue(start, end, content))
    return cues


def write_ass(
    path: Path,
    *,
    width: int,
    height: int,
    cues: Iterable[SubtitleCue] = (),
    title: str = "",
    title_duration: float = 3.2,
    total_duration: float = 0.0,
) -> Path:
    """Create an RTL-capable ASS subtitle/title overlay for libass."""
    title_size = max(30, int(height * 0.052))
    subtitle_size = max(24, int(height * 0.038))
    margin_x = max(30, int(width * 0.06))
    margin_v = max(34, int(height * 0.065))
    header = f"""[Script Info]
Title: Simorgh Studio Overlay
ScriptType: v4.00+
PlayResX: {width}
PlayResY: {height}
WrapStyle: 2
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Simorgh-Title,Vazirmatn,{title_size},&H00FFFFFF,&H00FFFFFF,&H00151515,&H80000000,-1,0,0,0,100,100,0,0,1,3,1,8,{margin_x},{margin_x},{margin_v},1
Style: Simorgh-Sub,Vazirmatn,{subtitle_size},&H00FFFFFF,&H00FFFFFF,&H00101010,&H90000000,0,0,0,0,100,100,0,0,1,3,1,2,{margin_x},{margin_x},{margin_v},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    events: list[str] = []
    if title.strip():
        safe_title = _ass_escape(title.strip())
        events.append(
            f"Dialogue: 1,0:00:00.00,{_ass_timestamp(title_duration)},Simorgh-Title,,0,0,0,,"
            f"{{\fad(280,320)\move({width // 2},-{title_size},{width // 2},{margin_v + title_size})}}{safe_title}"
        )
    for cue in cues:
        if cue.end <= cue.start:
            continue
        events.append(
            f"Dialogue: 0,{_ass_timestamp(cue.start)},{_ass_timestamp(cue.end)},Simorgh-Sub,,0,0,0,,{_ass_escape(cue.text)}"
        )
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(header + "\n".join(events) + "\n", encoding="utf-8")
    return path


def edit_video(
    input_path: Path,
    output_path: Path,
    options: dict,
    progress: ProgressCallback | None = None,
) -> dict:
    """Apply a compound edit in one FFmpeg render pass."""
    input_path = Path(input_path)
    output_path = Path(output_path)
    info = probe_media(input_path)
    if not info.get("valid") or not info.get("has_video"):
        raise MediaError("فایل ورودی ویدیوی معتبری نیست.")
    source_duration = float(info.get("duration") or 0.0)
    if source_duration <= 0:
        raise MediaError("مدت ویدیو قابل خواندن نیست.")

    start = max(0.0, float(options.get("start") or 0.0))
    requested_end = options.get("end")
    end = min(source_duration, float(requested_end)) if requested_end is not None else source_duration
    if requested_end is None and options.get("duration"):
        end = min(source_duration, start + float(options["duration"]))
    if end <= start + 0.05:
        raise MediaError("بازهٔ برش معتبر نیست؛ زمان پایان باید بعد از شروع باشد.")
    input_span = end - start
    speed = min(4.0, max(0.25, float(options.get("speed") or 1.0)))
    output_duration = input_span / speed
    aspect = options.get("aspect")
    width, height = aspect_dimensions(aspect, int(info.get("width") or 0), int(info.get("height") or 0))

    filter_parts: list[str] = []
    if aspect:
        filter_parts.append(
            f"[0:v]split=2[arta_bg][arta_fg];"
            f"[arta_bg]scale={width}:{height}:force_original_aspect_ratio=increase,"
            f"crop={width}:{height},gblur=sigma=28[arta_bg2];"
            f"[arta_fg]scale={width}:{height}:force_original_aspect_ratio=decrease[arta_fg2];"
            f"[arta_bg2][arta_fg2]overlay=(W-w)/2:(H-h)/2,setsar=1"
        )
    else:
        filter_parts.append(f"[0:v]scale={width}:{height},setsar=1")

    video_filters: list[str] = []
    rotate = options.get("rotate")
    if rotate == "90":
        video_filters.append("transpose=1")
    elif rotate == "180":
        video_filters.extend(["hflip", "vflip"])
    elif rotate == "270":
        video_filters.append("transpose=2")
    if options.get("grayscale"):
        video_filters.append("hue=s=0")
    if options.get("grade"):
        video_filters.append(color_grade_filter(str(options.get("grade"))))
    if options.get("flip_h"):
        video_filters.append("hflip")
    if options.get("flip_v"):
        video_filters.append("vflip")
    if speed != 1.0:
        video_filters.append(f"setpts=PTS/{speed:.6f}")
    fade = bool(options.get("fade"))
    if fade:
        video_filters.append("fade=t=in:st=0:d=0.45")
        video_filters.append(f"fade=t=out:st={max(0, output_duration - 0.45):.3f}:d=0.45")

    overlay_ass = options.get("overlay_ass")
    if overlay_ass:
        ass_path = str(Path(overlay_ass).resolve()).replace("'", "\\'")
        fonts_path = str(FONT_DIR.resolve()).replace("'", "\\'")
        video_filters.append(f"subtitles=filename='{ass_path}':fontsdir='{fonts_path}'")
    if video_filters:
        filter_parts.append("," + ",".join(video_filters))
    filter_parts.append("[vout]")

    audio_filters = _atempo_chain(speed)
    volume = float(options.get("volume") if options.get("volume") is not None else 1.0)
    if abs(volume - 1.0) > 0.001:
        audio_filters.append(f"volume={max(0.0, min(volume, 3.0)):.4f}")
    if options.get("denoise"):
        audio_filters.extend(["highpass=f=70", "lowpass=f=14000", "afftdn=nf=-25"])
    if options.get("normalize"):
        audio_filters.append("loudnorm=I=-14:TP=-1.5:LRA=11")
    if fade:
        audio_filters.append("afade=t=in:st=0:d=0.35")
        audio_filters.append(f"afade=t=out:st={max(0, output_duration - 0.35):.3f}:d=0.35")

    suffix = output_path.suffix.lower()
    crf = int(options.get("crf") or (29 if options.get("compress") else 21))
    args: list[str | Path] = ["-ss", f"{start:.3f}", "-i", input_path, "-t", f"{input_span:.3f}"]
    args.extend(["-filter_complex", "".join(filter_parts), "-map", "[vout]"])
    has_audio = bool(info.get("has_audio")) and not options.get("mute")
    if has_audio:
        args.extend(["-map", "0:a:0?"])
        if audio_filters:
            args.extend(["-af", ",".join(audio_filters)])
    else:
        args.append("-an")

    if suffix == ".webm":
        args.extend(["-c:v", "libvpx-vp9", "-crf", str(crf), "-b:v", "0", "-row-mt", "1"])
        if has_audio:
            args.extend(["-c:a", "libopus", "-b:a", "128k"])
    else:
        args.extend(
            [
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                str(crf),
                "-pix_fmt",
                "yuv420p",
                "-movflags",
                "+faststart",
            ]
        )
        if has_audio:
            args.extend(["-c:a", "aac", "-b:a", "160k", "-ac", "2"])
    args.extend(["-t", f"{output_duration:.3f}", "-map_metadata", "-1", output_path])
    if progress:
        progress(0.02, "آماده‌سازی دستور FFmpeg")
    _run_ffmpeg(args, duration=output_duration, progress=progress)
    return {"media": probe_media(output_path), "width": width, "height": height, "duration": output_duration}


def remove_silence(
    input_path: Path,
    output_path: Path,
    *,
    noise_db: int = -35,
    min_silence: float = 0.4,
    progress: ProgressCallback | None = None,
) -> dict:
    info = probe_media(input_path)
    duration = float(info.get("duration") or 0.0)
    if not info.get("valid") or duration <= 0 or not info.get("has_audio"):
        raise MediaError("برای حذف سکوت، ویدیو باید صدا و مدت مشخص داشته باشد.")
    result = _run_capture(
        ["-i", input_path, "-af", f"silencedetect=noise={noise_db}dB:d={min_silence}", "-f", "null", "-"],
        timeout=240,
    )
    log = (result.stderr or "") + (result.stdout or "")
    starts = [float(v) for v in re.findall(r"silence_start:\s*([\d.]+)", log)]
    ends = [float(v) for v in re.findall(r"silence_end:\s*([\d.]+)", log)]
    intervals = list(zip(starts, ends))
    if not intervals:
        shutil.copyfile(input_path, output_path)
        if progress:
            progress(1.0, "سکوت محسوسی پیدا نشد")
        return {"removed_seconds": 0.0, "segments": 1, "media": probe_media(output_path)}

    keep: list[tuple[float, float]] = []
    cursor = 0.0
    for silence_start, silence_end in intervals:
        keep_end = min(duration, silence_start + 0.08)
        if keep_end - cursor >= 0.2:
            keep.append((cursor, keep_end))
        cursor = max(cursor, silence_end - 0.08)
    if duration - cursor >= 0.2:
        keep.append((cursor, duration))
    if not keep:
        raise MediaError("حذف سکوت باعث خالی‌شدن ویدیو می‌شود؛ حساسیت را کمتر کن.")
    if len(keep) > 70:
        keep = keep[:70]

    filters: list[str] = []
    labels: list[str] = []
    has_audio = bool(info.get("has_audio"))
    for index, (seg_start, seg_end) in enumerate(keep):
        filters.append(f"[0:v]trim=start={seg_start:.3f}:end={seg_end:.3f},setpts=PTS-STARTPTS[v{index}]")
        labels.append(f"[v{index}]")
        if has_audio:
            filters.append(f"[0:a]atrim=start={seg_start:.3f}:end={seg_end:.3f},asetpts=PTS-STARTPTS[a{index}]")
            labels.append(f"[a{index}]")
    if has_audio:
        filters.append("".join(labels) + f"concat=n={len(keep)}:v=1:a=1[vout][aout]")
    else:
        filters.append("".join(labels) + f"concat=n={len(keep)}:v=1:a=0[vout]")
    args: list[str | Path] = [
        "-i",
        input_path,
        "-filter_complex",
        ";".join(filters),
        "-map",
        "[vout]",
    ]
    if has_audio:
        args.extend(["-map", "[aout]", "-c:a", "aac", "-b:a", "160k"])
    else:
        args.append("-an")
    output_duration = sum(end - start for start, end in keep)
    args.extend(
        [
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "21",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            output_path,
        ]
    )
    _run_ffmpeg(args, duration=output_duration, progress=progress)
    return {
        "removed_seconds": round(max(0.0, duration - output_duration), 3),
        "segments": len(keep),
        "media": probe_media(output_path),
    }


def extract_audio(input_path: Path, output_path: Path, progress: ProgressCallback | None = None) -> dict:
    info = probe_media(input_path)
    if not info.get("has_audio"):
        raise MediaError("این فایل صدا ندارد.")
    suffix = output_path.suffix.lower()
    args: list[str | Path] = ["-i", input_path, "-vn"]
    if suffix == ".wav":
        args.extend(["-c:a", "pcm_s16le"])
    else:
        args.extend(["-c:a", "libmp3lame", "-b:a", "192k"])
    args.append(output_path)
    _run_ffmpeg(args, duration=float(info.get("duration") or 0), progress=progress)
    return {"media": probe_media(output_path)}


def export_gif(
    input_path: Path,
    output_path: Path,
    *,
    start: float = 0.0,
    duration: float = 5.0,
    width: int = 480,
    progress: ProgressCallback | None = None,
) -> dict:
    duration = min(12.0, max(0.5, duration))
    width = min(720, max(240, int(width)))
    graph = (
        f"[0:v]fps=12,scale={width}:-1:flags=lanczos,split[gif_a][gif_b];"
        "[gif_a]palettegen=stats_mode=diff[palette];"
        "[gif_b][palette]paletteuse=dither=bayer:bayer_scale=4[vout]"
    )
    args = [
        "-ss",
        f"{max(0, start):.3f}",
        "-i",
        input_path,
        "-t",
        f"{duration:.3f}",
        "-filter_complex",
        graph,
        "-map",
        "[vout]",
        "-loop",
        "0",
        output_path,
    ]
    _run_ffmpeg(args, duration=duration, progress=progress)
    return {"media": probe_media(output_path)}


def make_thumbnail(
    input_path: Path,
    output_path: Path,
    *,
    at: float | None = None,
    title: str = "",
) -> dict:
    info = probe_media(input_path)
    duration = float(info.get("duration") or 0.0)
    timestamp = at if at is not None else min(max(0.2, duration * 0.12), max(0.2, duration - 0.1))
    result = _run_capture(
        ["-ss", f"{timestamp:.3f}", "-i", input_path, "-frames:v", "1", "-q:v", "2", output_path],
        timeout=90,
    )
    if result.returncode != 0 or not output_path.exists():
        raise MediaError("استخراج کاور ناموفق بود.")
    if title.strip():
        with Image.open(output_path) as source:
            image = source.convert("RGB")
        draw = ImageDraw.Draw(image, "RGBA")
        width, height = image.size
        banner_height = max(100, int(height * 0.28))
        for y in range(banner_height):
            alpha = int(225 * (y / max(1, banner_height)))
            draw.rectangle((0, height - banner_height + y, width, height - banner_height + y + 1), fill=(4, 7, 15, alpha))
        font = load_font(max(24, int(width * 0.047)), "bold")
        lines = wrap_text(draw, title, font, int(width * 0.86), max_lines=2)
        draw_centered_lines(
            draw,
            lines,
            center_x=width // 2,
            y=height - banner_height + int(banner_height * 0.28),
            font=font,
            fill=(255, 255, 255, 255),
            line_gap=8,
        )
        image.save(output_path, quality=92)
    return {"media": probe_media(output_path)}


def image_to_video(
    image_path: Path,
    output_path: Path,
    *,
    duration: float = 5.0,
    aspect: str = "16:9",
    title: str = "",
    progress: ProgressCallback | None = None,
) -> dict:
    duration = min(20.0, max(1.0, duration))
    width, height = aspect_dimensions(aspect)
    overlay_ass = None
    if title:
        overlay_ass = output_path.with_suffix(".ass")
        write_ass(overlay_ass, width=width, height=height, title=title, title_duration=duration, total_duration=duration)
    graph = (
        f"[0:v]scale={width}:{height}:force_original_aspect_ratio=increase,"
        f"crop={width}:{height},zoompan=z='min(zoom+0.0007,1.08)':d={int(duration * 24)}:s={width}x{height}:fps=24"
    )
    if overlay_ass:
        graph += f",subtitles=filename='{overlay_ass}':fontsdir='{FONT_DIR}'"
    graph += "[vout]"
    args = [
        "-loop",
        "1",
        "-i",
        image_path,
        "-filter_complex",
        graph,
        "-map",
        "[vout]",
        "-t",
        f"{duration:.3f}",
        "-an",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "21",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        output_path,
    ]
    _run_ffmpeg(args, duration=duration, progress=progress)
    return {"media": probe_media(output_path)}


def mix_audio(
    video_path: Path,
    audio_path: Path,
    output_path: Path,
    *,
    music_volume: float = 0.24,
    original_volume: float = 1.0,
    progress: ProgressCallback | None = None,
) -> dict:
    """Mix a music bed under a video, looping/trimming it to picture length."""
    video_path = Path(video_path)
    info = probe_media(video_path)
    if not info.get("valid") or not info.get("has_video"):
        raise MediaError("برای افزودن موسیقی یک ویدیوی معتبر لازم است.")
    audio_info = probe_media(audio_path)
    if not audio_info.get("has_audio"):
        raise MediaError("فایل موسیقی صدا ندارد.")
    duration = float(info.get("duration") or 0.0)
    music_volume = max(0.0, min(1.0, music_volume))
    fade_out_start = max(0.0, duration - 1.0)
    if info.get("has_audio"):
        graph = (
            f"[0:a]volume={max(0.0, min(original_volume, 2.0)):.3f}[arta_orig];"
            f"[1:a]volume={music_volume:.3f},afade=t=in:st=0:d=0.25,"
            f"afade=t=out:st={fade_out_start:.3f}:d=1.0[arta_music];"
            "[arta_orig][arta_music]amix=inputs=2:duration=first:dropout_transition=1.5[aout]"
        )
    else:
        graph = (
            f"[1:a]volume={music_volume:.3f},afade=t=in:st=0:d=0.25,"
            f"afade=t=out:st={fade_out_start:.3f}:d=1.0[aout]"
        )
    args: list[str | Path] = [
        "-i",
        video_path,
        "-stream_loop",
        "-1",
        "-i",
        audio_path,
        "-filter_complex",
        graph,
        "-map",
        "0:v:0",
        "-map",
        "[aout]",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-b:a",
        "160k",
        "-t",
        f"{duration:.3f}",
        "-movflags",
        "+faststart",
        output_path,
    ]
    _run_ffmpeg(args, duration=duration, progress=progress)
    return {"media": probe_media(output_path), "music_volume": music_volume}


def analyze_audio(path: Path, max_seconds: float = 120.0) -> dict:
    """Listen to the signal: loudness, silence, spectrum and tempo estimate."""
    info = probe_media(path)
    if not info.get("valid") or not info.get("has_audio"):
        raise MediaError("فایل صدا ندارد یا قابل خواندن نیست.")
    import numpy as np

    sample_rate = 22050
    command = [
        ffmpeg_exe(),
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(path),
        "-t",
        f"{max(5.0, max_seconds):.1f}",
        "-vn",
        "-ac",
        "1",
        "-ar",
        str(sample_rate),
        "-f",
        "f32le",
        "pipe:1",
    ]
    activity_id = uuid.uuid4().hex[:16]
    _emit_activity(
        activity_id=activity_id,
        type="code",
        title="FFmpeg · تحلیل واقعی سیگنال",
        message="استخراج نمونه‌های صوتی برای تحلیل بلندی، سکوت و تمپو",
        command=shlex.join(command),
        status="running",
    )
    try:
        result = subprocess.run(command, capture_output=True, timeout=90, check=False)
    except Exception as exc:
        _emit_activity(activity_id=activity_id, status="failed", output=str(exc)[:1200])
        raise
    if result.returncode != 0 or not result.stdout:
        _emit_activity(
            activity_id=activity_id,
            status="failed",
            output=(result.stderr or b"")[-2500:].decode("utf-8", errors="replace"),
        )
        raise MediaError("خواندن سیگنال صدا برای تحلیل ناموفق بود.")
    samples = np.frombuffer(result.stdout, dtype="<f4").astype(np.float32)
    if samples.size < sample_rate:
        raise MediaError("صدا برای تحلیل خیلی کوتاه است.")
    samples = np.nan_to_num(samples)
    rms = float(np.sqrt(np.mean(np.square(samples))))
    peak = float(np.max(np.abs(samples)))
    loudness_db = round(20 * math.log10(max(rms, 1e-7)), 2)

    frame = 2048
    frame_count = len(samples) // frame
    framed = samples[: frame_count * frame].reshape(frame_count, frame)
    frame_rms = np.sqrt(np.mean(np.square(framed), axis=1) + 1e-12)
    silence_threshold = max(0.006, rms * 0.16)
    silence_ratio = float(np.mean(frame_rms < silence_threshold))

    # Tempo from spectral-energy flux autocorrelation.
    hop = 512
    flux_frames = max(1, (len(samples) - frame) // hop)
    window = np.hanning(frame).astype(np.float32)
    energy = []
    for index in range(min(flux_frames, 12000)):
        chunk = samples[index * hop : index * hop + frame]
        if len(chunk) < frame:
            break
        spectrum = np.abs(np.fft.rfft(chunk * window))
        energy.append(float(np.sum(spectrum)))
    bpm = 0.0
    if len(energy) > 20:
        values = np.asarray(energy, dtype=np.float32)
        flux = np.maximum(0.0, np.diff(values))
        flux -= float(np.mean(flux))
        if float(np.max(np.abs(flux))) > 1e-6:
            size = 1 << (2 * len(flux) - 1).bit_length()
            spectrum = np.fft.rfft(flux, n=size)
            autocorr = np.fft.irfft(spectrum * np.conj(spectrum), n=size)[: len(flux)]
            fps = sample_rate / hop
            min_lag = max(1, int(fps * 60 / 200))
            max_lag = min(len(autocorr) - 1, int(fps * 60 / 45))
            if max_lag > min_lag:
                lag = min_lag + int(np.argmax(autocorr[min_lag:max_lag]))
                bpm = 60.0 * fps / lag
                while bpm < 70:
                    bpm *= 2
                while bpm > 180:
                    bpm /= 2

    # Spectral centroid from a representative middle section.
    center_start = max(0, len(samples) // 2 - 32768)
    section = samples[center_start : center_start + 65536]
    if len(section) < 1024:
        section = samples[:65536]
    spectrum = np.abs(np.fft.rfft(section * np.hanning(len(section))))
    freqs = np.fft.rfftfreq(len(section), 1 / sample_rate)
    centroid = float(np.sum(freqs * spectrum) / max(float(np.sum(spectrum)), 1e-7))
    brightness = "روشن" if centroid > 2200 else "گرم" if centroid > 1100 else "ملایم"

    buckets = np.array_split(np.abs(samples), 72)
    waveform = [round(min(1.0, float(np.max(bucket)) * 1.8), 3) for bucket in buckets if len(bucket)]
    summary = f"بلندی {loudness_db} dBFS، سکوت {round(silence_ratio * 100)}٪، رنگ صدا {brightness}" + (f"، تمپو حدود {round(bpm)} BPM" if bpm else "")
    _emit_activity(
        activity_id=activity_id,
        status="completed",
        output=summary,
    )
    return {
        "duration": round(float(info.get("duration") or len(samples) / sample_rate), 3),
        "analyzed_seconds": round(len(samples) / sample_rate, 3),
        "loudness_db": loudness_db,
        "peak_db": round(20 * math.log10(max(peak, 1e-7)), 2),
        "rms": round(rms, 5),
        "silence_ratio": round(silence_ratio, 3),
        "bpm": round(bpm, 1) if bpm else None,
        "spectral_centroid_hz": round(centroid, 1),
        "brightness": brightness,
        "waveform": waveform,
        "summary": summary,
    }


GRADE_FILTERS = {
    "cinematic": "eq=contrast=1.08:saturation=1.12:gamma=0.96,colorbalance=rs=0.03:gs=0.01:bs=-0.04:rh=0.02:gh=-0.01:bh=0.05",
    "warm": "colorbalance=rs=0.08:gs=0.03:bs=-0.06,eq=saturation=1.08:contrast=1.04",
    "cool": "colorbalance=rs=-0.05:gs=0.01:bs=0.08,eq=saturation=1.05:contrast=1.05",
    "noir": "hue=s=0,eq=contrast=1.25:brightness=-0.03",
    "vivid": "eq=contrast=1.12:saturation=1.35:gamma=1.02",
}


def color_grade_filter(preset: str) -> str:
    return GRADE_FILTERS.get(preset, GRADE_FILTERS["cinematic"])


def color_grade_video(
    input_path: Path,
    output_path: Path,
    *,
    preset: str = "cinematic",
    progress: ProgressCallback | None = None,
) -> dict:
    info = probe_media(input_path)
    if not info.get("valid") or not info.get("has_video"):
        raise MediaError("برای Color Grade یک ویدیوی معتبر لازم است.")
    duration = float(info.get("duration") or 0.0)
    args: list[str | Path] = [
        "-i", input_path,
        "-vf", color_grade_filter(preset),
        "-map", "0:v:0", "-map", "0:a:0?",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
        "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k",
        "-movflags", "+faststart", output_path,
    ]
    _run_ffmpeg(args, duration=duration, progress=progress)
    return {"media": probe_media(output_path), "preset": preset}


def freeze_end_video(
    input_path: Path,
    output_path: Path,
    *,
    seconds: float = 2.0,
    progress: ProgressCallback | None = None,
) -> dict:
    info = probe_media(input_path)
    if not info.get("valid") or not info.get("has_video"):
        raise MediaError("برای Freeze Frame یک ویدیوی معتبر لازم است.")
    seconds = min(6.0, max(0.5, seconds))
    duration = float(info.get("duration") or 0.0) + seconds
    args: list[str | Path] = [
        "-i", input_path,
        "-vf", f"tpad=stop_mode=clone:stop_duration={seconds:.3f}",
        "-map", "0:v:0",
    ]
    if info.get("has_audio"):
        args.extend(["-map", "0:a:0", "-af", f"apad=pad_dur={seconds:.3f}", "-c:a", "aac", "-b:a", "160k"])
    else:
        args.append("-an")
    args.extend([
        "-t", f"{duration:.3f}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart", output_path,
    ])
    _run_ffmpeg(args, duration=duration, progress=progress)
    return {"media": probe_media(output_path), "freeze_seconds": seconds}


def reverse_video(
    input_path: Path,
    output_path: Path,
    *,
    progress: ProgressCallback | None = None,
) -> dict:
    info = probe_media(input_path)
    if not info.get("valid") or not info.get("has_video"):
        raise MediaError("برای Reverse یک ویدیوی معتبر لازم است.")
    duration = float(info.get("duration") or 0.0)
    if duration > 45:
        raise MediaError("Reverse برای کلیپ‌های حداکثر ۴۵ ثانیه‌ای ایمن است؛ اول برش بزن.")
    graph = "[0:v]reverse[v]"
    args: list[str | Path] = ["-i", input_path]
    if info.get("has_audio"):
        graph += ";[0:a]areverse[a]"
    args.extend(["-filter_complex", graph, "-map", "[v]"])
    if info.get("has_audio"):
        args.extend(["-map", "[a]", "-c:a", "aac", "-b:a", "160k"])
    else:
        args.append("-an")
    args.extend([
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart", output_path,
    ])
    _run_ffmpeg(args, duration=duration, progress=progress)
    return {"media": probe_media(output_path)}


def repair_audio(
    input_path: Path,
    output_path: Path,
    *,
    mode: str = "denoise",
    progress: ProgressCallback | None = None,
) -> dict:
    info = probe_media(input_path)
    if not info.get("valid") or not info.get("has_audio"):
        raise MediaError("فایل ورودی صدا ندارد.")
    audio_filter = (
        "highpass=f=70,lowpass=f=14000,afftdn=nf=-25"
        if mode == "denoise"
        else "loudnorm=I=-14:TP=-1.5:LRA=11"
    )
    duration = float(info.get("duration") or 0.0)
    args: list[str | Path] = ["-i", input_path]
    if info.get("has_video"):
        args.extend(["-map", "0:v:0", "-map", "0:a:0", "-c:v", "copy"])
    else:
        args.append("-vn")
    args.extend(["-af", audio_filter, "-c:a", "aac", "-b:a", "192k"])
    if info.get("has_video"):
        args.extend(["-movflags", "+faststart"])
    args.append(output_path)
    _run_ffmpeg(args, duration=duration, progress=progress)
    return {"media": probe_media(output_path), "mode": mode}


def watermark_video(
    video_path: Path,
    watermark_path: Path,
    output_path: Path,
    *,
    position: str = "bottom-right",
    opacity: float = 0.78,
    progress: ProgressCallback | None = None,
) -> dict:
    info = probe_media(video_path)
    if not info.get("valid") or not info.get("has_video"):
        raise MediaError("برای واترمارک یک ویدیوی معتبر لازم است.")
    width = int(info.get("width") or 1280)
    wm_width = max(48, int(width * 0.18))
    positions = {
        "bottom-right": "W-w-24:H-h-24",
        "bottom-left": "24:H-h-24",
        "top-right": "W-w-24:24",
        "top-left": "24:24",
        "center": "(W-w)/2:(H-h)/2",
    }
    overlay = positions.get(position, positions["bottom-right"])
    opacity = min(1.0, max(0.1, opacity))
    graph = (
        f"[1:v]scale={wm_width}:-1,format=rgba,colorchannelmixer=aa={opacity:.3f}[wm];"
        f"[0:v][wm]overlay={overlay}:format=auto[v]"
    )
    args: list[str | Path] = [
        "-i", video_path, "-i", watermark_path,
        "-filter_complex", graph, "-map", "[v]", "-map", "0:a:0?",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
        "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k",
        "-shortest", "-movflags", "+faststart", output_path,
    ]
    _run_ffmpeg(args, duration=float(info.get("duration") or 0.0), progress=progress)
    return {"media": probe_media(output_path), "position": position, "opacity": opacity}


def write_srt(path: Path, cues: Sequence[SubtitleCue]) -> None:
    def stamp(seconds: float) -> str:
        millis = max(0, int(round(seconds * 1000)))
        hours, millis = divmod(millis, 3_600_000)
        minutes, millis = divmod(millis, 60_000)
        secs, millis = divmod(millis, 1000)
        return f"{hours:02d}:{minutes:02d}:{secs:02d},{millis:03d}"

    blocks = [
        f"{index}\n{stamp(cue.start)} --> {stamp(cue.end)}\n{cue.text.strip()}"
        for index, cue in enumerate(cues, start=1)
        if cue.text.strip() and cue.end > cue.start
    ]
    Path(path).write_text("\n\n".join(blocks) + "\n", encoding="utf-8")
