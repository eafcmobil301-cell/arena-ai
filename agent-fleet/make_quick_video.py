#!/usr/bin/env python3
"""Render a real, lightweight MP4 motion-graphic clip with Pillow + ffmpeg.

This is a fallback for Agent environments without a native video model.  It
never pretends to be AI-generated footage; it is a real rendered animation.
"""
from __future__ import annotations

import argparse
import math
import subprocess
import sys
from pathlib import Path

try:
    from PIL import Image, ImageDraw, ImageFont
except Exception as exc:  # pragma: no cover - reported to the Agent
    raise SystemExit(f"Pillow is required: {type(exc).__name__}: {exc}")

try:
    import imageio_ffmpeg
except Exception as exc:  # pragma: no cover - reported to the Agent
    raise SystemExit(f"imageio-ffmpeg is required: {type(exc).__name__}: {exc}")


def load_font(size: int):
    for candidate in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ):
        if Path(candidate).is_file():
            return ImageFont.truetype(candidate, size)
    return ImageFont.load_default()


def render(args: argparse.Namespace) -> Path:
    output = Path(args.output).resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    width, height = args.width, args.height
    frames = max(1, int(args.duration * args.fps))
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    command = [
        ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{width}x{height}",
        "-r", str(args.fps), "-i", "-", "-an",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
        str(output),
    ]
    title_font = load_font(max(24, width // 22))
    small_font = load_font(max(16, width // 48))
    process = subprocess.Popen(command, stdin=subprocess.PIPE)
    assert process.stdin is not None
    for index in range(frames):
        t = index / max(1, frames - 1)
        image = Image.new("RGB", (width, height))
        pixels = image.load()
        for y in range(height):
            ratio = y / max(1, height - 1)
            r = int(13 + 45 * ratio)
            g = int(20 + 24 * ratio)
            b = int(45 + 60 * (1 - ratio))
            for x in range(width):
                pixels[x, y] = (r, g, b)
        draw = ImageDraw.Draw(image)
        sun_x = int(width * (0.18 + 0.64 * t))
        sun_y = int(height * 0.24)
        draw.ellipse((sun_x - 42, sun_y - 42, sun_x + 42, sun_y + 42), fill=(245, 190, 84))
        draw.polygon(
            [(0, height), (0, int(height * 0.74)), (int(width * 0.2), int(height * 0.48)),
             (int(width * 0.36), height), (int(width * 0.54), int(height * 0.56)),
             (int(width * 0.76), height), (width, int(height * 0.66)), (width, height)],
            fill=(23, 33, 53),
        )
        bird_x = int(width * (0.2 + 0.6 * t))
        bird_y = int(height * (0.35 + 0.06 * math.sin(t * math.pi * 4)))
        flap = int(18 + 16 * math.sin(t * math.pi * 8))
        draw.polygon(
            [(bird_x - 70, bird_y + flap), (bird_x - 20, bird_y), (bird_x, bird_y + 6),
             (bird_x + 22, bird_y), (bird_x + 74, bird_y - flap), (bird_x + 38, bird_y + 16),
             (bird_x, bird_y + 20), (bird_x - 38, bird_y + 16)],
            fill=(185, 135, 65),
        )
        draw.text((32, 28), args.title, font=title_font, fill=(248, 239, 216))
        draw.text((34, height - 48), args.subtitle, font=small_font, fill=(215, 205, 180))
        process.stdin.write(image.tobytes())
    process.stdin.close()
    if process.wait() != 0 or not output.is_file() or output.stat().st_size < 1000:
        raise RuntimeError("ffmpeg did not create a valid non-empty MP4")
    return output


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", default="output/simorgh-agent/simorgh-motion.mp4")
    parser.add_argument("--title", default="SIMORGH")
    parser.add_argument("--subtitle", default="Real motion-graphic render - not AI footage")
    parser.add_argument("--duration", type=float, default=6.0)
    parser.add_argument("--fps", type=int, default=24)
    parser.add_argument("--width", type=int, default=960)
    parser.add_argument("--height", type=int, default=540)
    args = parser.parse_args()
    path = render(args)
    print(f"REAL_VIDEO_CREATED {path} bytes={path.stat().st_size}")


if __name__ == "__main__":
    main()