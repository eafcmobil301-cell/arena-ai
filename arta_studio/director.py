"""Autonomous multi-scene video director for ARTA Studio.

Turns one high-level sentence into a storyboard, animated scenes, transitions,
typography and an original soundtrack.  It is intentionally offline and does
not pretend to be a photorealistic text-to-video diffusion model.
"""

from __future__ import annotations

import math
import re
import subprocess
import threading
from pathlib import Path

from PIL import Image, ImageDraw

from .config import TMP_DIR
from .media import MediaError, ProgressCallback, ffmpeg_exe, probe_media
from .motion import PALETTES, _background, _ease_out, _render_dimensions
from .music_synth import generate_music
from .text_utils import clean_text, draw_centered_lines, load_font, shape_fa, wrap_text


def _scene(
    layout: str,
    title: str,
    subtitle: str = "",
    *,
    eyebrow: str = "",
    bullets: list[str] | None = None,
    icon: str = "spark",
    palette: str = "violet",
    duration: float = 3.2,
) -> dict:
    return {
        "layout": layout,
        "title": title,
        "subtitle": subtitle,
        "eyebrow": eyebrow,
        "bullets": bullets or [],
        "icon": icon,
        "palette": palette,
        "duration": duration,
    }


def capabilities_storyboard() -> list[dict]:
    return [
        _scene("hero", "آرتا", "از یک جمله، تا یک ویدیوی کامل", eyebrow="AUTONOMOUS CREATIVE AGENT", icon="spark", palette="violet", duration=3.8),
        _scene("feature", "می‌فهمم", "فارسی · English · فرمان صوتی", eyebrow="01 / UNDERSTAND", icon="mic", palette="ocean", duration=3.0),
        _scene("cards", "می‌سازم و ادیت می‌کنم", "از ایده تا خروجی قابل انتشار", eyebrow="02 / CREATE", bullets=["موشن چندصحنه‌ای", "برش و زیرنویس", "ری‌فریم و حذف سکوت"], icon="layers", palette="violet", duration=3.8),
        _scene("feature", "می‌شنوم", "ریتم، بلندی، سکوت و رنگ صدا", eyebrow="03 / LISTEN", icon="wave", palette="ocean", duration=3.0),
        _scene("feature", "تصویر و لوگو می‌سازم", "پوستر · کاور · SVG و PNG", eyebrow="04 / DESIGN", icon="image", palette="sunset", duration=3.0),
        _scene("terminal", "ابزارها را به کار می‌گیرم", "Search · Music · FFmpeg · GitHub", eyebrow="05 / CONNECT", bullets=["search.web", "music.mix", "github.import"], icon="code", palette="gold", duration=3.6),
        _scene("outro", "یک دستور بده.", "ARTA STUDIO · LOCAL-FIRST", eyebrow="ساخته‌شده با آرتا", icon="logo", palette="violet", duration=3.4),
    ]


def _topic_from_prompt(prompt: str) -> str:
    text = clean_text(prompt)
    text = re.sub(
        r"\b(بساز|درست کن|تولید کن|create|make|generate)\b|یه |یک |ویدیو|ویدئو|کلیپ|موشن گرافیک|موشن‌گرافیک|خفن|حرفه‌ای|لوکس|با|از|در مورد|درباره|معرفی|کن|بکن",
        " ",
        text,
        flags=re.I,
    )
    text = re.sub(r"\s+", " ", text).strip(" .،:؛!؟")
    return text[:90] or "ایدهٔ تو"


def build_storyboard(
    prompt: str,
    *,
    aspect: str = "16:9",
    total_duration: float | None = None,
    headline: str | None = None,
    subject: str | None = None,
) -> list[dict]:
    lowered = prompt.lower()
    capability_request = any(
        word in lowered for word in ("قابلیت", "خودت", "خودتو", "خودش", "خودشو", "آرتا", "arta")
    ) and any(word in lowered for word in ("معرفی", "قابلیت", "خودت", "خودتو", "خودش", "خودشو"))
    if capability_request:
        scenes = capabilities_storyboard()
        if headline:
            scenes[0]["title"] = clean_text(headline)[:80]
            scenes[-1]["title"] = clean_text(headline)[:80]
    elif headline or subject:
        brand = clean_text(subject or _topic_from_prompt(prompt))[:90] or "برند تو"
        title = clean_text(headline or brand)[:80]
        scenes = [
            _scene(
                "hero",
                title,
                brand,
                eyebrow="ARTA / BRAND FILM",
                icon="spark",
                palette="violet",
                duration=3.6,
            ),
            _scene(
                "feature",
                brand,
                "یک معرفی کوتاه، مدرن و به‌یادماندنی",
                eyebrow="01 / BRAND",
                icon="spark",
                palette="ocean",
                duration=3.2,
            ),
            _scene(
                "cards",
                "قصهٔ برند، در چند قاب",
                "",
                eyebrow="02 / STORY",
                bullets=[title, brand, "طراحی و حرکت"],
                icon="layers",
                palette="sunset",
                duration=3.6,
            ),
            _scene(
                "feature",
                "یک انتخاب متفاوت",
                "ساخته‌شده از روی دستور تو",
                eyebrow="03 / IDENTITY",
                icon="image",
                palette="gold",
                duration=3.0,
            ),
            _scene(
                "outro",
                title,
                brand,
                eyebrow="ARTA STUDIO",
                icon="logo",
                palette="violet",
                duration=3.2,
            ),
        ]
    else:
        topic = _topic_from_prompt(prompt)
        supplied = [part.strip() for part in re.split(r"\n+|\s*\|\|\s*", prompt) if part.strip()]
        if len(supplied) <= 1:
            supplied = [part.strip() for part in re.split(r"[।.!?؛;]", prompt) if len(part.strip()) > 8]
        content = supplied[:4]
        if not content:
            content = [topic]
        scenes = [
            _scene("hero", topic, "یک روایت کوتاه، ساخته‌شده از دستور تو", eyebrow="ARTA / AUTO-DIRECTED", icon="spark", palette="violet", duration=3.6),
        ]
        palettes = ["ocean", "sunset", "gold", "violet"]
        layouts = ["feature", "cards", "feature", "terminal"]
        for index, part in enumerate(content):
            title = clean_text(part)
            if len(title) > 62:
                title = title[:62].rstrip() + "…"
            scenes.append(
                _scene(
                    layouts[index % len(layouts)],
                    title,
                    "",
                    eyebrow=f"{index + 1:02d} / STORY",
                    bullets=[f"فصل {index + 1}", "حرکت و ریتم", "تایپوگرافی"],
                    icon=["spark", "layers", "image", "code"][index % 4],
                    palette=palettes[index % len(palettes)],
                    duration=3.2,
                )
            )
        scenes.append(
            _scene("outro", "ساخته‌شده با آرتا", "یک دستور دیگر هم بده", eyebrow="ARTA STUDIO", icon="logo", palette="violet", duration=3.0)
        )
    if total_duration:
        total_duration = min(45.0, max(8.0, float(total_duration)))
        current = sum(scene["duration"] for scene in scenes)
        scale = total_duration / current
        for scene in scenes:
            scene["duration"] = max(1.8, scene["duration"] * scale)
    return scenes


def draw_icon(draw: ImageDraw.ImageDraw, kind: str, box: tuple[int, int, int, int], color, width: int = 4) -> None:
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    cx, cy = x0 + w / 2, y0 + h / 2
    if kind == "play":
        draw.rounded_rectangle(box, radius=int(w * 0.2), outline=color, width=width)
        draw.polygon([(x0 + w * 0.40, y0 + h * 0.28), (x0 + w * 0.40, y0 + h * 0.72), (x0 + w * 0.72, y0 + h * 0.50)], fill=color)
    elif kind == "mic":
        draw.rounded_rectangle((cx - w * 0.15, y0 + h * 0.10, cx + w * 0.15, y0 + h * 0.60), radius=int(w * 0.15), outline=color, width=width)
        draw.arc((cx - w * 0.29, y0 + h * 0.28, cx + w * 0.29, y0 + h * 0.73), 0, 180, fill=color, width=width)
        draw.line((cx, y0 + h * 0.72, cx, y0 + h * 0.88), fill=color, width=width)
        draw.line((cx - w * 0.18, y0 + h * 0.88, cx + w * 0.18, y0 + h * 0.88), fill=color, width=width)
    elif kind == "wave":
        for index in range(7):
            heights = [0.24, 0.48, 0.72, 0.95, 0.66, 0.42, 0.22]
            x = x0 + w * (0.10 + index * 0.13)
            hh = h * heights[index]
            draw.line((x, cy - hh / 2, x, cy + hh / 2), fill=color, width=width + 1)
    elif kind == "image":
        draw.rounded_rectangle(box, radius=int(w * 0.10), outline=color, width=width)
        draw.ellipse((x0 + w * 0.17, y0 + h * 0.18, x0 + w * 0.35, y0 + h * 0.36), fill=color)
        draw.polygon([(x0 + w * 0.12, y0 + h * 0.80), (x0 + w * 0.40, y0 + h * 0.48), (x0 + w * 0.57, y0 + h * 0.68), (x0 + w * 0.72, y0 + h * 0.45), (x0 + w * 0.90, y0 + h * 0.80)], fill=color)
    elif kind == "code":
        draw.arc((x0 + w * 0.04, cy - h * 0.24, x0 + w * 0.45, cy + h * 0.24), 90, 270, fill=color, width=width)
        draw.arc((x1 - w * 0.45, cy - h * 0.24, x1 - w * 0.04, cy + h * 0.24), 270, 90, fill=color, width=width)
        draw.line((cx + w * 0.13, y0 + h * 0.16, cx - w * 0.13, y1 - h * 0.16), fill=color, width=width)
    elif kind == "layers":
        for index in range(3):
            inset = (0.10, 0.23, 0.36)[index]
            yy = y0 + h * (0.20 + index * 0.23)
            points = [(cx, yy), (x1 - w * inset, yy + h * 0.13), (cx, yy + h * 0.26), (x0 + w * inset, yy + h * 0.13), (cx, yy)]
            draw.line(points, fill=color, width=width)
    elif kind == "logo":
        draw.polygon([(cx, y0 + h * 0.08), (x1 - w * 0.12, y1 - h * 0.18), (cx, y1 - h * 0.35), (x0 + w * 0.12, y1 - h * 0.18)], outline=color)
        draw.line((cx, y0 + h * 0.08, cx, y1 - h * 0.35), fill=color, width=width)
        draw.line((x0 + w * 0.12, y1 - h * 0.18, x1 - w * 0.12, y1 - h * 0.18), fill=color, width=width)
    elif kind == "bird":
        # Stylized bird: body, wing, beak and tail.
        draw.ellipse((x0 + w * 0.22, y0 + h * 0.30, x0 + w * 0.72, y0 + h * 0.78), outline=color, width=width)
        draw.arc((x0 + w * 0.30, y0 + h * 0.40, x0 + w * 0.76, y0 + h * 0.90), 195, 335, fill=color, width=width)
        draw.polygon([(x0 + w * 0.70, y0 + h * 0.42), (x1 - w * 0.06, y0 + h * 0.52), (x0 + w * 0.70, y0 + h * 0.60)], fill=color)
        draw.line((x0 + w * 0.28, y0 + h * 0.65, x0 + w * 0.06, y0 + h * 0.82), fill=color, width=width)
        draw.line((x0 + w * 0.36, y0 + h * 0.72, x0 + w * 0.18, y1 - h * 0.06), fill=color, width=width)
        draw.ellipse((x0 + w * 0.58, y0 + h * 0.32, x0 + w * 0.67, y0 + h * 0.41), fill=color)
    elif kind == "leaf":
        draw.ellipse((x0 + w * 0.16, y0 + h * 0.10, x1 - w * 0.10, y1 - h * 0.22), outline=color, width=width)
        draw.line((x0 + w * 0.22, y1 - h * 0.12, x1 - w * 0.18, y0 + h * 0.20), fill=color, width=width)
    elif kind == "heart":
        draw.polygon([(cx, y1 - h * 0.12), (x0 + w * 0.10, cy), (x0 + w * 0.20, y0 + h * 0.18), (cx, y0 + h * 0.42), (x1 - w * 0.20, y0 + h * 0.18), (x1 - w * 0.10, cy)], outline=color)
        draw.line((cx, y0 + h * 0.42, cx, y1 - h * 0.12), fill=color, width=width)
    else:  # spark
        draw.polygon(
            [(cx, y0), (cx + w * 0.10, cy - h * 0.10), (x1, cy), (cx + w * 0.10, cy + h * 0.10), (cx, y1), (cx - w * 0.10, cy + h * 0.10), (x0, cy), (cx - w * 0.10, cy - h * 0.10)],
            fill=color,
        )


def _base_scene(scene: dict, width: int, height: int, seconds: float) -> Image.Image:
    colors = PALETTES.get(scene.get("palette"), PALETTES["violet"])
    image = _background(width, height, colors)
    draw = ImageDraw.Draw(image, "RGBA")
    accent, light = colors[2], colors[3]
    for index in range(3):
        phase = seconds * (0.45 + index * 0.12) + index * 2.1
        cx = int(width * (0.20 + index * 0.30 + 0.05 * math.sin(phase)))
        cy = int(height * (0.22 + 0.18 * math.cos(phase * 0.9)))
        radius = int(min(width, height) * (0.24 + index * 0.04))
        draw.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), fill=(*accent, 15 + index * 3))
    horizon = int(height * 0.68)
    for index in range(10):
        y = horizon + int((index * 61 + seconds * 20) % max(1, int(height * 0.35)))
        if y < height:
            draw.line((0, y, width, y), fill=(255, 255, 255, 12), width=1)
    for index in range(-6, 8):
        draw.line((width // 2, horizon, width // 2 + index * int(width * 0.15), height), fill=(255, 255, 255, 10), width=1)
    for index in range(22):
        x = (index * 101 + 29) % width
        y = int((index * 137 + 31 - seconds * (5 + index % 4) * 4) % height)
        size = 1 + index % 3
        draw.ellipse((x, y, x + size, y + size), fill=(255, 255, 255, 40 + index * 4 % 70))
    return image


def _text_block(
    image: Image.Image,
    title: str,
    subtitle: str,
    *,
    x: int,
    y: int,
    max_width: int,
    align: str = "center",
    title_size: int = 54,
    subtitle_size: int = 24,
    alpha: float = 1.0,
) -> int:
    draw = ImageDraw.Draw(image, "RGBA")
    title_font = load_font(title_size, "black")
    subtitle_font = load_font(subtitle_size, "regular")
    title_lines = wrap_text(draw, title, title_font, max_width, max_lines=3)
    subtitle_lines = wrap_text(draw, subtitle, subtitle_font, max_width, max_lines=3) if subtitle else []
    if align == "center":
        end_y = draw_centered_lines(
            draw,
            title_lines,
            center_x=x,
            y=y,
            font=title_font,
            fill=(255, 255, 255, int(255 * alpha)),
            line_gap=10,
            shadow=False,
        )
        if subtitle_lines:
            end_y = draw_centered_lines(
                draw,
                subtitle_lines,
                center_x=x,
                y=end_y + 12,
                font=subtitle_font,
                fill=(255, 255, 255, int(200 * alpha)),
                line_gap=8,
                shadow=False,
            )
        return end_y
    for line in title_lines:
        shaped = shape_fa(line)
        box = draw.textbbox((0, 0), shaped, font=title_font)
        tw, th = box[2] - box[0], box[3] - box[1]
        draw.text((x - tw, y), shaped, font=title_font, fill=(255, 255, 255, int(255 * alpha)))
        y += th + 10
    y += 8
    for line in subtitle_lines:
        shaped = shape_fa(line)
        box = draw.textbbox((0, 0), shaped, font=subtitle_font)
        tw, th = box[2] - box[0], box[3] - box[1]
        draw.text((x - tw, y), shaped, font=subtitle_font, fill=(255, 255, 255, int(195 * alpha)))
        y += th + 8
    return y


def _render_scene(
    scene: dict,
    *,
    width: int,
    height: int,
    local_time: float,
    scene_index: int,
    scene_count: int,
) -> Image.Image:
    image = _base_scene(scene, width, height, local_time)
    draw = ImageDraw.Draw(image, "RGBA")
    colors = PALETTES.get(scene.get("palette"), PALETTES["violet"])
    accent, light = colors[2], colors[3]
    appear = _ease_out(local_time / 0.7)
    margin = int(width * 0.07)
    top = int(height * 0.065)

    brand_font = load_font(max(11, int(width * 0.014)), "medium")
    draw.text((margin, top), "ARTA / DIRECTOR", font=brand_font, fill=(255, 255, 255, 150))
    counter = f"{scene_index + 1:02d} — {scene_count:02d}"
    counter_box = draw.textbbox((0, 0), counter, font=brand_font)
    draw.text((width - margin - (counter_box[2] - counter_box[0]), top), counter, font=brand_font, fill=(255, 255, 255, 130))

    layout = scene["layout"]
    if layout == "hero":
        icon_size = int(min(width, height) * 0.14)
        icon_box = (width // 2 - icon_size // 2, int(height * 0.19), width // 2 + icon_size // 2, int(height * 0.19) + icon_size)
        draw.ellipse((icon_box[0] - 22, icon_box[1] - 22, icon_box[2] + 22, icon_box[3] + 22), fill=(*accent, 35), outline=(*light, 80), width=2)
        draw_icon(draw, scene["icon"], icon_box, (*light, int(235 * appear)), width=max(3, width // 240))
        _text_block(
            image,
            scene["title"],
            scene["subtitle"],
            x=width // 2,
            y=int(height * 0.43) + int((1 - appear) * 40),
            max_width=int(width * 0.83),
            title_size=max(42, int(width * 0.074)),
            subtitle_size=max(20, int(width * 0.026)),
            alpha=appear,
        )
        eyebrow_font = load_font(max(11, int(width * 0.014)), "medium")
        shaped = shape_fa(scene["eyebrow"])
        box = draw.textbbox((0, 0), shaped, font=eyebrow_font)
        draw.text(((width - (box[2] - box[0])) / 2, height * 0.84), shaped, font=eyebrow_font, fill=(*light, 190))

    elif layout == "feature":
        vertical = height > width
        icon_size = int(min(width, height) * (0.28 if vertical else 0.32))
        icon_center_x = width // 2 if vertical else int(width * 0.25)
        icon_center_y = int(height * 0.29) if vertical else height // 2
        pulse = 1 + 0.04 * math.sin(local_time * 3)
        radius = int(icon_size * 0.62 * pulse)
        draw.ellipse(
            (icon_center_x - radius, icon_center_y - radius, icon_center_x + radius, icon_center_y + radius),
            fill=(*accent, 26),
            outline=(*light, 75),
            width=2,
        )
        icon_box = (
            icon_center_x - icon_size // 2,
            icon_center_y - icon_size // 2,
            icon_center_x + icon_size // 2,
            icon_center_y + icon_size // 2,
        )
        draw_icon(draw, scene["icon"], icon_box, (*light, 235), width=max(4, width // 200))
        if vertical:
            _text_block(
                image,
                scene["title"],
                scene["subtitle"],
                x=width // 2,
                y=int(height * 0.56),
                max_width=int(width * 0.84),
                title_size=max(34, int(width * 0.064)),
                subtitle_size=max(18, int(width * 0.028)),
                alpha=appear,
            )
        else:
            _text_block(
                image,
                scene["title"],
                scene["subtitle"],
                x=int(width * 0.90),
                y=int(height * 0.34),
                max_width=int(width * 0.52),
                align="right",
                title_size=max(34, int(width * 0.049)),
                subtitle_size=max(18, int(width * 0.022)),
                alpha=appear,
            )

    elif layout == "cards":
        _text_block(
            image,
            scene["title"],
            scene["subtitle"],
            x=width // 2,
            y=int(height * 0.17),
            max_width=int(width * 0.85),
            title_size=max(32, int(width * 0.045)),
            subtitle_size=max(17, int(width * 0.021)),
            alpha=appear,
        )
        bullets = (scene.get("bullets") or [])[:3]
        vertical = height > width
        if vertical:
            card_width = width - margin * 2
            card_height = int(height * 0.105)
            gap = 13
            start_y = int(height * 0.45)
            for index, bullet in enumerate(bullets):
                card_appear = _ease_out((local_time - 0.22 - index * 0.13) / 0.65)
                x = margin
                y = start_y + index * (card_height + gap) + int((1 - card_appear) * 35)
                draw.rounded_rectangle(
                    (x, y, x + card_width, y + card_height),
                    radius=18,
                    fill=(255, 255, 255, int(17 * card_appear)),
                    outline=(255, 255, 255, int(45 * card_appear)),
                    width=1,
                )
                number_font = load_font(max(18, int(width * 0.036)), "black")
                draw.text((x + 18, y + card_height // 2 - 15), f"0{index + 1}", font=number_font, fill=(*light, int(180 * card_appear)))
                bullet_font = load_font(max(18, int(width * 0.035)), "bold")
                lines = wrap_text(draw, bullet, bullet_font, card_width - 115, max_lines=2)
                text_y = y + int(card_height * 0.25)
                for line in lines:
                    shaped = shape_fa(line)
                    b = draw.textbbox((0, 0), shaped, font=bullet_font)
                    draw.text((x + card_width - 22 - (b[2] - b[0]), text_y), shaped, font=bullet_font, fill=(255, 255, 255, int(235 * card_appear)))
                    text_y += (b[3] - b[1]) + 8
        else:
            gap = int(width * 0.025)
            card_width = int((width - margin * 2 - gap * 2) / 3)
            card_height = int(height * 0.34)
            start_y = int(height * 0.50)
            for index, bullet in enumerate(bullets):
                delay = index * 0.13
                card_appear = _ease_out((local_time - 0.22 - delay) / 0.65)
                x = margin + index * (card_width + gap)
                y = start_y + int((1 - card_appear) * 45)
                draw.rounded_rectangle(
                    (x, y, x + card_width, y + card_height),
                    radius=20,
                    fill=(255, 255, 255, int(17 * card_appear)),
                    outline=(255, 255, 255, int(45 * card_appear)),
                    width=1,
                )
                number_font = load_font(max(20, int(width * 0.032)), "black")
                draw.text((x + 18, y + 16), f"0{index + 1}", font=number_font, fill=(*light, int(180 * card_appear)))
                bullet_font = load_font(max(17, int(width * 0.022)), "bold")
                lines = wrap_text(draw, bullet, bullet_font, card_width - 36, max_lines=3)
                draw_centered_lines(
                    draw,
                    lines,
                    center_x=x + card_width // 2,
                    y=y + int(card_height * 0.45),
                    font=bullet_font,
                    fill=(255, 255, 255, int(235 * card_appear)),
                    line_gap=8,
                    shadow=False,
                )

    elif layout == "terminal":
        window = (margin, int(height * 0.18), width - margin, int(height * 0.80))
        draw.rounded_rectangle(window, radius=22, fill=(5, 7, 13, 205), outline=(255, 255, 255, 42), width=1)
        draw.rounded_rectangle((window[0], window[1], window[2], window[1] + 46), radius=22, fill=(255, 255, 255, 16))
        for index, color in enumerate(((255, 105, 115), (255, 200, 90), (90, 220, 160))):
            draw.ellipse((window[0] + 18 + index * 22, window[1] + 17, window[0] + 28 + index * 22, window[1] + 27), fill=(*color, 220))
        mono = load_font(max(14, int(width * 0.019)), "medium")
        lines = ["$ arta run --autonomous", *scene.get("bullets", []), "✓ render completed"]
        y = window[1] + 72
        for index, line in enumerate(lines):
            reveal = _ease_out((local_time - 0.25 - index * 0.22) / 0.4)
            if reveal <= 0:
                continue
            display = line[: int(len(line) * reveal)]
            color_fill = (*light, 225) if index == 0 else (190, 255, 214, 220) if "✓" in line else (220, 224, 238, 205)
            draw.text((window[0] + 26, y), display, font=mono, fill=color_fill)
            y += int(height * 0.085)
        _text_block(
            image,
            scene["title"],
            scene["subtitle"],
            x=width // 2,
            y=int(height * 0.84),
            max_width=int(width * 0.85),
            title_size=max(20, int(width * 0.027)),
            subtitle_size=max(14, int(width * 0.016)),
            alpha=appear,
        )

    else:  # outro
        icon_size = int(min(width, height) * 0.20)
        box = (width // 2 - icon_size // 2, int(height * 0.19), width // 2 + icon_size // 2, int(height * 0.19) + icon_size)
        draw_icon(draw, "logo", box, (*light, int(245 * appear)), width=max(4, width // 190))
        _text_block(
            image,
            scene["title"],
            scene["subtitle"],
            x=width // 2,
            y=int(height * 0.52),
            max_width=int(width * 0.82),
            title_size=max(38, int(width * 0.060)),
            subtitle_size=max(16, int(width * 0.019)),
            alpha=appear,
        )
        eyebrow_font = load_font(max(11, int(width * 0.014)), "medium")
        shaped = shape_fa(scene["eyebrow"])
        b = draw.textbbox((0, 0), shaped, font=eyebrow_font)
        draw.text(((width - (b[2] - b[0])) / 2, height * 0.82), shaped, font=eyebrow_font, fill=(255, 255, 255, 150))

    rail_y = height - max(12, int(height * 0.018))
    segment_width = width / scene_count
    for index in range(scene_count):
        color = (*light, 220) if index == scene_index else (255, 255, 255, 35)
        draw.rectangle((int(index * segment_width), rail_y, int((index + 1) * segment_width) - 2, rail_y + 3), fill=color)
    return image.convert("RGB")


def create_directed_video(
    output_path: Path,
    *,
    prompt: str,
    aspect: str = "16:9",
    total_duration: float | None = None,
    sound: bool = True,
    headline: str | None = None,
    subject: str | None = None,
    progress: ProgressCallback | None = None,
) -> dict:
    scenes = build_storyboard(
        prompt,
        aspect=aspect,
        total_duration=total_duration,
        headline=headline,
        subject=subject,
    )
    fps = 24
    transition = 0.32
    width, height, out_width, out_height = _render_dimensions(aspect)
    timeline: list[tuple[float, float, dict]] = []
    cursor = 0.0
    for scene in scenes:
        timeline.append((cursor, cursor + scene["duration"], scene))
        cursor += scene["duration"]
    duration = cursor
    total_frames = int(duration * fps)

    music_path = TMP_DIR / f"arta-director-{output_path.stem}.wav"
    if sound:
        from .search_service import detect_mood

        mood = detect_mood(prompt)
        generate_music(music_path, mood=mood, duration=min(90, duration + 1))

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
        command.extend(["-i", str(music_path)])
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
        command.extend(["-c:a", "aac", "-b:a", "144k", "-shortest"])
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
            global_time = frame_index / fps
            scene_index = 0
            for index, (start, end, _) in enumerate(timeline):
                if start <= global_time < end:
                    scene_index = index
                    break
            start, end, scene = timeline[scene_index]
            local = max(0.0, global_time - start)
            frame = _render_scene(
                scene,
                width=width,
                height=height,
                local_time=local,
                scene_index=scene_index,
                scene_count=len(timeline),
            )
            if scene_index > 0 and local < transition:
                previous = timeline[scene_index - 1][2]
                previous_frame = _render_scene(
                    previous,
                    width=width,
                    height=height,
                    local_time=previous["duration"],
                    scene_index=scene_index - 1,
                    scene_count=len(timeline),
                )
                alpha = _ease_out(local / transition)
                frame = Image.blend(previous_frame, frame, alpha)
            if frame_index == int(total_frames * 0.58):
                frame.save(poster_path, quality=91)
            process.stdin.write(frame.tobytes())
            if progress and frame_index % max(1, fps // 2) == 0:
                progress(0.03 + 0.94 * frame_index / total_frames, f"صحنهٔ {scene_index + 1} از {len(timeline)}")
        process.stdin.close()
    except BrokenPipeError as exc:
        raise MediaError("رمزگذار ویدیو هنگام ساخت ویدیوی خودکار متوقف شد.") from exc
    return_code = process.wait()
    thread.join(timeout=2)
    music_path.unlink(missing_ok=True)
    if return_code != 0:
        raise MediaError("ساخت ویدیوی خودکار ناموفق بود.\n" + "".join(errors)[-3000:])
    if progress:
        progress(1.0, "ویدیوی چندصحنه‌ای رندر شد")
    return {
        "media": probe_media(output_path),
        "poster": str(poster_path),
        "duration": round(duration, 3),
        "scene_count": len(scenes),
        "scenes": [
            {"title": scene["title"], "layout": scene["layout"], "duration": round(scene["duration"], 3)}
            for scene in scenes
        ],
        "aspect": aspect,
        "width": out_width,
        "height": out_height,
    }
