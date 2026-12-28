"""Dependency-light motion-graphics renderer for Simorgh Studio."""

from __future__ import annotations

import math
import subprocess
import threading
import wave
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from .config import TMP_DIR
from .media import MediaError, ProgressCallback, aspect_dimensions, ffmpeg_exe, new_output, probe_media
from .text_utils import draw_centered_lines, load_font, shape_fa, wrap_text

PALETTES = {
    "violet": ((10, 8, 28), (83, 42, 160), (238, 103, 196), (255, 207, 112)),
    "ocean": ((4, 18, 30), (8, 85, 112), (32, 196, 190), (174, 255, 222)),
    "sunset": ((28, 8, 18), (142, 40, 66), (255, 116, 75), (255, 215, 128)),
    "gold": ((14, 12, 8), (72, 53, 19), (195, 143, 47), (255, 232, 167)),
}


def _ease_out(value: float) -> float:
    value = min(1.0, max(0.0, value))
    return 1 - (1 - value) ** 3


def _render_dimensions(aspect: str) -> tuple[int, int, int, int]:
    out_w, out_h = aspect_dimensions(aspect)
    scale = 0.67 if aspect != "9:16" else 0.75
    width = max(360, int(out_w * scale) // 2 * 2)
    height = max(360, int(out_h * scale) // 2 * 2)
    return width, height, out_w, out_h


def _background(width: int, height: int, colors: tuple) -> Image.Image:
    top = np.array(colors[0], dtype=np.float32)
    middle = np.array(colors[1], dtype=np.float32)
    yy = np.linspace(0, 1, height, dtype=np.float32)[:, None]
    xx = np.linspace(0, 1, width, dtype=np.float32)[None, :]
    mix = np.clip(0.25 + 0.65 * yy + 0.12 * xx, 0, 1)
    rgb = top[None, None, :] * (1 - mix[..., None]) + middle[None, None, :] * mix[..., None]
    return Image.fromarray(rgb.astype(np.uint8)).convert("RGBA")


def _write_soundtrack(path: Path, duration: float, sample_rate: int = 44100) -> None:
    count = int(duration * sample_rate)
    t = np.arange(count, dtype=np.float32) / sample_rate
    envelope = np.minimum(1.0, t / 0.5) * np.minimum(1.0, np.maximum(0.0, duration - t) / 0.8)
    chord = (
        np.sin(2 * np.pi * 110.0 * t)
        + 0.52 * np.sin(2 * np.pi * 164.81 * t)
        + 0.34 * np.sin(2 * np.pi * 220.0 * t)
        + 0.17 * np.sin(2 * np.pi * 329.63 * t)
    )
    pulse = 0.82 + 0.18 * np.sin(2 * np.pi * 0.5 * t)
    audio = chord * envelope * pulse * 0.075
    stereo = np.stack([audio, np.roll(audio, 137)], axis=1)
    pcm = (np.clip(stereo, -1, 1) * 32767).astype("<i2")
    with wave.open(str(path), "wb") as handle:
        handle.setnchannels(2)
        handle.setsampwidth(2)
        handle.setframerate(sample_rate)
        handle.writeframes(pcm.tobytes())


def _draw_frame(
    base: Image.Image,
    *,
    frame_index: int,
    fps: int,
    duration: float,
    title: str,
    subtitle: str,
    colors: tuple,
) -> Image.Image:
    width, height = base.size
    image = base.copy()
    draw = ImageDraw.Draw(image, "RGBA")
    seconds = frame_index / fps
    accent = colors[2]
    light = colors[3]

    # Moving light fields.
    orb_x = int(width * (0.18 + 0.10 * math.sin(seconds * 0.7)))
    orb_y = int(height * (0.23 + 0.06 * math.cos(seconds * 0.9)))
    radius = int(min(width, height) * 0.28)
    draw.ellipse((orb_x - radius, orb_y - radius, orb_x + radius, orb_y + radius), fill=(*accent, 24))
    orb2_x = int(width * (0.82 + 0.06 * math.cos(seconds * 0.55)))
    orb2_y = int(height * (0.65 + 0.08 * math.sin(seconds * 0.65)))
    radius2 = int(min(width, height) * 0.34)
    draw.ellipse((orb2_x - radius2, orb2_y - radius2, orb2_x + radius2, orb2_y + radius2), fill=(*light, 15))

    # Subtle perspective grid.
    grid_color = (255, 255, 255, 15)
    horizon = int(height * 0.64)
    for index in range(9):
        offset = int(((seconds * 26 + index * 70) % (height + 120)) - 60)
        y = horizon + offset // 3
        if y < height:
            draw.line((0, y, width, y), fill=grid_color, width=1)
    for index in range(-5, 7):
        x_bottom = width // 2 + index * int(width * 0.16)
        draw.line((width // 2, horizon, x_bottom, height), fill=grid_color, width=1)

    # Deterministic floating particles.
    for index in range(26):
        px = (index * 97 + 31) % width
        py = (index * 151 + 47) % height
        py = int((py - seconds * (8 + index % 5) * 3) % height)
        size = 1 + index % 3
        alpha = 45 + (index * 17) % 85
        draw.ellipse((px, py, px + size, py + size), fill=(255, 255, 255, alpha))

    margin = int(width * 0.085)
    badge_font = load_font(max(12, int(width * 0.017)), "medium")
    badge = "SIMORGH  /  MOTION"
    badge_box = draw.textbbox((0, 0), badge, font=badge_font)
    badge_width = badge_box[2] - badge_box[0] + 38
    badge_y = int(height * 0.075)
    draw.rounded_rectangle(
        (margin, badge_y, margin + badge_width, badge_y + 36),
        radius=18,
        fill=(255, 255, 255, 18),
        outline=(255, 255, 255, 42),
        width=1,
    )
    draw.ellipse((margin + 13, badge_y + 14, margin + 21, badge_y + 22), fill=(*light, 240))
    draw.text((margin + 29, badge_y + 8), badge, font=badge_font, fill=(255, 255, 255, 190))

    title_progress = _ease_out((seconds - 0.22) / 0.75)
    subtitle_progress = _ease_out((seconds - 0.62) / 0.75)
    title_font = load_font(max(30, int(width * (0.072 if len(title) < 24 else 0.057))), "black")
    subtitle_font = load_font(max(17, int(width * 0.026)), "regular")
    title_lines = wrap_text(draw, title, title_font, int(width * 0.82), max_lines=3)
    subtitle_lines = wrap_text(draw, subtitle, subtitle_font, int(width * 0.75), max_lines=2) if subtitle else []

    title_y = int(height * 0.34)
    title_y += int((1 - title_progress) * 55)
    if title_progress > 0:
        # Pillow text alpha is applied through a temporary layer for a real fade.
        layer = Image.new("RGBA", image.size, (0, 0, 0, 0))
        layer_draw = ImageDraw.Draw(layer, "RGBA")
        end_y = draw_centered_lines(
            layer_draw,
            title_lines,
            center_x=width // 2,
            y=title_y,
            font=title_font,
            fill=(255, 255, 255, int(255 * title_progress)),
            line_gap=max(8, int(height * 0.014)),
            stroke_width=1,
            stroke_fill=(15, 10, 30, int(100 * title_progress)),
            shadow=False,
        )
        image = Image.alpha_composite(image, layer)
        draw = ImageDraw.Draw(image, "RGBA")

    line_progress = _ease_out((seconds - 0.48) / 0.65)
    line_width = int(width * 0.22 * line_progress)
    line_y = int(height * 0.66)
    draw.rounded_rectangle(
        (width // 2 - line_width // 2, line_y, width // 2 + line_width // 2, line_y + 4),
        radius=2,
        fill=(*light, 230),
    )

    if subtitle_lines and subtitle_progress > 0:
        layer = Image.new("RGBA", image.size, (0, 0, 0, 0))
        layer_draw = ImageDraw.Draw(layer, "RGBA")
        draw_centered_lines(
            layer_draw,
            subtitle_lines,
            center_x=width // 2,
            y=line_y + int(height * 0.045) + int((1 - subtitle_progress) * 18),
            font=subtitle_font,
            fill=(255, 255, 255, int(205 * subtitle_progress)),
            line_gap=8,
            shadow=False,
        )
        image = Image.alpha_composite(image, layer)
        draw = ImageDraw.Draw(image, "RGBA")

    footer_font = load_font(max(11, int(width * 0.014)), "regular")
    footer = shape_fa("ساخته‌شده با سیمرغ استودیو")
    footer_box = draw.textbbox((0, 0), footer, font=footer_font)
    draw.text(
        ((width - (footer_box[2] - footer_box[0])) / 2, height - int(height * 0.065)),
        footer,
        font=footer_font,
        fill=(255, 255, 255, 115),
    )
    return image.convert("RGB")


def create_motion_video(
    output_path: Path,
    *,
    title: str,
    subtitle: str = "",
    aspect: str = "16:9",
    duration: float = 4.0,
    palette: str = "violet",
    sound: bool = True,
    progress: ProgressCallback | None = None,
) -> dict:
    title = title.strip() or "سیمرغ"
    duration = min(12.0, max(2.0, float(duration)))
    fps = 24
    width, height, out_width, out_height = _render_dimensions(aspect)
    colors = PALETTES.get(palette, PALETTES["violet"])
    base = _background(width, height, colors)
    total_frames = int(duration * fps)
    audio_path = TMP_DIR / f"simorgh-motion-{output_path.stem}.wav"
    if sound:
        _write_soundtrack(audio_path, duration)

    command = [
        ffmpeg_exe(),
        "-hide_banner",
        "-y",
        "-loglevel",
        "error",
        "-f",
        "rawvideo",
        "-vcodec",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-s",
        f"{width}x{height}",
        "-r",
        str(fps),
        "-i",
        "-",
    ]
    if sound:
        command.extend(["-i", str(audio_path)])
    command.extend(
        [
            "-vf",
            f"scale={out_width}:{out_height}:flags=lanczos,format=yuv420p",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "20",
            "-movflags",
            "+faststart",
        ]
    )
    if sound:
        command.extend(["-c:a", "aac", "-b:a", "128k", "-shortest"])
    else:
        command.append("-an")
    command.append(str(output_path))

    process = subprocess.Popen(command, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    errors: list[str] = []

    def read_errors() -> None:
        assert process.stderr is not None
        for raw in process.stderr:
            errors.append(raw.decode("utf-8", errors="replace"))

    thread = threading.Thread(target=read_errors, daemon=True)
    thread.start()
    poster_path = output_path.with_suffix(".jpg")
    try:
        assert process.stdin is not None
        for frame_index in range(total_frames):
            frame = _draw_frame(
                base,
                frame_index=frame_index,
                fps=fps,
                duration=duration,
                title=title,
                subtitle=subtitle,
                colors=colors,
            )
            if frame_index == int(total_frames * 0.62):
                frame.save(poster_path, quality=90)
            process.stdin.write(frame.tobytes())
            if progress and frame_index % max(1, fps // 2) == 0:
                progress(0.03 + 0.93 * frame_index / total_frames, "در حال ساخت فریم‌های موشن")
        process.stdin.close()
    except BrokenPipeError as exc:
        raise MediaError("رمزگذار ویدیو هنگام ساخت موشن متوقف شد.") from exc
    return_code = process.wait()
    thread.join(timeout=2)
    if sound:
        audio_path.unlink(missing_ok=True)
    if return_code != 0:
        raise MediaError("ساخت موشن ناموفق بود.\n" + "".join(errors)[-3000:])
    if progress:
        progress(1.0, "موشن رندر شد")
    return {
        "media": probe_media(output_path),
        "poster": str(poster_path),
        "width": out_width,
        "height": out_height,
        "duration": duration,
    }
