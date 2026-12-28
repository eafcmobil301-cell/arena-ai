"""Distinct editorial rendering systems for research-directed Simorgh films.

The director chooses one system per subject.  These renderers deliberately do
not share the old dark-gradient scene template: Swiss grids, cinematic noir,
blueprints, botanical paper, kinetic pop, warm documentary and monochrome
editorial films have their own color, type, framing and motion language.
"""

from __future__ import annotations

import math
from typing import Callable

from PIL import Image, ImageDraw, ImageEnhance, ImageOps

from .text_utils import draw_centered_lines, load_font, shape_fa, wrap_text


def _theme(scene: dict) -> dict:
    return scene.get("design") or {}


def _colors(scene: dict) -> tuple[tuple[int, int, int], ...]:
    theme = _theme(scene)
    return (
        tuple(theme.get("background") or (18, 18, 18)),
        tuple(theme.get("panel") or (40, 40, 40)),
        tuple(theme.get("accent") or (220, 80, 60)),
        tuple(theme.get("ink") or (245, 245, 245)),
    )


def _ease(value: float) -> float:
    value = min(1.0, max(0.0, value))
    return 1 - (1 - value) ** 3


def _motion_offset(
    design_id: str, appear: float, width: int, variant: int = 0, motion_variant: int = 0
) -> tuple[int, int]:
    direction = -1 if (variant + motion_variant) % 2 else 1
    if design_id in {"kinetic", "acid"}:
        return int((1 - appear) * width * 0.18 * direction), 0
    if design_id in {"cobalt", "rose"}:
        return int((1 - appear) * width * 0.10 * direction), int((1 - appear) * 22)
    if design_id in {"swiss", "mono"}:
        return 0, int((1 - appear) * 34)
    if design_id == "blueprint":
        return int((1 - appear) * 42), int((1 - appear) * 16)
    return 0, int((1 - appear) * 24)


def _topic_art(draw: ImageDraw.ImageDraw, scene: dict, box: tuple[int, int, int, int], progress: float) -> None:
    from .director import draw_topic_art

    draw_topic_art(
        draw,
        str(scene.get("art_category") or "abstract"),
        box,
        _colors(scene),
        progress,
        int(scene.get("style") or 0),
    )


def _photo(path: str, width: int, height: int, progress: float) -> Image.Image:
    from .director import _photo_frame

    return _photo_frame(path, width, height, progress)


def _shaped(draw: ImageDraw.ImageDraw, xy: tuple[float, float], text: str, font, fill) -> None:
    draw.text(xy, shape_fa(text), font=font, fill=fill)


def _text_block(
    image: Image.Image,
    title: str,
    subtitle: str,
    *,
    x: int,
    y: int,
    max_width: int,
    ink: tuple[int, int, int],
    muted: tuple[int, int, int],
    align: str = "right",
    title_size: int = 52,
    subtitle_size: int = 22,
    alpha: float = 1.0,
    max_title_lines: int = 3,
    scale: float = 1.0,
) -> int:
    draw = ImageDraw.Draw(image, "RGBA")
    title_size = max(22, int(title_size * scale))
    subtitle_size = max(13, int(subtitle_size * scale))
    title_font = load_font(max(24, title_size), "black")
    subtitle_font = load_font(max(14, subtitle_size), "regular")
    title_lines = wrap_text(draw, title, title_font, max_width, max_lines=max_title_lines)
    subtitle_lines = wrap_text(draw, subtitle, subtitle_font, max_width, max_lines=3) if subtitle else []
    if align == "center":
        end = draw_centered_lines(
            draw,
            title_lines,
            center_x=x,
            y=y,
            font=title_font,
            fill=(*ink, int(255 * alpha)),
            line_gap=max(7, title_size // 6),
            shadow=False,
        )
        if subtitle_lines:
            end = draw_centered_lines(
                draw,
                subtitle_lines,
                center_x=x,
                y=end + 12,
                font=subtitle_font,
                fill=(*muted, int(235 * alpha)),
                line_gap=8,
                shadow=False,
            )
        return end
    for line in title_lines:
        shaped = shape_fa(line)
        box = draw.textbbox((0, 0), shaped, font=title_font)
        draw.text((x - (box[2] - box[0]), y), shaped, font=title_font, fill=(*ink, int(255 * alpha)))
        y += (box[3] - box[1]) + max(7, title_size // 6)
    y += 8
    for line in subtitle_lines:
        shaped = shape_fa(line)
        box = draw.textbbox((0, 0), shaped, font=subtitle_font)
        draw.text((x - (box[2] - box[0]), y), shaped, font=subtitle_font, fill=(*muted, int(235 * alpha)))
        y += (box[3] - box[1]) + 8
    return y


def _label(
    draw: ImageDraw.ImageDraw,
    text: str,
    *,
    x: int,
    y: int,
    ink: tuple[int, int, int],
    size: int,
    align: str = "left",
) -> None:
    font = load_font(max(10, size), "medium")
    shaped = shape_fa(text)
    if align == "right":
        box = draw.textbbox((0, 0), shaped, font=font)
        x -= box[2] - box[0]
    draw.text((x, y), shaped, font=font, fill=(*ink, 190))


def _decoration(
    image: Image.Image,
    scene: dict,
    *,
    local_time: float,
    scene_index: int,
) -> None:
    design = _theme(scene)
    design_id = str(design.get("id") or "swiss")
    background, panel, accent, ink = _colors(scene)
    muted = tuple(design.get("muted") or ink)
    width, height = image.size
    draw = ImageDraw.Draw(image, "RGBA")
    if design_id == "swiss":
        draw.rectangle((0, 0, int(width * 0.026), height), fill=(*accent, 255))
        draw.line((int(width * 0.07), int(height * 0.13), int(width * 0.93), int(height * 0.13)), fill=(*ink, 95), width=1)
        for index in range(4):
            x = int(width * (0.70 + index * 0.075))
            draw.line((x, int(height * 0.15), x, int(height * 0.86)), fill=(*ink, 18), width=1)
    elif design_id == "noir":
        bar = int(height * 0.055)
        draw.rectangle((0, 0, width, bar), fill=(0, 0, 0, 255))
        draw.rectangle((0, height - bar, width, height), fill=(0, 0, 0, 255))
        draw.rectangle((int(width * 0.065), int(height * 0.15), int(width * 0.065) + 5, int(height * 0.80)), fill=(*accent, 240))
        for index in range(5):
            yy = int(height * (0.20 + index * 0.12))
            draw.line((int(width * 0.08), yy, int(width * (0.20 + 0.05 * math.sin(local_time + index))), yy), fill=(*ink, 55), width=1)
    elif design_id == "blueprint":
        grid = max(24, width // 18)
        for x in range(0, width, grid):
            draw.line((x, 0, x, height), fill=(*accent, 22), width=1)
        for y in range(0, height, grid):
            draw.line((0, y, width, y), fill=(*accent, 22), width=1)
        draw.rectangle((int(width * 0.05), int(height * 0.12), int(width * 0.95), int(height * 0.88)), outline=(*accent, 80), width=1)
        corner = int(width * 0.05)
        for x, y, sx, sy in ((corner, corner, 1, 1), (width - corner, corner, -1, 1), (corner, height - corner, 1, -1), (width - corner, height - corner, -1, -1)):
            draw.line((x, y, x + sx * 32, y), fill=(*accent, 240), width=3)
            draw.line((x, y, x, y + sy * 32), fill=(*accent, 240), width=3)
    elif design_id == "botanical":
        for index in range(4):
            radius = int(min(width, height) * (0.18 + index * 0.07))
            cx = int(width * (0.82 + 0.03 * math.sin(local_time * 0.5 + index)))
            cy = int(height * 0.20)
            draw.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), outline=(*ink, 24 + index * 8), width=2)
        draw.arc((int(width * 0.03), int(height * 0.45), int(width * 0.62), int(height * 1.15)), 190, 330, fill=(*accent, 130), width=max(2, width // 180))
        for index in range(7):
            x = int(width * (0.08 + index * 0.055))
            y = int(height * 0.82)
            draw.line((x, y, x + int(width * 0.035), y - int(height * 0.12)), fill=(*ink, 45), width=2)
    elif design_id == "kinetic":
        shift = int((local_time * width * 0.035) % (width * 0.30))
        draw.polygon(
            [(0, 0), (int(width * 0.38), 0), (int(width * 0.18), height), (0, height)],
            fill=(*accent, 245),
        )
        for index in range(6):
            x = int(width * 0.62 + index * width * 0.10) - shift
            draw.line((x, 0, x - int(width * 0.16), height), fill=(*ink, 34), width=max(2, width // 140))
        draw.ellipse((int(width * 0.73), int(height * 0.12), int(width * 0.94), int(height * 0.43)), fill=(*panel, 220))
    elif design_id == "desert":
        draw.ellipse((int(width * 0.70), int(height * 0.11), int(width * 0.87), int(height * 0.37)), fill=(*accent, 160))
        draw.polygon(
            [(0, int(height * 0.74)), (int(width * 0.24), int(height * 0.54)), (int(width * 0.47), int(height * 0.76)), (int(width * 0.74), int(height * 0.49)), (width, int(height * 0.70)), (width, height), (0, height)],
            fill=(*panel, 190),
        )
        draw.line((0, int(height * 0.78), width, int(height * 0.68)), fill=(*ink, 55), width=2)
    elif design_id == "mono":
        cell = max(28, width // 14)
        for row in range(7):
            for col in range(13):
                if (row + col + scene_index) % 5 == 0:
                    draw.rectangle((col * cell, int(height * 0.12) + row * cell, (col + 1) * cell, int(height * 0.12) + (row + 1) * cell), fill=(*ink, 10))
        draw.line((int(width * 0.06), int(height * 0.87), int(width * 0.94), int(height * 0.87)), fill=(*ink, 220), width=3)
    elif design_id == "cobalt":
        draw.rectangle((0, 0, width, int(height * 0.10)), fill=(*accent, 255))
        draw.rectangle((0, int(height * 0.10), width, int(height * 0.12)), fill=(*panel, 255))
        for index in range(3):
            yy = int(height * (0.26 + index * 0.20))
            draw.line((int(width * 0.05), yy, int(width * 0.95), yy), fill=(*ink, 45), width=2)
        draw.ellipse((int(width * 0.72), int(height * 0.57), int(width * 0.94), int(height * 0.86)), outline=(*accent, 220), width=max(3, width // 120))
    elif design_id == "acid":
        draw.polygon(
            [(0, 0), (int(width * 0.27), 0), (int(width * 0.11), int(height * 0.18)), (0, int(height * 0.18))],
            fill=(*accent, 245),
        )
        for index in range(9):
            x = int(width * (0.08 + index * 0.11))
            draw.line((x, int(height * 0.15), x, int(height * 0.90)), fill=(*ink, 32), width=2)
        draw.rectangle((int(width * 0.63), int(height * 0.14), int(width * 0.92), int(height * 0.23)), fill=(*accent, 240))
    elif design_id == "rose":
        draw.polygon(
            [(0, 0), (int(width * 0.48), 0), (int(width * 0.26), int(height * 0.36)), (0, int(height * 0.58))],
            fill=(*panel, 230),
        )
        for index in range(5):
            radius = int(min(width, height) * (0.16 + index * 0.07))
            cx, cy = int(width * 0.82), int(height * 0.67)
            draw.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), outline=(*ink, 48), width=2)
        draw.line((int(width * 0.06), int(height * 0.86), int(width * 0.94), int(height * 0.86)), fill=(*accent, 210), width=5)
    elif design_id == "sepia":
        draw.rectangle((int(width * 0.04), int(height * 0.05), int(width * 0.96), int(height * 0.95)), outline=(*ink, 80), width=2)
        for index in range(12):
            yy = int(height * (0.12 + index * 0.065))
            draw.line((int(width * 0.05), yy, int(width * 0.16), yy), fill=(*ink, 55), width=1)
        draw.line((int(width * 0.19), int(height * 0.06), int(width * 0.19), int(height * 0.94)), fill=(*accent, 130), width=2)
        draw.ellipse((int(width * 0.70), int(height * 0.12), int(width * 0.89), int(height * 0.39)), outline=(*accent, 150), width=3)
    else:  # electric violet
        for index in range(8):
            radius = int(min(width, height) * (0.10 + index * 0.055))
            cx = int(width * 0.78)
            cy = int(height * 0.37)
            draw.arc((cx - radius, cy - radius, cx + radius, cy + radius), 95, 290, fill=(*accent, max(20, 100 - index * 9)), width=2)
        draw.polygon(
            [(0, int(height * 0.78)), (int(width * 0.34), int(height * 0.56)), (int(width * 0.62), int(height * 0.82)), (width, int(height * 0.61)), (width, height), (0, height)],
            fill=(*panel, 150),
        )
    _ = muted


def _image_panel(
    image: Image.Image,
    scene: dict,
    box: tuple[int, int, int, int],
    progress: float,
    *,
    accent: tuple[int, int, int],
    frame: bool = True,
) -> None:
    x0, y0, x1, y1 = [int(value) for value in box]
    width, height = max(16, x1 - x0), max(16, y1 - y0)
    path = scene.get("image_path")
    video_path = scene.get("video_path")
    photo = None
    if video_path:
        from .video_frames import video_frame

        seconds = float(scene.get("_render_time") or 0.0)
        photo = video_frame(str(video_path), seconds, width, height)
    if photo is None and path:
        photo = _photo(str(path), width, height, progress)
    if photo is not None:
        design_id = str(_theme(scene).get("id") or "")
        if design_id in {"noir", "mono"}:
            photo = ImageOps.grayscale(photo).convert("RGB")
        elif design_id in {"swiss", "botanical", "desert"}:
            photo = ImageEnhance.Color(photo).enhance(0.78)
        image.paste(photo, (x0, y0))
        overlay = Image.new("RGBA", (width, height), (*accent, 20))
        image.alpha_composite(overlay, (x0, y0))
    else:
        draw = ImageDraw.Draw(image, "RGBA")
        draw.rectangle(box, fill=(*accent, 24))
        _topic_art(draw, scene, (x0 + 10, y0 + 10, x1 - 10, y1 - 10), progress)
    if frame:
        draw = ImageDraw.Draw(image, "RGBA")
        draw.rectangle(box, outline=(*accent, 210), width=max(2, image.width // 300))


def _credit(image: Image.Image, scene: dict, *, right: int, bottom: int) -> None:
    text = str(scene.get("image_credit") or "").strip()
    if not text:
        return
    muted = tuple(_theme(scene).get("muted") or (130, 130, 130))
    font = load_font(max(9, int(image.width * 0.011)), "regular")
    label = shape_fa(f"منبع تصویر: {text}"[:60])
    box = ImageDraw.Draw(image).textbbox((0, 0), label, font=font)
    ImageDraw.Draw(image, "RGBA").text(
        (right - (box[2] - box[0]), bottom - (box[3] - box[1])),
        label,
        font=font,
        fill=(*muted, 200),
    )


def render_designed_scene(
    scene: dict,
    *,
    width: int,
    height: int,
    local_time: float,
    scene_index: int,
    scene_count: int,
) -> Image.Image:
    """Render one frame in the scene's chosen editorial design system."""
    design = _theme(scene)
    design_id = str(design.get("id") or "swiss")
    if design.get("family"):
        from .film_families import render_family_scene

        return render_family_scene(
            scene,
            width=width,
            height=height,
            local_time=local_time,
            scene_index=scene_index,
            scene_count=scene_count,
        )
    scene = {**scene, "_render_time": local_time}
    background, panel, accent, ink = _colors(scene)
    muted = tuple(design.get("muted") or ink)
    type_scale = float(scene.get("type_scale") or 1.0)
    variant = int(scene.get("variant") or 0)
    motion_variant = int(scene.get("motion_variant") or 0)
    image = Image.new("RGBA", (width, height), (*background, 255))
    _decoration(image, scene, local_time=local_time, scene_index=scene_index)
    draw = ImageDraw.Draw(image, "RGBA")
    appear = _ease(local_time / 0.72)
    offset_x, offset_y = _motion_offset(design_id, appear, width, variant, motion_variant)
    margin = int(width * 0.07)
    top = int(height * 0.065)
    layout = str(scene.get("layout") or "hero")
    title = str(scene.get("title") or "")
    subtitle = str(scene.get("subtitle") or "")
    eyebrow = str(scene.get("eyebrow") or design.get("name") or "Simorgh")
    vertical = height > width

    def text_block(*args, **kwargs):
        kwargs.setdefault("scale", type_scale)
        return _text_block(*args, **kwargs)

    # Each design has its own masthead, not one common video template.
    if design_id == "swiss":
        _label(draw, "SIMORGH / STUDIO", x=margin, y=top, ink=ink, size=max(10, width // 76))
        _label(draw, f"{scene_index + 1:02d} — {scene_count:02d}", x=width - margin, y=top, ink=ink, size=max(10, width // 76), align="right")
    elif design_id == "noir":
        _label(draw, "A FILM BY SIMORGH", x=width // 2 - int(width * 0.08), y=top, ink=muted, size=max(10, width // 86))
        draw.rectangle((margin, int(height * 0.12), margin + int(width * 0.07), int(height * 0.12) + 3), fill=(*accent, 255))
    elif design_id == "blueprint":
        _label(draw, "SIMORGH // VISUAL RESEARCH", x=margin, y=top, ink=accent, size=max(10, width // 84))
        _label(draw, f"FRAME {scene_index + 1:02d}/{scene_count:02d}", x=width - margin, y=top, ink=accent, size=max(10, width // 84), align="right")
    elif design_id == "kinetic":
        _label(draw, "SIMORGH!", x=margin, y=top, ink=ink, size=max(13, width // 55))
        _label(draw, f"{scene_index + 1:02d}/{scene_count:02d}", x=width - margin, y=top, ink=ink, size=max(11, width // 70), align="right")
    else:
        _label(draw, "سیمرغ / فیلم موضوعی", x=margin, y=top, ink=muted, size=max(10, width // 82))
        _label(draw, f"{scene_index + 1:02d} / {scene_count:02d}", x=width - margin, y=top, ink=muted, size=max(10, width // 82), align="right")

    if layout == "hero":
        if vertical:
            mode = variant % 3
            if mode == 1:
                art_box = (0, int(height * 0.47), width, height)
                text_y = int(height * 0.17) + offset_y
            elif mode == 2:
                art_box = (0, 0, width, height)
                text_y = int(height * 0.63) + offset_y
            else:
                art_box = (int(width * 0.09) + offset_x, int(height * 0.16), int(width * 0.91) + offset_x, int(height * 0.49))
                text_y = int(height * 0.58) + offset_y
            _image_panel(
                image, scene, art_box, min(1.0, local_time / 5),
                accent=accent, frame=bool(scene.get("image_path")) and mode != 2,
            )
            if mode == 2:
                draw.rectangle((0, int(height * 0.57), width, height), fill=(*background, 228))
            text_block(
                image,
                title,
                subtitle or str(_theme(scene).get("name") or ""),
                x=width // 2 + offset_x,
                y=text_y,
                max_width=int(width * 0.84),
                ink=ink,
                muted=muted,
                align="center",
                title_size=max(40, int(width * 0.085)),
                subtitle_size=max(18, int(width * 0.029)),
                alpha=appear,
            )
        else:
            if design_id in {"swiss", "mono", "kinetic"} or not scene.get("image_path"):
                mode = variant % 4
                if mode == 2:
                    text_x, text_y, text_width = width // 2 + offset_x, int(height * 0.25) + offset_y, int(width * 0.82)
                    align = "center"
                    art_box = (int(width * 0.16), int(height * 0.55), int(width * 0.84), int(height * 0.87))
                elif mode == 3:
                    text_x, text_y, text_width = int(width * 0.47) + offset_x, int(height * 0.28) + offset_y, int(width * 0.39)
                    align = "right"
                    art_box = (int(width * 0.57), int(height * 0.20), int(width * 0.93), int(height * 0.80))
                else:
                    text_x, text_y, text_width = int(width * 0.91) + offset_x, int(height * 0.28) + offset_y, int(width * 0.58)
                    align = "right"
                    art_box = (
                        (int(width * 0.07), int(height * 0.56), int(width * 0.52), int(height * 0.84))
                        if design_id in {"swiss", "mono"} and mode == 0
                        else (int(width * 0.06), int(height * 0.22), int(width * 0.40), int(height * 0.78))
                    )
                text_block(
                    image,
                    title,
                    subtitle,
                    x=text_x,
                    y=text_y,
                    max_width=text_width,
                    ink=ink,
                    muted=muted,
                    align=align,
                    title_size=max(46, int(width * (0.070 if design_id != "kinetic" else 0.082))),
                    subtitle_size=max(19, int(width * 0.024)),
                    alpha=appear,
                )
                _topic_art(ImageDraw.Draw(image, "RGBA"), scene, art_box, min(1.0, local_time / 5))
            else:
                mode = variant % 4
                if mode == 1:
                    art_box = (int(width * 0.43), int(height * 0.19), int(width * 0.93), int(height * 0.84))
                    text_x, text_width = int(width * 0.38), int(width * 0.33)
                elif mode == 2:
                    art_box = (0, 0, int(width * 0.66), height)
                    text_x, text_width = int(width * 0.94), int(width * 0.28)
                elif mode == 3:
                    art_box = (0, 0, width, height)
                    text_x, text_width = int(width * 0.91), int(width * 0.40)
                else:
                    art_box = (int(width * 0.07), int(height * 0.19), int(width * 0.57), int(height * 0.84))
                    text_x, text_width = int(width * 0.92), int(width * 0.35)
                _image_panel(
                    image, scene, art_box, min(1.0, local_time / 6),
                    accent=accent, frame=mode != 2 and mode != 3,
                )
                if mode == 3:
                    draw.rectangle(
                        (0, int(height * 0.56), width, height),
                        fill=(*background, 232),
                    )
                text_block(
                    image,
                    title,
                    subtitle,
                    x=text_x + offset_x,
                    y=(int(height * 0.64) if mode == 3 else int(height * 0.30)) + offset_y,
                    max_width=text_width,
                    ink=ink,
                    muted=muted,
                    align="right",
                    title_size=max(42, int(width * 0.057)),
                    subtitle_size=max(18, int(width * 0.022)),
                    alpha=appear,
                )
        _label(draw, eyebrow, x=margin if design_id != "kinetic" else width - margin, y=height - int(height * 0.085), ink=accent, size=max(10, width // 82), align="left" if design_id != "kinetic" else "right")

    elif layout in {"photo", "split", "collage"}:
        if layout == "photo":
            mode = variant % 3
            if vertical:
                if mode == 1:
                    art_box = (0, int(height * 0.47), width, height)
                    text_y = int(height * 0.18) + offset_y
                elif mode == 2:
                    art_box = (0, 0, width, height)
                    text_y = int(height * 0.66) + offset_y
                else:
                    art_box = (0, 0, width, int(height * 0.64))
                    text_y = int(height * 0.68) + offset_y
                _image_panel(image, scene, art_box, min(1.0, local_time / 7), accent=accent, frame=False)
                if mode == 2:
                    draw.rectangle((0, int(height * 0.60), width, height), fill=(*background, 224))
                text_block(
                    image, title, subtitle,
                    x=width // 2 + offset_x, y=text_y,
                    max_width=int(width * 0.84), ink=ink, muted=muted, align="center",
                    title_size=max(36, int(width * 0.070)), subtitle_size=max(18, width // 44), alpha=appear,
                )
            else:
                if mode == 1:
                    art_box = (int(width * 0.34), 0, width, height)
                    text_x, text_width = int(width * 0.29), int(width * 0.25)
                elif mode == 2:
                    art_box = (0, 0, width, height)
                    text_x, text_width = int(width * 0.93), int(width * 0.30)
                else:
                    art_box = (0, 0, int(width * 0.66), height)
                    text_x, text_width = int(width * 0.93), int(width * 0.29)
                _image_panel(image, scene, art_box, min(1.0, local_time / 7), accent=accent, frame=False)
                if mode == 2:
                    draw.rectangle((int(width * 0.64), 0, width, height), fill=(*background, 230))
                text_block(
                    image, title, subtitle,
                    x=text_x + offset_x, y=int(height * 0.31) + offset_y,
                    max_width=text_width, ink=ink, muted=muted, align="right",
                    title_size=max(38, int(width * 0.051)), subtitle_size=max(17, int(width * 0.020)), alpha=appear,
                )
        elif layout == "split":
            mode = variant % 3
            if vertical:
                if mode == 1:
                    art_box = (int(width * 0.07), int(height * 0.46), int(width * 0.93), int(height * 0.87))
                    text_y = int(height * 0.17) + offset_y
                else:
                    art_box = (int(width * 0.07), int(height * 0.15), int(width * 0.93), int(height * 0.52))
                    text_y = int(height * 0.61) + offset_y
                _image_panel(image, scene, art_box, min(1.0, local_time / 7), accent=accent)
                text_block(
                    image, title, subtitle,
                    x=width // 2 + offset_x, y=text_y,
                    max_width=int(width * 0.84), ink=ink, muted=muted, align="center",
                    title_size=max(36, int(width * 0.066)), subtitle_size=max(18, width // 44), alpha=appear,
                )
            else:
                if mode == 2:
                    art_box = (int(width * 0.06), int(height * 0.13), int(width * 0.94), int(height * 0.56))
                    text_x, text_y, text_width = int(width * 0.91), int(height * 0.64), int(width * 0.42)
                else:
                    if mode == 1:
                        art_box = (int(width * 0.46), int(height * 0.18), int(width * 0.94), int(height * 0.84))
                        text_x, text_width = int(width * 0.40), int(width * 0.35)
                    else:
                        art_box = (int(width * 0.06), int(height * 0.18), int(width * 0.54), int(height * 0.84))
                        text_x, text_width = int(width * 0.92), int(width * 0.35)
                    text_y = int(height * 0.29) + offset_y
                _image_panel(image, scene, art_box, min(1.0, local_time / 7), accent=accent)
                if scene.get("secondary_image"):
                    if mode == 1:
                        small = (int(width * 0.08), int(height * 0.17), int(width * 0.25), int(height * 0.39))
                    else:
                        small = (int(width * 0.42), int(height * 0.17), int(width * 0.59), int(height * 0.39))
                    old = scene.get("image_path")
                    scene = {**scene, "image_path": scene.get("secondary_image")}
                    _image_panel(image, scene, small, min(1.0, local_time / 7), accent=accent)
                    scene["image_path"] = old
                text_block(
                    image, title, subtitle,
                    x=text_x + offset_x, y=text_y,
                    max_width=text_width, ink=ink, muted=muted, align="right",
                    title_size=max(38, int(width * 0.049)), subtitle_size=max(17, int(width * 0.021)), alpha=appear,
                )
        else:  # collage
            mode = variant % 3
            if vertical:
                _image_panel(image, scene, (0, 0, width, int(height * 0.42)), min(1.0, local_time / 7), accent=accent, frame=False)
                second = {**scene, "image_path": scene.get("secondary_image") or scene.get("image_path")}
                _image_panel(image, second, (0, int(height * 0.42), width, int(height * 0.63)), min(1.0, local_time / 8), accent=accent, frame=False)
                text_block(
                    image, title, subtitle,
                    x=width // 2 + offset_x, y=int(height * 0.69) + offset_y,
                    max_width=int(width * 0.84), ink=ink, muted=muted, align="center",
                    title_size=max(34, int(width * 0.065)), subtitle_size=max(17, width // 46), alpha=appear,
                )
            else:
                split = (0.56, 0.68, 0.62)[mode]
                if mode == 1:
                    first = (int(width * (1 - split)), 0, width, height)
                    second_box = (0, 0, int(width * (1 - split)), int(height * 0.48))
                    text_box = (0, int(height * 0.48), int(width * (1 - split)), height)
                    text_x = int(width * (1 - split) - width * 0.05)
                    text_width = int(width * 0.29)
                else:
                    first = (0, 0, int(width * split), height)
                    second_box = (int(width * split), 0, width, int(height * 0.48))
                    text_box = (int(width * split), int(height * 0.48), width, height)
                    text_x = int(width * 0.93)
                    text_width = int(width * 0.31)
                _image_panel(image, scene, first, min(1.0, local_time / 7), accent=accent, frame=False)
                second = {**scene, "image_path": scene.get("secondary_image") or scene.get("image_path")}
                _image_panel(image, second, second_box, min(1.0, local_time / 8), accent=accent, frame=False)
                draw.rectangle(text_box, fill=(*panel, 255))
                text_block(
                    image, title, subtitle,
                    x=text_x + offset_x, y=int(height * 0.55) + offset_y,
                    max_width=text_width, ink=ink, muted=muted, align="right",
                    title_size=max(34, int(width * 0.045)), subtitle_size=max(16, int(width * 0.019)), alpha=appear,
                )
        _label(draw, eyebrow, x=margin, y=height - int(height * 0.075), ink=accent, size=max(10, width // 85))
        _credit(image, scene, right=width - margin, bottom=height - int(height * 0.035))

    elif layout in {"art", "chapter", "feature"}:
        if vertical:
            art_box = (int(width * 0.08), int(height * 0.14), int(width * 0.92), int(height * 0.54))
            _image_panel(image, scene, art_box, min(1.0, local_time / 5), accent=accent, frame=layout != "chapter")
            text_block(
                image, title, subtitle,
                x=width // 2 + offset_x, y=int(height * 0.62) + offset_y,
                max_width=int(width * 0.84), ink=ink, muted=muted, align="center",
                title_size=max(36, int(width * 0.066)), subtitle_size=max(18, int(width * 0.027)), alpha=appear,
            )
        else:
            art_box = (int(width * 0.06), int(height * 0.17), int(width * 0.50), int(height * 0.84))
            if layout == "chapter":
                number = f"{scene_index:02d}"
                font = load_font(max(100, int(min(width, height) * 0.37)), "black")
                draw.text((int(width * 0.04), int(height * 0.13)), number, font=font, fill=(*accent, 44))
            _image_panel(image, scene, art_box, min(1.0, local_time / 5), accent=accent, frame=layout == "art")
            text_block(
                image, title, subtitle,
                x=int(width * 0.92) + offset_x, y=int(height * 0.29) + offset_y,
                max_width=int(width * 0.40), ink=ink, muted=muted, align="right",
                title_size=max(40, int(width * 0.051)), subtitle_size=max(18, int(width * 0.022)), alpha=appear,
            )
        _label(draw, eyebrow, x=margin, y=height - int(height * 0.08), ink=accent, size=max(10, width // 84))
        _credit(image, scene, right=width - margin, bottom=height - int(height * 0.035))

    elif layout == "quote":
        if scene.get("image_path"):
            _image_panel(image, scene, (0, 0, width, height), min(1.0, local_time / 8), accent=accent, frame=False)
            wash = Image.new("RGBA", (width, height), (*background, 198 if design.get("dark") else 210))
            image.alpha_composite(wash)
        quote_font = load_font(max(80, int(min(width, height) * 0.25)), "black")
        draw.text((int(width * 0.07), int(height * 0.14)), "“", font=quote_font, fill=(*accent, 190))
        text_block(
            image,
            title,
            subtitle,
            x=width // 2 + offset_x,
            y=int(height * (0.31 if not vertical else 0.35)) + offset_y,
            max_width=int(width * 0.80),
            ink=ink,
            muted=muted,
            align="center",
            title_size=max(38, int(width * (0.060 if not vertical else 0.073))),
            subtitle_size=max(18, int(width * 0.023)),
            alpha=appear,
            max_title_lines=4,
        )
        _label(draw, eyebrow, x=width // 2, y=height - int(height * 0.10), ink=accent, size=max(10, width // 82), align="right")
        _credit(image, scene, right=width - margin, bottom=height - int(height * 0.035))

    elif layout == "cards":
        text_block(
            image,
            title,
            subtitle,
            x=width // 2 + offset_x,
            y=int(height * 0.17) + offset_y,
            max_width=int(width * 0.85),
            ink=ink,
            muted=muted,
            align="center",
            title_size=max(34, int(width * 0.047)),
            subtitle_size=max(16, int(width * 0.020)),
            alpha=appear,
        )
        bullets = list(scene.get("bullets") or [])[:3]
        if not bullets:
            bullets = [subtitle or title]
        if vertical:
            card_w = width - margin * 2
            card_h = int(height * 0.105)
            gap = 12
            start_y = int(height * 0.44)
            boxes = [(margin, start_y + i * (card_h + gap), margin + card_w, start_y + i * (card_h + gap) + card_h) for i in range(len(bullets))]
        else:
            gap = int(width * 0.018)
            card_w = int((width - margin * 2 - gap * max(0, len(bullets) - 1)) / max(1, len(bullets)))
            card_h = int(height * 0.32)
            start_y = int(height * 0.53)
            boxes = [(margin + i * (card_w + gap), start_y, margin + i * (card_w + gap) + card_w, start_y + card_h) for i in range(len(bullets))]
        for index, (box, bullet) in enumerate(zip(boxes, bullets)):
            card_appear = _ease((local_time - 0.18 - index * 0.12) / 0.65)
            x0, y0, x1, y1 = box
            y0 += int((1 - card_appear) * 35)
            y1 += int((1 - card_appear) * 35)
            draw.rounded_rectangle(
                (x0, y0, x1, y1),
                radius=4 if design_id in {"swiss", "mono"} else 18,
                fill=(*panel, int((170 if design.get("dark") else 145) * card_appear)),
                outline=(*ink, int(70 * card_appear)),
                width=1,
            )
            _label(draw, f"{index + 1:02d}", x=x0 + 16, y=y0 + 14, ink=accent, size=max(14, width // 55))
            font = load_font(max(16, int(width * (0.021 if not vertical else 0.034))), "bold")
            lines = wrap_text(draw, bullet, font, (x1 - x0) - 32, max_lines=3 if vertical else 4)
            text_y = y0 + int((y1 - y0) * (0.36 if vertical else 0.38))
            for line in lines:
                shaped = shape_fa(line)
                draw.text((x0 + 16, text_y), shaped, font=font, fill=(*ink, int(235 * card_appear)))
                b = draw.textbbox((0, 0), shaped, font=font)
                text_y += (b[3] - b[1]) + 8
        _label(draw, eyebrow, x=margin, y=height - int(height * 0.075), ink=accent, size=max(10, width // 84))

    else:  # outro
        outro_mode = variant % 3
        cx = width // 2 if outro_mode == 0 else int(width * 0.26)
        cy = int(height * (0.30 if outro_mode == 1 else 0.34))
        radius = int(min(width, height) * (0.13 if outro_mode == 0 else 0.09))
        if outro_mode:
            _topic_art(
                ImageDraw.Draw(image, "RGBA"), scene,
                (int(width * 0.45), int(height * 0.15), int(width * 0.94), int(height * 0.76)),
                min(1.0, local_time / 5),
            )
        if design_id in {"swiss", "mono"}:
            draw.rectangle((cx - radius, cy - radius, cx + radius, cy + radius), outline=(*ink, 230), width=max(3, width // 200))
            draw.line((cx - radius, cy - radius, cx + radius, cy + radius), fill=(*accent, 240), width=max(3, width // 200))
        elif design_id == "blueprint":
            draw.polygon([(cx, cy - radius), (cx + radius, cy), (cx, cy + radius), (cx - radius, cy)], outline=(*accent, 240))
            draw.line((cx - radius, cy, cx + radius, cy), fill=(*accent, 240), width=2)
        else:
            draw.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), outline=(*accent, 235), width=max(3, width // 200))
            inner = int(radius * 0.45)
            draw.ellipse((cx - inner, cy - inner, cx + inner, cy + inner), fill=(*accent, 210))
        text_x = width // 2 + offset_x if outro_mode == 0 else int(width * 0.40) + offset_x
        text_width = int(width * (0.82 if outro_mode == 0 else 0.37))
        text_block(
            image,
            title,
            subtitle,
            x=text_x,
            y=int(height * (0.56 if outro_mode != 2 else 0.30)) + offset_y,
            max_width=text_width,
            ink=ink,
            muted=muted,
            align="center" if outro_mode == 0 else "right",
            title_size=max(40, int(width * 0.062)),
            subtitle_size=max(16, int(width * 0.020)),
            alpha=appear,
        )
        _label(draw, eyebrow, x=width // 2, y=height - int(height * 0.11), ink=accent, size=max(10, width // 82), align="right")

    # A discreet progress mark; its form follows the visual system.
    rail_y = height - max(8, int(height * 0.014))
    if design_id == "kinetic":
        draw.rectangle((0, rail_y, width, height), fill=(*ink, 45))
        draw.rectangle((0, rail_y, int(width * (scene_index + 1) / scene_count), height), fill=(*accent, 255))
    else:
        segment = width / scene_count
        for index in range(scene_count):
            fill = (*accent, 230) if index == scene_index else (*ink, 42)
            draw.rectangle((int(index * segment), rail_y, int((index + 1) * segment) - 2, rail_y + 2), fill=fill)
    return image.convert("RGB")