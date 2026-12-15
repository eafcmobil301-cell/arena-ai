#!/usr/bin/env python3
"""Build the official poster for the 2.5D cinematic cut from a real film frame.

1080x1620 portrait: hero frame from the film itself (no new imagery), a soft
vertical fade into black, gold VANGAR wordmark and the Persian title.
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parent))

from build_cinematic_film import fa  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
FILM = ROOT / "output" / "VANGAR_Shahnameh_E01_2_5D_1080p.mp4"
POSTER = ROOT / "output" / "VANGAR_Shahnameh_E01_2_5D_poster.jpg"
FONTS = ROOT / "assets" / "fonts"

W, H = 1080, 1620
HERO_SEC = 20.5  # Keyumars medium close-up
GOLD = (219, 179, 106)
CREAM = (243, 236, 220)


def frame_at(sec: float, out: Path) -> Path:
    exe = imageio_ffmpeg.get_ffmpeg_exe()
    subprocess.run(
        [
            exe,
            "-y",
            "-loglevel",
            "error",
            "-ss",
            f"{sec}",
            "-i",
            str(FILM),
            "-frames:v",
            "1",
            "-vf",
            "scale=in_range=tv:out_range=full,format=yuvj420p",
            str(out),
        ],
        check=True,
    )
    return out


def main() -> None:
    tmp = ROOT / "output" / "tmp" / "poster_hero.jpg"
    tmp.parent.mkdir(parents=True, exist_ok=True)
    frame_at(HERO_SEC, tmp)

    hero = Image.open(tmp).convert("RGB")
    # crop inside the 2.35:1 picture area only, so no burned-in subtitle leaks in
    top, side = 131, 817
    left = (hero.width - side) // 2
    hero = hero.crop((left, top, left + side, top + side)).resize((W, W), Image.LANCZOS)

    canvas = Image.new("RGB", (W, H), (6, 8, 11))
    canvas.paste(hero, (0, 0))

    # soft fade of the frame into the black lower third
    fade_top = int(W * 0.62)
    overlay = Image.new("L", (W, W), 0)
    od = ImageDraw.Draw(overlay)
    for y in range(fade_top, W):
        od.line([(0, y), (W, y)], fill=int(255 * ((y - fade_top) / (W - fade_top)) ** 1.35))
    black = Image.new("RGB", (W, W), (4, 5, 8))
    canvas.paste(Image.composite(black, hero, overlay), (0, 0))

    # subtle top vignette + grain
    canvas = canvas.filter(ImageFilter.GaussianBlur(0.3))
    arr = np.asarray(canvas).astype(np.float32)
    rng = np.random.default_rng(7)
    arr += rng.normal(0.0, 3.4, arr.shape).astype(np.float32)
    canvas = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))

    draw = ImageDraw.Draw(canvas)
    f_brand = ImageFont.truetype(str(FONTS / "Vazirmatn-Bold.ttf"), 34)
    f_title = ImageFont.truetype(str(FONTS / "Vazirmatn-Black.ttf"), 92)
    f_sub = ImageFont.truetype(str(FONTS / "Vazirmatn-SemiBold.ttf"), 50)
    f_small = ImageFont.truetype(str(FONTS / "Vazirmatn-Medium.ttf"), 30)

    def centered(text: str, font: ImageFont.FreeTypeFont, y: int, fill: tuple[int, int, int]) -> None:
        shaped = fa(text)
        box = draw.textbbox((0, 0), shaped, font=font)
        draw.text(((W - (box[2] - box[0])) / 2 - box[0], y), shaped, font=font, fill=fill)

    draw.text((W / 2 - 118, 1180), "V A N G A R   O R I G I N A L", font=f_brand, fill=GOLD)
    centered("شاهنامه | قسمت اول", f_title, 1236, CREAM)
    centered("کیومرث، نخستین شاه", f_sub, 1360, GOLD)
    centered("برش سینمایی ۲.۵بعدی  ·  ۱۰۸۰p  ·  ۲.۳۵:۱", f_small, 1440, (176, 168, 154))
    centered("فریم‌های AI + حرکت واقعی دوربین", f_small, 1492, (150, 143, 130))

    canvas.save(POSTER, quality=93)
    print(f"[poster] {POSTER}")


if __name__ == "__main__":
    main()
