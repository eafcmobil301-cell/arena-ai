"""Independent visual-language renderers for Simorgh directed films.

The editorial renderer in :mod:`film_design` is only one of several visual
languages.  These families intentionally use different staging, image
treatment, typography scale, decoration and motion so that a subject does not
always become the same title-card template with a new colour.
"""

from __future__ import annotations

import math
from typing import Callable

from PIL import Image, ImageDraw, ImageEnhance, ImageOps

from .text_utils import draw_centered_lines, load_font, shape_fa, wrap_text


def _ease(value: float) -> float:
    value = min(1.0, max(0.0, value))
    return 1 - (1 - value) ** 3


def _colors(scene: dict) -> tuple[tuple[int, int, int], ...]:
    design = scene.get("design") or {}
    return (
        tuple(design.get("background") or (18, 18, 18)),
        tuple(design.get("panel") or (40, 40, 40)),
        tuple(design.get("accent") or (220, 80, 60)),
        tuple(design.get("ink") or (245, 245, 245)),
    )


def _font(width: int, ratio: float, weight: str = "black") -> object:
    return load_font(max(16, int(width * ratio)), weight)


def _line_width(draw: ImageDraw.ImageDraw, text: str, font) -> int:
    box = draw.textbbox((0, 0), shape_fa(text), font=font)
    return box[2] - box[0]


def _text(
    image: Image.Image,
    text: str,
    *,
    x: int,
    y: int,
    width: int,
    size: int,
    fill: tuple[int, int, int, int],
    align: str = "right",
    weight: str = "black",
    max_lines: int = 3,
    line_gap: int = 9,
) -> int:
    if not text:
        return y
    draw = ImageDraw.Draw(image, "RGBA")
    font = load_font(max(14, size), weight)
    lines = wrap_text(draw, text, font, width, max_lines=max_lines)
    for line in lines:
        shaped = shape_fa(line)
        box = draw.textbbox((0, 0), shaped, font=font)
        tw, th = box[2] - box[0], box[3] - box[1]
        tx = x - tw if align == "right" else (x - tw // 2 if align == "center" else x)
        draw.text((tx, y), shaped, font=font, fill=fill)
        y += th + line_gap
    return y


def _label(
    draw: ImageDraw.ImageDraw,
    text: str,
    *,
    x: int,
    y: int,
    fill: tuple[int, int, int, int],
    size: int = 13,
    align: str = "left",
) -> None:
    font = load_font(max(10, size), "medium")
    shaped = shape_fa(text)
    if align == "right":
        box = draw.textbbox((0, 0), shaped, font=font)
        x -= box[2] - box[0]
    elif align == "center":
        box = draw.textbbox((0, 0), shaped, font=font)
        x -= (box[2] - box[0]) // 2
    draw.text((x, y), shaped, font=font, fill=fill)


def _photo(
    scene: dict,
    size: tuple[int, int],
    progress: float,
    *,
    mono: bool = False,
    tint: tuple[int, int, int] | None = None,
) -> Image.Image | None:
    path = scene.get("image_path")
    if not path:
        return None
    try:
        from .director import _photo_frame

        image = _photo_frame(str(path), max(16, size[0]), max(16, size[1]), progress).convert("RGB")
        if mono:
            image = ImageOps.grayscale(image).convert("RGB")
        if tint:
            wash = Image.new("RGB", image.size, tint)
            image = Image.blend(image, wash, 0.16)
        return image
    except Exception:
        return None


def _art(image: Image.Image, scene: dict, box: tuple[int, int, int, int], progress: float) -> None:
    from .director import draw_topic_art

    draw_topic_art(
        ImageDraw.Draw(image, "RGBA"),
        str(scene.get("art_category") or "abstract"),
        tuple(int(v) for v in box),
        _colors(scene),
        max(0.0, min(1.0, progress)),
        int(scene.get("style") or 0),
    )


def _gradient(image: Image.Image, start: float, color: tuple[int, int, int], *, horizontal: bool = False) -> None:
    width, height = image.size
    layer = Image.new("RGBA", image.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    length = width if horizontal else height
    begin = int(length * start)
    for index in range(max(1, length - begin)):
        alpha = int(240 * (index / max(1, length - begin)) ** 1.35)
        if horizontal:
            draw.line((begin + index, 0, begin + index, height), fill=(*color, alpha))
        else:
            draw.line((0, begin + index, width, begin + index), fill=(*color, alpha))
    image.alpha_composite(layer)


def _credit(image: Image.Image, scene: dict, *, color: tuple[int, int, int, int], bottom: int) -> None:
    text = str(scene.get("image_credit") or "").strip()
    if not text:
        return
    label = shape_fa(f"منبع: {text}"[:64])
    font = load_font(max(9, int(image.width * 0.011)), "regular")
    draw = ImageDraw.Draw(image, "RGBA")
    box = draw.textbbox((0, 0), label, font=font)
    draw.text((image.width - int(image.width * 0.06) - (box[2] - box[0]), bottom), label, font=font, fill=color)


def _progress(draw: ImageDraw.ImageDraw, scene: dict, index: int, count: int, color: tuple[int, int, int, int]) -> None:
    width, height = draw.im.size
    y = height - max(5, int(height * 0.012))
    draw.rectangle((0, y, width, height), fill=(*color[:3], 40))
    draw.rectangle((0, y, int(width * (index + 1) / max(1, count)), height), fill=color)


def _common_copy(scene: dict) -> tuple[str, str, str, list[str]]:
    return (
        str(scene.get("title") or ""),
        str(scene.get("subtitle") or ""),
        str(scene.get("eyebrow") or "SIMORGH / FILM"),
        list(scene.get("bullets") or []),
    )


def _poster(
    scene: dict,
    *,
    width: int,
    height: int,
    local_time: float,
    scene_index: int,
    scene_count: int,
) -> Image.Image:
    background, panel, accent, ink = _colors(scene)
    design = scene.get("design") or {}
    dark = bool(design.get("dark"))
    paper = (16, 16, 16) if dark else (246, 245, 239)
    paper_panel = (30, 30, 30) if dark else (224, 222, 214)
    foreground = (248, 247, 240) if dark else (10, 10, 10)
    muted = (170, 170, 164) if dark else (90, 88, 82)
    red = (236, 64, 45) if not dark else accent
    image = Image.new("RGBA", (width, height), (*paper, 255))
    draw = ImageDraw.Draw(image, "RGBA")
    title, subtitle, eyebrow, bullets = _common_copy(scene)
    layout = str(scene.get("layout") or "hero")
    vertical = height > width
    appear = _ease(local_time / 0.65)
    margin = int(width * (0.065 if vertical else 0.055))
    top = int(height * 0.055)

    # A compact black masthead, deliberately unlike the cinematic renderer.
    mast_h = int(height * (0.09 if vertical else 0.105))
    draw.rectangle((0, 0, width, mast_h), fill=(5, 5, 5, 255))
    _label(draw, "SIMORGH / EDITORIAL", x=margin, y=int(mast_h * 0.28), fill=(255, 255, 255, 230), size=max(10, width // 76))
    _label(draw, f"ISSUE {scene_index + 1:02d}—{scene_count:02d}", x=width - margin, y=int(mast_h * 0.28), fill=(255, 255, 255, 190), size=max(10, width // 84), align="right")
    draw.rectangle((margin, mast_h + 8, margin + int(width * 0.16 * appear), mast_h + 11), fill=(*red, 255))

    def text_block(x: int, y: int, w: int, *, align: str = "right", ts: float = 0.052, ss: float = 0.020, max_lines: int = 3) -> int:
        return _text(
            image, title, x=x, y=y, width=w, size=max(30, int(width * ts)),
            fill=(*foreground, int(255 * appear)), align=align, max_lines=max_lines,
        ) and _text(
            image, subtitle, x=x, y=y + int(height * 0.20), width=w,
            size=max(15, int(width * ss)), fill=(*muted, int(235 * appear)),
            align=align, weight="regular", max_lines=3,
        )

    if layout in {"photo", "split", "collage"} and scene.get("image_path"):
        if vertical:
            photo_box = (margin, int(height * 0.15), width - margin, int(height * 0.54))
            text_x, text_y, text_w = width // 2, int(height * 0.60) + int((1 - appear) * 24), int(width * 0.86)
            align = "center"
        else:
            photo_box = (margin, int(height * 0.18), int(width * 0.49), int(height * 0.82))
            text_x, text_y, text_w = int(width * 0.93), int(height * 0.29) + int((1 - appear) * 24), int(width * 0.40)
            align = "right"
        photo = _photo(scene, (photo_box[2] - photo_box[0], photo_box[3] - photo_box[1]), local_time / 7, mono=True)
        if photo:
            image.paste(photo, photo_box[:2])
        frame = Image.new("RGBA", (photo_box[2] - photo_box[0], photo_box[3] - photo_box[1]), (0, 0, 0, 0))
        ImageDraw.Draw(frame).rectangle((0, 0, frame.width - 1, frame.height - 1), outline=(*foreground, 170), width=2)
        image.alpha_composite(frame, photo_box[:2])
        _text(image, title, x=text_x, y=text_y, width=text_w, size=max(32, int(width * (0.064 if vertical else 0.048))), fill=(*foreground, int(255 * appear)), align=align, max_lines=3)
        _text(image, subtitle, x=text_x, y=text_y + int(height * 0.17), width=text_w, size=max(15, int(width * 0.020)), fill=(*muted, int(235 * appear)), align=align, weight="regular", max_lines=3)
        _credit(image, scene, color=(*muted, 190), bottom=height - int(height * 0.075))
    elif layout == "quote":
        _label(draw, "FIELD NOTE", x=margin, y=int(height * 0.19), fill=(*red, 230), size=max(11, width // 72))
        draw.rectangle((margin, int(height * 0.27), int(width * (0.30 + 0.28 * appear)), int(height * 0.27) + 5), fill=(*red, 255))
        _text(image, "«" + title + "»", x=int(width * (0.50 if vertical else 0.60)), y=int(height * (0.32 if vertical else 0.31)), width=int(width * (0.84 if vertical else 0.72)), size=max(34, int(width * 0.055)), fill=(*foreground, int(255 * appear)), align="center", max_lines=4)
        _text(image, subtitle, x=int(width * 0.5), y=int(height * 0.70), width=int(width * 0.76), size=max(16, int(width * 0.020)), fill=(*muted, 230), align="center", weight="regular", max_lines=3)
    elif layout == "cards":
        _text(image, title, x=width // 2, y=int(height * 0.19), width=int(width * 0.84), size=max(30, int(width * 0.043)), fill=(*foreground, int(255 * appear)), align="center")
        rows = bullets[:3] or [subtitle or title]
        start = int(height * 0.41)
        row_h = int(height * (0.125 if vertical else 0.14))
        for index, row in enumerate(rows):
            y = start + index * row_h
            reveal = _ease((local_time - 0.15 - index * 0.12) / 0.55)
            draw.line((margin, y, width - margin, y), fill=(*foreground, 75), width=1)
            _label(draw, f"{index + 1:02d}", x=margin, y=y + 11, fill=(*red, int(240 * reveal)), size=max(14, width // 58))
            _text(image, row, x=width - margin, y=y + 9, width=int(width * 0.82), size=max(16, int(width * 0.021)), fill=(*foreground, int(235 * reveal)), align="right", weight="bold", max_lines=2)
    elif layout == "outro":
        block = int(min(width, height) * 0.20)
        cx, cy = width // 2, int(height * 0.30)
        draw.rectangle((cx - block // 2, cy - block // 2, cx + block // 2, cy + block // 2), fill=(5, 5, 5, 255))
        _label(draw, "A", x=cx, y=cy - int(block * 0.36), fill=(255, 255, 255, 255), size=max(50, int(block * 0.76)), align="center")
        _text(image, title, x=width // 2, y=int(height * 0.53), width=int(width * 0.84), size=max(38, int(width * 0.061)), fill=(*foreground, int(255 * appear)), align="center")
        _text(image, subtitle, x=width // 2, y=int(height * 0.70), width=int(width * 0.76), size=max(14, int(width * 0.018)), fill=(*muted, 220), align="center", weight="regular")
    else:
        number = f"{scene_index + 1:02d}"
        if vertical:
            _label(draw, number, x=margin, y=int(height * 0.16), fill=(*foreground, 35), size=max(90, int(width * 0.28)))
            _text(image, title, x=width // 2, y=int(height * 0.29) + int((1 - appear) * 30), width=int(width * 0.86), size=max(39, int(width * 0.079)), fill=(*foreground, int(255 * appear)), align="center")
            _text(image, subtitle, x=width // 2, y=int(height * 0.52), width=int(width * 0.78), size=max(17, int(width * 0.026)), fill=(*muted, 230), align="center", weight="regular")
            art_box = (margin, int(height * 0.64), width - margin, int(height * 0.84))
        else:
            _label(draw, number, x=margin, y=int(height * 0.17), fill=(*foreground, 30), size=max(100, int(min(width, height) * 0.34)))
            _text(image, title, x=int(width * 0.93), y=int(height * 0.28) + int((1 - appear) * 30), width=int(width * 0.45), size=max(40, int(width * 0.055)), fill=(*foreground, int(255 * appear)), align="right")
            _text(image, subtitle, x=int(width * 0.93), y=int(height * 0.58), width=int(width * 0.43), size=max(16, int(width * 0.021)), fill=(*muted, 230), align="right", weight="regular")
            art_box = (margin, int(height * 0.56), int(width * 0.43), int(height * 0.84))
        _art(image, scene, art_box, local_time / 5)
    _label(draw, eyebrow, x=margin, y=height - int(height * 0.077), fill=(*red, 215), size=max(10, width // 86))
    _progress(draw, scene, scene_index, scene_count, red)
    return image.convert("RGB")


def _kinetic(
    scene: dict,
    *,
    width: int,
    height: int,
    local_time: float,
    scene_index: int,
    scene_count: int,
) -> Image.Image:
    background, panel, accent, ink = _colors(scene)
    design = scene.get("design") or {}
    image = Image.new("RGBA", (width, height), (*background, 255))
    draw = ImageDraw.Draw(image, "RGBA")
    title, subtitle, eyebrow, bullets = _common_copy(scene)
    layout = str(scene.get("layout") or "hero")
    vertical = height > width
    appear = _ease(local_time / 0.48)
    margin = int(width * 0.06)
    pulse = 0.5 + 0.5 * math.sin(local_time * 2.3)

    # Sliding colour fields replace the quiet editorial grid.
    band = int(width * (0.19 if vertical else 0.16))
    shift = int((local_time * width * 0.09) % (band * 2))
    for index in range(-2, 10):
        x = index * band * 2 - shift
        draw.polygon([(x, 0), (x + band, 0), (x + int(band * 1.6), height), (x + int(band * 0.6), height)], fill=(*accent, 26 if index % 2 else 48))
    draw.rectangle((0, 0, width, int(height * 0.09)), fill=(*panel, 245))
    _label(draw, "SIMORGH! / KINETIC", x=margin, y=int(height * 0.026), fill=(*ink, 240), size=max(12, width // 58))
    _label(draw, f"{scene_index + 1:02d}:{scene_count:02d}", x=width - margin, y=int(height * 0.027), fill=(*ink, 220), size=max(11, width // 64), align="right")

    if layout == "outro":
        radius = int(min(width, height) * (0.18 + 0.012 * pulse))
        cx, cy = width // 2, int(height * 0.31)
        draw.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), fill=(*accent, 245))
        _label(draw, "A", x=cx, y=cy - int(radius * 0.57), fill=(*background, 255), size=max(70, int(radius * 1.15)), align="center")
        _text(image, title, x=width // 2, y=int(height * 0.56), width=int(width * 0.88), size=max(42, int(width * 0.073)), fill=(*ink, int(255 * appear)), align="center")
        _text(image, subtitle, x=width // 2, y=int(height * 0.75), width=int(width * 0.78), size=max(15, int(width * 0.020)), fill=(*ink, 210), align="center", weight="regular")
    elif layout == "quote":
        mark_size = max(120, int(min(width, height) * 0.40))
        _label(draw, "“", x=margin, y=int(height * 0.09), fill=(*accent, 210), size=mark_size)
        _text(image, title, x=width // 2 + int((1 - appear) * 90), y=int(height * 0.30), width=int(width * 0.84), size=max(40, int(width * 0.066)), fill=(*ink, int(255 * appear)), align="center", max_lines=4)
        _text(image, subtitle, x=width // 2, y=int(height * 0.70), width=int(width * 0.76), size=max(16, int(width * 0.021)), fill=(*ink, 215), align="center", weight="regular")
    elif layout == "cards":
        _text(image, title, x=width // 2, y=int(height * 0.16), width=int(width * 0.88), size=max(36, int(width * 0.054)), fill=(*ink, 255), align="center")
        rows = bullets[:3] or [subtitle or title]
        if vertical:
            start_y, box_h, gap = int(height * 0.39), int(height * 0.12), 12
        else:
            start_y, box_h, gap = int(height * 0.48), int(height * 0.13), 14
        for index, row in enumerate(rows):
            reveal = _ease((local_time - 0.12 - index * 0.13) / 0.5)
            y = start_y + index * (box_h + gap) + int((1 - reveal) * 40)
            x0 = margin + (index % 2) * int(width * 0.035)
            x1 = width - margin - ((index + 1) % 2) * int(width * 0.035)
            draw.rounded_rectangle((x0, y, x1, y + box_h), radius=4, fill=(*panel, int(225 * reveal)))
            draw.rectangle((x0, y, x0 + 9, y + box_h), fill=(*accent, int(255 * reveal)))
            _label(draw, f"{index + 1:02d}", x=x0 + 22, y=y + 14, fill=(*accent, int(245 * reveal)), size=max(15, width // 52))
            _text(image, row, x=x1 - 18, y=y + 17, width=int((x1 - x0) * 0.78), size=max(16, int(width * 0.022)), fill=(*ink, int(240 * reveal)), align="right", weight="bold", max_lines=2)
    else:
        # Hero, feature, chapter, art and image scenes all use kinetic type as
        # the primary image, not a small heading above a generic illustration.
        if scene.get("image_path"):
            photo = _photo(scene, (int(width * (0.38 if vertical else 0.32)), int(height * (0.34 if vertical else 0.50))), local_time / 6)
            if photo:
                photo = ImageOps.expand(photo, border=max(4, width // 130), fill=accent)
                angle = (-7 if scene_index % 2 else 6) + math.sin(local_time * 0.7) * 1.2
                rotated = photo.rotate(angle, resample=Image.Resampling.BICUBIC, expand=True)
                px = int(width * (0.50 if vertical else 0.07))
                py = int(height * (0.16 if vertical else 0.22))
                image.alpha_composite(rotated.convert("RGBA"), (px, py))
        offset = int((1 - appear) * width * 0.28)
        if vertical:
            title_x, title_y, title_w = width // 2 + offset, int(height * 0.53), int(width * 0.90)
            align = "center"
        else:
            title_x, title_y, title_w = int(width * 0.94) + offset, int(height * 0.28), int(width * 0.56)
            align = "right"
        _text(image, title, x=title_x, y=title_y, width=title_w, size=max(45, int(width * (0.084 if vertical else 0.073))), fill=(*ink, int(255 * appear)), align=align, max_lines=3)
        _text(image, subtitle, x=title_x, y=title_y + int(height * 0.24), width=int(title_w * 0.86), size=max(17, int(width * 0.024)), fill=(*ink, int(215 * appear)), align=align, weight="medium", max_lines=3)
        ticker = f" {eyebrow} · {title} · {eyebrow} · {title} "
        _label(draw, ticker, x=width - int((local_time * width * 0.11) % (width * 0.5)), y=height - int(height * 0.12), fill=(*ink, 160), size=max(12, width // 62))
        if not scene.get("image_path"):
            _art(image, scene, (int(width * 0.07), int(height * 0.19), int(width * (0.50 if not vertical else 0.93)), int(height * (0.79 if not vertical else 0.47))), local_time / 4)
    _progress(draw, scene, scene_index, scene_count, accent)
    return image.convert("RGB")


def _documentary(
    scene: dict,
    *,
    width: int,
    height: int,
    local_time: float,
    scene_index: int,
    scene_count: int,
) -> Image.Image:
    background, panel, accent, ink = _colors(scene)
    design = scene.get("design") or {}
    title, subtitle, eyebrow, bullets = _common_copy(scene)
    layout = str(scene.get("layout") or "hero")
    vertical = height > width
    appear = _ease(local_time / 0.85)
    margin = int(width * 0.06)
    photo = _photo(scene, (width, height), local_time / max(2.0, float(scene.get("duration") or 4)), mono=str(design.get("id")) == "noir")
    if photo:
        image = photo.convert("RGBA")
        image = ImageEnhance.Brightness(image).enhance(0.72 if design.get("dark") else 0.88)
    else:
        image = Image.new("RGBA", (width, height), (*background, 255))
        _art(image, scene, (int(width * 0.43), int(height * 0.12), int(width * 0.94), int(height * 0.82)), local_time / 5)
    draw = ImageDraw.Draw(image, "RGBA")
    # Cinematic matte and a long lower-third reading area.
    bar = max(10, int(height * 0.045))
    draw.rectangle((0, 0, width, bar), fill=(0, 0, 0, 255))
    draw.rectangle((0, height - bar, width, height), fill=(0, 0, 0, 255))
    _gradient(image, 0.28 if vertical else 0.30, (4, 4, 5))
    draw = ImageDraw.Draw(image, "RGBA")
    _label(draw, "A FILM BY SIMORGH", x=margin, y=bar + int(height * 0.035), fill=(255, 255, 255, 170), size=max(10, width // 82))
    _label(draw, f"{scene_index + 1:02d} / {scene_count:02d}", x=width - margin, y=bar + int(height * 0.035), fill=(255, 255, 255, 150), size=max(10, width // 86), align="right")
    if layout == "cards":
        entries = bullets[:3] or [subtitle or title]
        y = int(height * (0.48 if vertical else 0.46))
        _text(image, title, x=width - margin, y=y, width=int(width * 0.86), size=max(30, int(width * 0.039)), fill=(255, 255, 255, 245), align="right")
        y += int(height * 0.13)
        for index, entry in enumerate(entries):
            reveal = _ease((local_time - 0.2 - index * 0.12) / 0.6)
            _label(draw, f"{index + 1:02d}", x=margin, y=y + 5, fill=(*accent, int(240 * reveal)), size=max(13, width // 62))
            next_y = _text(image, entry, x=width - margin, y=y, width=int(width * 0.80), size=max(16, int(width * 0.019)), fill=(255, 255, 255, int(230 * reveal)), align="right", weight="regular", max_lines=2)
            y = max(next_y + 12, y + int(height * 0.09))
    elif layout == "quote":
        _text(image, "«" + title + "»", x=width // 2, y=int(height * 0.34) + int((1 - appear) * 24), width=int(width * 0.82), size=max(36, int(width * 0.053)), fill=(255, 255, 255, int(255 * appear)), align="center", max_lines=4)
        draw.rectangle((width // 2 - int(width * 0.08), int(height * 0.67), width // 2 + int(width * 0.08), int(height * 0.67) + 3), fill=(*accent, 230))
        _text(image, subtitle, x=width // 2, y=int(height * 0.71), width=int(width * 0.74), size=max(15, int(width * 0.019)), fill=(255, 255, 255, 205), align="center", weight="regular")
    else:
        line_y = int(height * (0.64 if vertical else 0.62))
        draw.rectangle((width - margin - int(width * 0.11 * appear), line_y, width - margin, line_y + 4), fill=(*accent, 245))
        title_size = max(38, int(width * (0.068 if vertical else 0.050)))
        _text(image, title, x=width - margin, y=line_y + 18 + int((1 - appear) * 28), width=int(width * (0.86 if vertical else 0.67)), size=title_size, fill=(255, 255, 255, int(255 * appear)), align="right", max_lines=3)
        _text(image, subtitle, x=width - margin, y=line_y + int(height * (0.19 if vertical else 0.20)), width=int(width * (0.80 if vertical else 0.59)), size=max(16, int(width * 0.021)), fill=(255, 255, 255, int(210 * appear)), align="right", weight="regular", max_lines=3)
    _label(draw, eyebrow, x=margin, y=height - bar - int(height * 0.055), fill=(*accent, 230), size=max(10, width // 86))
    _credit(image, scene, color=(255, 255, 255, 145), bottom=height - bar - int(height * 0.040))
    _progress(draw, scene, scene_index, scene_count, accent)
    return image.convert("RGB")


def _blueprint(
    scene: dict,
    *,
    width: int,
    height: int,
    local_time: float,
    scene_index: int,
    scene_count: int,
) -> Image.Image:
    background, panel, accent, ink = _colors(scene)
    title, subtitle, eyebrow, bullets = _common_copy(scene)
    layout = str(scene.get("layout") or "hero")
    vertical = height > width
    appear = _ease(local_time / 0.7)
    margin = int(width * 0.06)
    image = Image.new("RGBA", (width, height), (*background, 255))
    draw = ImageDraw.Draw(image, "RGBA")
    grid = max(24, width // 18)
    for x in range(0, width, grid):
        draw.line((x, 0, x, height), fill=(*accent, 25), width=1)
    for y in range(0, height, grid):
        draw.line((0, y, width, y), fill=(*accent, 25), width=1)
    for index in range(0, width, grid * 4):
        draw.line((index, 0, index, height), fill=(*accent, 48), width=1)
    for index in range(0, height, grid * 4):
        draw.line((0, index, width, index), fill=(*accent, 48), width=1)
    draw.rectangle((margin, int(height * 0.11), width - margin, int(height * 0.90)), outline=(*accent, 130), width=2)
    # registration marks
    for x, y, sx, sy in ((margin, int(height * 0.11), 1, 1), (width - margin, int(height * 0.11), -1, 1), (margin, int(height * 0.90), 1, -1), (width - margin, int(height * 0.90), -1, -1)):
        draw.line((x, y, x + sx * 34, y), fill=(*accent, 240), width=3)
        draw.line((x, y, x, y + sy * 34), fill=(*accent, 240), width=3)
    _label(draw, "SIMORGH // VISUAL RESEARCH", x=margin, y=int(height * 0.045), fill=(*accent, 230), size=max(10, width // 80))
    _label(draw, f"FIG.{scene_index + 1:02d}/{scene_count:02d}", x=width - margin, y=int(height * 0.045), fill=(*accent, 220), size=max(10, width // 84), align="right")

    if layout in {"photo", "split", "collage"} and scene.get("image_path"):
        if vertical:
            box = (margin * 2, int(height * 0.17), width - margin * 2, int(height * 0.51))
            ty, th = int(height * 0.57), int(height * 0.26)
        else:
            box = (int(width * 0.09), int(height * 0.20), int(width * 0.54), int(height * 0.72))
            ty, th = int(height * 0.26), int(height * 0.48)
        photo = _photo(scene, (box[2] - box[0], box[3] - box[1]), local_time / 7, mono=True, tint=accent)
        if photo:
            image.paste(photo, box[:2])
        draw.rectangle(box, outline=(*accent, 230), width=2)
        _label(draw, "REFERENCE PLATE", x=box[0], y=box[1] - 23, fill=(*accent, 200), size=max(9, width // 95))
        _text(image, title, x=(width - margin if vertical else int(width * 0.93)), y=ty + int((1 - appear) * 20), width=(int(width * 0.80) if vertical else int(width * 0.34)), size=max(29, int(width * (0.056 if vertical else 0.038))), fill=(*ink, int(255 * appear)), align=("center" if vertical else "right"))
        _text(image, subtitle, x=(width // 2 if vertical else int(width * 0.93)), y=ty + int(height * 0.15), width=(int(width * 0.76) if vertical else int(width * 0.33)), size=max(14, int(width * 0.018)), fill=(*ink, int(200 * appear)), align=("center" if vertical else "right"), weight="regular")
        _credit(image, scene, color=(*accent, 175), bottom=height - int(height * 0.14))
    elif layout == "cards":
        _text(image, title, x=width // 2, y=int(height * 0.17), width=int(width * 0.82), size=max(30, int(width * 0.043)), fill=(*ink, 255), align="center")
        entries = bullets[:3] or [subtitle or title]
        if vertical:
            boxes = [(margin * 2, int(height * (0.35 + i * 0.15)), width - margin * 2, int(height * (0.46 + i * 0.15))) for i in range(len(entries))]
        else:
            gap = int(width * 0.02)
            cw = int((width - margin * 4 - gap * (len(entries) - 1)) / len(entries))
            boxes = [(margin * 2 + i * (cw + gap), int(height * 0.42), margin * 2 + i * (cw + gap) + cw, int(height * 0.70)) for i in range(len(entries))]
        for index, (box, entry) in enumerate(zip(boxes, entries)):
            reveal = _ease((local_time - 0.15 - index * 0.12) / 0.55)
            draw.rectangle(box, fill=(*panel, int(210 * reveal)), outline=(*accent, int(180 * reveal)), width=2)
            _label(draw, f"DATA {index + 1:02d}", x=box[0] + 10, y=box[1] + 10, fill=(*accent, int(235 * reveal)), size=max(10, width // 90))
            _text(image, entry, x=box[2] - 13, y=box[1] + int((box[3] - box[1]) * 0.34), width=(box[2] - box[0]) - 26, size=max(15, int(width * 0.018)), fill=(*ink, int(230 * reveal)), align="right", weight="medium", max_lines=3)
    elif layout == "quote":
        _label(draw, "OBSERVATION", x=width // 2, y=int(height * 0.22), fill=(*accent, 210), size=max(11, width // 76), align="center")
        draw.line((margin * 2, int(height * 0.29), width - margin * 2, int(height * 0.29)), fill=(*accent, 110), width=1)
        _text(image, title, x=width // 2, y=int(height * 0.35), width=int(width * 0.78), size=max(32, int(width * 0.045)), fill=(*ink, int(255 * appear)), align="center", max_lines=4)
        _text(image, subtitle, x=width // 2, y=int(height * 0.69), width=int(width * 0.70), size=max(15, int(width * 0.018)), fill=(*ink, 190), align="center", weight="regular")
    elif layout == "outro":
        cx, cy = width // 2, int(height * 0.30)
        r = int(min(width, height) * 0.12)
        draw.ellipse((cx - r, cy - r, cx + r, cy + r), outline=(*accent, 230), width=3)
        draw.line((cx - r - 20, cy, cx + r + 20, cy), fill=(*accent, 150), width=1)
        draw.line((cx, cy - r - 20, cx, cy + r + 20), fill=(*accent, 150), width=1)
        _text(image, title, x=width // 2, y=int(height * 0.52), width=int(width * 0.80), size=max(36, int(width * 0.054)), fill=(*ink, int(255 * appear)), align="center")
        _text(image, subtitle, x=width // 2, y=int(height * 0.69), width=int(width * 0.72), size=max(14, int(width * 0.018)), fill=(*ink, 190), align="center", weight="regular")
    else:
        if vertical:
            art_box = (margin * 2, int(height * 0.17), width - margin * 2, int(height * 0.49))
            text_x, text_y, text_w = width // 2, int(height * 0.58), int(width * 0.82)
            align = "center"
        else:
            art_box = (int(width * 0.08), int(height * 0.20), int(width * 0.53), int(height * 0.74))
            text_x, text_y, text_w = int(width * 0.93), int(height * 0.28), int(width * 0.35)
            align = "right"
        _art(image, scene, art_box, local_time / 4)
        draw.rectangle(art_box, outline=(*accent, 110), width=1)
        _text(image, title, x=text_x, y=text_y + int((1 - appear) * 22), width=text_w, size=max(30, int(width * (0.057 if vertical else 0.041))), fill=(*ink, int(255 * appear)), align=align)
        _text(image, subtitle, x=text_x, y=text_y + int(height * 0.17), width=text_w, size=max(14, int(width * 0.018)), fill=(*ink, int(200 * appear)), align=align, weight="regular")
        # dimension arrows
        if not vertical:
            y = int(height * 0.79)
            draw.line((art_box[0], y, art_box[2], y), fill=(*accent, 150), width=1)
            draw.line((art_box[0], y - 8, art_box[0], y + 8), fill=(*accent, 200), width=1)
            draw.line((art_box[2], y - 8, art_box[2], y + 8), fill=(*accent, 200), width=1)
            _label(draw, "SUBJECT / PLATE", x=(art_box[0] + art_box[2]) // 2, y=y + 8, fill=(*accent, 180), size=max(9, width // 100), align="center")
    _label(draw, eyebrow, x=margin, y=height - int(height * 0.074), fill=(*accent, 190), size=max(9, width // 94))
    _progress(draw, scene, scene_index, scene_count, accent)
    return image.convert("RGB")


def _collage(
    scene: dict,
    *,
    width: int,
    height: int,
    local_time: float,
    scene_index: int,
    scene_count: int,
) -> Image.Image:
    background, panel, accent, ink = _colors(scene)
    design = scene.get("design") or {}
    title, subtitle, eyebrow, bullets = _common_copy(scene)
    layout = str(scene.get("layout") or "hero")
    vertical = height > width
    appear = _ease(local_time / 0.62)
    margin = int(width * 0.065)
    image = Image.new("RGBA", (width, height), (*background, 255))
    draw = ImageDraw.Draw(image, "RGBA")
    # Cut-paper disks and offset plates.
    for index in range(5):
        radius = int(min(width, height) * (0.16 + index * 0.08))
        cx = int(width * (0.84 - index * 0.03))
        cy = int(height * (0.20 + 0.05 * math.sin(local_time * 0.5 + index)))
        draw.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), outline=(*ink, 22 + index * 8), width=2)
    draw.polygon([(0, int(height * 0.76)), (int(width * 0.35), int(height * 0.58)), (int(width * 0.61), int(height * 0.82)), (width, int(height * 0.64)), (width, height), (0, height)], fill=(*panel, 150))
    _label(draw, "SIMORGH / FIELD NOTES", x=margin, y=int(height * 0.055), fill=(*ink, 190), size=max(10, width // 80))
    _label(draw, f"{scene_index + 1:02d}—{scene_count:02d}", x=width - margin, y=int(height * 0.055), fill=(*ink, 180), size=max(10, width // 84), align="right")

    def photo_sticker(box: tuple[int, int, int, int], angle: float, secondary: bool = False) -> None:
        photo_scene = {**scene, "image_path": scene.get("secondary_image") if secondary else scene.get("image_path")}
        photo = _photo(photo_scene, (box[2] - box[0], box[3] - box[1]), local_time / 7)
        if not photo:
            _art(image, scene, box, local_time / 5)
            return
        framed = ImageOps.expand(photo, border=max(5, width // 100), fill=(250, 248, 240))
        framed = ImageOps.expand(framed, border=2, fill=accent)
        rotated = framed.rotate(angle + math.sin(local_time * 0.4) * 0.6, resample=Image.Resampling.BICUBIC, expand=True)
        image.alpha_composite(rotated.convert("RGBA"), (box[0], box[1]))

    if layout in {"photo", "split", "collage", "hero"} and scene.get("image_path"):
        if vertical:
            photo_sticker((margin, int(height * 0.15), int(width * 0.68), int(height * 0.48)), -4)
            if layout == "collage":
                photo_sticker((int(width * 0.44), int(height * 0.38), int(width * 0.94), int(height * 0.61)), 5, True)
            text_x, text_y, text_w = width // 2, int(height * 0.65), int(width * 0.84)
            align = "center"
        else:
            photo_sticker((int(width * 0.06), int(height * 0.20), int(width * 0.52), int(height * 0.75)), -4)
            if layout == "collage":
                photo_sticker((int(width * 0.37), int(height * 0.15), int(width * 0.65), int(height * 0.45)), 5, True)
            text_x, text_y, text_w = int(width * 0.93), int(height * 0.29), int(width * 0.35)
            align = "right"
        # Ink-on-paper label instead of a floating card.
        _text(image, title, x=text_x, y=text_y + int((1 - appear) * 24), width=text_w, size=max(33, int(width * (0.062 if vertical else 0.044))), fill=(*ink, int(255 * appear)), align=align)
        _text(image, subtitle, x=text_x, y=text_y + int(height * 0.20), width=text_w, size=max(15, int(width * 0.020)), fill=(*ink, int(210 * appear)), align=align, weight="regular")
        _credit(image, scene, color=(*ink, 160), bottom=height - int(height * 0.08))
    elif layout == "cards":
        _text(image, title, x=width // 2, y=int(height * 0.18), width=int(width * 0.84), size=max(32, int(width * 0.046)), fill=(*ink, 255), align="center")
        entries = bullets[:3] or [subtitle or title]
        for index, entry in enumerate(entries):
            reveal = _ease((local_time - 0.12 - index * 0.12) / 0.55)
            if vertical:
                box = (margin + (index % 2) * 14, int(height * (0.39 + index * 0.14)), width - margin - ((index + 1) % 2) * 14, int(height * (0.50 + index * 0.14)))
            else:
                cw = int((width - margin * 2 - 24) / max(1, len(entries)))
                box = (margin + index * (cw + 12), int(height * (0.44 + (index % 2) * 0.035)), margin + index * (cw + 12) + cw, int(height * (0.73 + (index % 2) * 0.035)))
            draw.rounded_rectangle(box, radius=10, fill=(*panel, int(220 * reveal)))
            draw.polygon([(box[0], box[1]), (box[0] + int((box[2] - box[0]) * 0.22), box[1]), (box[0], box[1] + int((box[3] - box[1]) * 0.30))], fill=(*accent, int(220 * reveal)))
            _label(draw, f"{index + 1:02d}", x=box[0] + 14, y=box[1] + 13, fill=(*ink, int(240 * reveal)), size=max(14, width // 56))
            _text(image, entry, x=box[2] - 15, y=box[1] + int((box[3] - box[1]) * 0.36), width=(box[2] - box[0]) - 30, size=max(16, int(width * 0.020)), fill=(*ink, int(235 * reveal)), align="right", weight="bold", max_lines=3)
    elif layout == "quote":
        _text(image, title, x=width // 2, y=int(height * 0.30), width=int(width * 0.82), size=max(36, int(width * 0.056)), fill=(*ink, int(255 * appear)), align="center", max_lines=4)
        _text(image, subtitle, x=width // 2, y=int(height * 0.67), width=int(width * 0.73), size=max(16, int(width * 0.020)), fill=(*ink, 205), align="center", weight="regular")
    elif layout == "outro":
        _art(image, scene, (int(width * 0.56), int(height * 0.16), int(width * 0.93), int(height * 0.68)), local_time / 5)
        _text(image, title, x=int(width * 0.47), y=int(height * 0.33), width=int(width * 0.40), size=max(36, int(width * 0.051)), fill=(*ink, int(255 * appear)), align="right")
        _text(image, subtitle, x=int(width * 0.47), y=int(height * 0.57), width=int(width * 0.38), size=max(15, int(width * 0.018)), fill=(*ink, 205), align="right", weight="regular")
    else:
        if vertical:
            art_box = (margin, int(height * 0.17), width - margin, int(height * 0.53))
            text_x, text_y, text_w = width // 2, int(height * 0.61), int(width * 0.84)
            align = "center"
        else:
            art_box = (int(width * 0.07), int(height * 0.19), int(width * 0.50), int(height * 0.77))
            text_x, text_y, text_w = int(width * 0.93), int(height * 0.31), int(width * 0.39)
            align = "right"
        _art(image, scene, art_box, local_time / 5)
        _text(image, title, x=text_x, y=text_y + int((1 - appear) * 26), width=text_w, size=max(35, int(width * 0.050)), fill=(*ink, int(255 * appear)), align=align)
        _text(image, subtitle, x=text_x, y=text_y + int(height * 0.18), width=text_w, size=max(15, int(width * 0.019)), fill=(*ink, 205), align=align, weight="regular")
    _label(draw, eyebrow, x=margin, y=height - int(height * 0.075), fill=(*ink, 180), size=max(10, width // 88))
    _progress(draw, scene, scene_index, scene_count, accent)
    return image.convert("RGB")


RENDERERS: dict[str, Callable[..., Image.Image]] = {
    "poster": _poster,
    "kinetic": _kinetic,
    "documentary": _documentary,
    "blueprint": _blueprint,
    "collage": _collage,
}


def render_family_scene(
    scene: dict,
    *,
    width: int,
    height: int,
    local_time: float,
    scene_index: int,
    scene_count: int,
) -> Image.Image:
    design = scene.get("design") or {}
    family = str(design.get("family") or "")
    renderer = RENDERERS.get(family)
    if not renderer:
        from .film_design import render_designed_scene

        return render_designed_scene(
            scene,
            width=width,
            height=height,
            local_time=local_time,
            scene_index=scene_index,
            scene_count=scene_count,
        )
    return renderer(
        scene,
        width=width,
        height=height,
        local_time=local_time,
        scene_index=scene_index,
        scene_count=scene_count,
    )
