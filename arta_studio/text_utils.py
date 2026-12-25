"""Persian text, digit and typography helpers."""

from __future__ import annotations

import re
from functools import lru_cache
from pathlib import Path

import arabic_reshaper
from bidi.algorithm import get_display
from PIL import ImageFont

from .config import FONT_DIR

_PERSIAN_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")


def normalize_digits(text: str) -> str:
    return (text or "").translate(_PERSIAN_DIGITS)


def clean_text(text: str) -> str:
    return re.sub(r"\s+", " ", normalize_digits(text)).strip()


def shape_fa(text: str) -> str:
    """Shape Persian/Arabic script for Pillow, preserving Latin/number runs."""
    if not text:
        return ""
    return get_display(arabic_reshaper.reshape(text))


@lru_cache(maxsize=64)
def load_font(size: int, weight: str = "regular") -> ImageFont.FreeTypeFont:
    names = {
        "black": ["Vazirmatn-Black.ttf", "Vazirmatn-ExtraBold.ttf", "Vazirmatn-Bold.ttf"],
        "bold": ["Vazirmatn-Bold.ttf", "Vazirmatn-SemiBold.ttf", "Vazirmatn-Regular.ttf"],
        "medium": ["Vazirmatn-Medium.ttf", "Vazirmatn-Regular.ttf"],
        "regular": ["Vazirmatn-Regular.ttf", "Vazirmatn-Medium.ttf"],
    }
    for name in names.get(weight, names["regular"]):
        path = FONT_DIR / name
        if path.exists():
            return ImageFont.truetype(str(path), size=size)
    return ImageFont.load_default()


def text_width(draw, text: str, font: ImageFont.FreeTypeFont) -> float:
    shaped = shape_fa(text)
    box = draw.textbbox((0, 0), shaped, font=font, stroke_width=0)
    return float(box[2] - box[0])


def wrap_text(draw, text: str, font: ImageFont.FreeTypeFont, max_width: int, max_lines: int = 4) -> list[str]:
    """Word-wrap logical-order text; returned lines are still logical order."""
    lines: list[str] = []
    for paragraph in (text or "").splitlines() or [""]:
        words = paragraph.split()
        if not words:
            continue
        current = words[0]
        for word in words[1:]:
            candidate = f"{current} {word}"
            if text_width(draw, candidate, font) <= max_width:
                current = candidate
            else:
                lines.append(current)
                current = word
        lines.append(current)
    if len(lines) > max_lines:
        kept = lines[:max_lines]
        kept[-1] = kept[-1].rstrip(" .،") + "…"
        return kept
    return lines


def draw_centered_lines(
    draw,
    lines: list[str],
    *,
    center_x: int,
    y: int,
    font: ImageFont.FreeTypeFont,
    fill,
    line_gap: int = 12,
    stroke_width: int = 0,
    stroke_fill=None,
    shadow: bool = True,
) -> int:
    """Draw shaped lines and return the y coordinate below the block."""
    for line in lines:
        shaped = shape_fa(line)
        box = draw.textbbox((0, 0), shaped, font=font, stroke_width=stroke_width)
        width = box[2] - box[0]
        height = box[3] - box[1]
        x = int(center_x - width / 2)
        if shadow:
            draw.text((x + 2, y + 3), shaped, font=font, fill=(0, 0, 0, 120), stroke_width=stroke_width)
        draw.text(
            (x, y),
            shaped,
            font=font,
            fill=fill,
            stroke_width=stroke_width,
            stroke_fill=stroke_fill,
        )
        y += height + line_gap
    return y


def find_font_file(weight: str = "regular") -> Path:
    for name in (
        "Vazirmatn-Bold.ttf" if weight == "bold" else "Vazirmatn-Regular.ttf",
        "Vazirmatn-Regular.ttf",
        "Vazirmatn-Bold.ttf",
    ):
        path = FONT_DIR / name
        if path.exists():
            return path
    raise FileNotFoundError("Vazirmatn font not found")
