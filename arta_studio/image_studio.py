"""Offline generative image, poster and logo tools for ARTA Studio."""

from __future__ import annotations

import hashlib
import html
import math
import random
import re
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

from .config import OUTPUT_DIR
from .director import draw_icon
from .motion import PALETTES, _background
from .text_utils import clean_text, load_font, shape_fa, wrap_text


def _seed_for(text: str) -> int:
    return int(hashlib.sha256(text.encode("utf-8")).hexdigest()[:12], 16)


def _icon_for(prompt: str) -> str:
    lowered = prompt.lower()
    if any(word in lowered for word in ("code", "کد", "برنامه", "تکنولوژی")):
        return "code"
    if any(word in lowered for word in ("music", "آهنگ", "موزیک", "صدا")):
        return "wave"
    if any(word in lowered for word in ("logo", "لوگو", "برند")):
        return "logo"
    if any(word in lowered for word in ("video", "ویدیو", "فیلم", "play")):
        return "play"
    return "spark"


def generate_poster(
    output_path: Path,
    *,
    prompt: str,
    aspect: str = "16:9",
    palette: str = "violet",
    style: str = "neon",
    seed: int | None = None,
) -> dict:
    sizes = {
        "16:9": (1280, 720),
        "9:16": (900, 1600),
        "1:1": (1080, 1080),
        "4:5": (1080, 1350),
    }
    width, height = sizes.get(aspect, sizes["16:9"])
    rng = random.Random(seed if seed is not None else _seed_for(prompt))
    colors = PALETTES.get(palette, PALETTES["violet"])
    image = _background(width, height, colors)
    draw = ImageDraw.Draw(image, "RGBA")
    accent, light = colors[2], colors[3]

    # Generative geometric composition.
    if style in {"geometric", "minimal"}:
        for index in range(14):
            x = rng.randint(-width // 8, width)
            y = rng.randint(-height // 8, height)
            size = rng.randint(width // 14, width // 4)
            outline = (*light, rng.randint(22, 75))
            if index % 3 == 0:
                draw.ellipse((x, y, x + size, y + size), outline=outline, width=max(2, width // 400))
            elif index % 3 == 1:
                draw.regular_polygon((x + size / 2, y + size / 2, size / 2), n_sides=6, rotation=rng.randint(0, 45), outline=outline)
            else:
                draw.line((x, y, x + size, y + size * 0.65), fill=outline, width=max(2, width // 350))
    else:
        for index in range(22):
            x = rng.randint(0, width)
            y = rng.randint(0, height)
            radius = rng.randint(width // 50, width // 11)
            draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill=(*accent, rng.randint(8, 28)))
        for index in range(7):
            yy = int(height * (0.12 + index * 0.12))
            draw.arc((int(width * 0.05), yy, int(width * 0.95), yy + int(height * 0.45)), 195, 345, fill=(*light, 35 + index * 7), width=max(2, width // 450))

    # Soft glow behind the title.
    glow = Image.new("RGBA", image.size, (0, 0, 0, 0))
    glow_draw = ImageDraw.Draw(glow)
    glow_draw.ellipse(
        (int(width * 0.18), int(height * 0.28), int(width * 0.82), int(height * 0.90)),
        fill=(*accent, 55),
    )
    glow = glow.filter(ImageFilter.GaussianBlur(max(25, width // 18)))
    image = Image.alpha_composite(image, glow)
    draw = ImageDraw.Draw(image, "RGBA")

    icon_kind = _icon_for(prompt)
    icon_size = int(min(width, height) * 0.15)
    icon_box = (width // 2 - icon_size // 2, int(height * 0.15), width // 2 + icon_size // 2, int(height * 0.15) + icon_size)
    draw.ellipse(
        (icon_box[0] - 18, icon_box[1] - 18, icon_box[2] + 18, icon_box[3] + 18),
        fill=(255, 255, 255, 16),
        outline=(*light, 85),
        width=2,
    )
    draw_icon(draw, icon_kind, icon_box, (*light, 235), width=max(4, width // 260))

    title = clean_text(prompt)
    title = re.sub(r"^(بساز|درست کن|generate|create|make)\s*", "", title, flags=re.I)
    if len(title) > 74:
        title = title[:74].rstrip() + "…"
    title_font = load_font(max(36, int(width * (0.052 if len(title) < 38 else 0.041))), "black")
    subtitle_font = load_font(max(17, int(width * 0.018)), "regular")
    title_lines = wrap_text(draw, title, title_font, int(width * 0.82), max_lines=3)
    y = int(height * 0.46)
    for line in title_lines:
        shaped = shape_fa(line)
        box = draw.textbbox((0, 0), shaped, font=title_font)
        tw, th = box[2] - box[0], box[3] - box[1]
        draw.text(((width - tw) / 2 + 3, y + 4), shaped, font=title_font, fill=(0, 0, 0, 90))
        draw.text(((width - tw) / 2, y), shaped, font=title_font, fill=(255, 255, 255, 248))
        y += th + 13
    subtitle = "ARTA GENERATIVE DESIGN"
    shaped = shape_fa(subtitle)
    box = draw.textbbox((0, 0), shaped, font=subtitle_font)
    draw.text(((width - (box[2] - box[0])) / 2, y + 17), shaped, font=subtitle_font, fill=(*light, 200))

    # Fine grain, border and signature.
    small_noise = Image.effect_noise((max(2, width // 4), max(2, height // 4)), 12).convert("L")
    small_noise = small_noise.resize((width, height)).filter(ImageFilter.GaussianBlur(0.35))
    noise_rgba = Image.merge("RGBA", (small_noise, small_noise, small_noise, small_noise.point(lambda p: min(14, p // 15))))
    image = Image.alpha_composite(image, noise_rgba)
    draw = ImageDraw.Draw(image, "RGBA")
    inset = int(width * 0.025)
    draw.rounded_rectangle((inset, inset, width - inset, height - inset), radius=18, outline=(255, 255, 255, 35), width=1)
    draw.text((inset + 16, height - inset - 32), "MADE WITH ARTA", font=load_font(max(11, width // 100), "medium"), fill=(255, 255, 255, 115))
    image.convert("RGB").save(output_path, quality=94)
    return {
        "path": str(output_path),
        "width": width,
        "height": height,
        "aspect": aspect,
        "palette": palette,
        "style": style,
        "prompt": prompt,
    }


def _svg_symbol(symbol: str, color: str, secondary: str) -> str:
    if symbol == "play":
        return f'<rect x="74" y="74" width="364" height="364" rx="104" fill="url(#g)"/><path d="M205 157 L205 355 L355 256 Z" fill="white"/>'
    if symbol == "code":
        return f'<rect x="64" y="64" width="384" height="384" rx="112" fill="url(#g)"/><path d="M195 175 L105 256 L195 337 M317 175 L407 256 L317 337 M280 135 L232 377" stroke="white" stroke-width="32" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'
    if symbol == "wave":
        return f'<rect x="64" y="64" width="384" height="384" rx="112" fill="url(#g)"/>' + "".join(
            f'<rect x="{125 + i * 43}" y="{256 - h / 2}" width="23" height="{h}" rx="11" fill="white"/>'
            for i, h in enumerate([72, 142, 226, 292, 204, 126, 72])
        )
    if symbol == "hex":
        return f'<path d="M256 48 L444 156 L444 356 L256 464 L68 356 L68 156 Z" fill="url(#g)"/><path d="M256 132 L284 228 L384 256 L284 284 L256 380 L228 284 L128 256 L228 228 Z" fill="white"/>'
    return f'<rect x="64" y="64" width="384" height="384" rx="112" fill="url(#g)"/><path d="M256 108 L290 222 L404 256 L290 290 L256 404 L222 290 L108 256 L222 222 Z" fill="white"/>'


def generate_logo(
    output_dir: Path,
    *,
    name: str,
    slogan: str = "",
    palette: str = "violet",
    symbol: str = "spark",
    prefix: str = "arta-logo",
) -> dict:
    name = clean_text(name)[:60] or "ARTA"
    slogan = clean_text(slogan)[:90]
    if symbol not in {"spark", "play", "code", "wave", "hex"}:
        symbol = "spark"
    colors = PALETTES.get(palette, PALETTES["violet"])
    primary = "#%02x%02x%02x" % colors[2]
    secondary = "#%02x%02x%02x" % colors[1]
    safe_name = html.escape(name)
    safe_slogan = html.escape(slogan)
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="600" viewBox="0 0 1600 600">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="{secondary}"/><stop offset="1" stop-color="{primary}"/></linearGradient></defs>
<g transform="translate(45 45) scale(.98)">{_svg_symbol(symbol, primary, secondary)}</g>
<text x="650" y="275" font-family="Vazirmatn, Arial, sans-serif" font-size="104" font-weight="800" fill="#151321">{safe_name}</text>
<text x="655" y="355" font-family="Vazirmatn, Arial, sans-serif" font-size="34" fill="#625d70">{safe_slogan}</text>
</svg>'''
    output_dir.mkdir(parents=True, exist_ok=True)
    svg_path = output_dir / f"{prefix}.svg"
    svg_path.write_text(svg, encoding="utf-8")

    # Transparent PNG mark.
    mark = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    draw = ImageDraw.Draw(mark, "RGBA")
    draw.rounded_rectangle((96, 96, 928, 928), radius=230, fill=(*colors[1], 255), outline=(*colors[3], 160), width=8)
    draw_icon(draw, symbol, (248, 248, 776, 776), (255, 255, 255, 255), width=24)
    mark_path = output_dir / f"{prefix}-mark.png"
    mark.save(mark_path)

    # Horizontal transparent lockup.
    lockup = Image.new("RGBA", (1600, 600), (0, 0, 0, 0))
    mark_small = mark.resize((500, 500), Image.Resampling.LANCZOS)
    lockup.alpha_composite(mark_small, (25, 50))
    draw = ImageDraw.Draw(lockup, "RGBA")
    name_font = load_font(104, "black")
    slogan_font = load_font(35, "regular")
    shaped_name = shape_fa(name)
    draw.text((610, 180), shaped_name, font=name_font, fill=(22, 19, 34, 255))
    if slogan:
        draw.text((615, 330), shape_fa(slogan), font=slogan_font, fill=(90, 84, 108, 255))
    lockup_path = output_dir / f"{prefix}-lockup.png"
    lockup.save(lockup_path)

    # Dark-background presentation card.
    card = _background(1600, 900, colors).convert("RGBA")
    card_mark = mark.resize((360, 360), Image.Resampling.LANCZOS)
    card.alpha_composite(card_mark, (120, 270))
    draw = ImageDraw.Draw(card, "RGBA")
    draw.text((560, 340), shape_fa(name), font=load_font(100, "black"), fill=(255, 255, 255, 255))
    if slogan:
        draw.text((565, 485), shape_fa(slogan), font=load_font(35, "regular"), fill=(255, 255, 255, 180))
    card_path = output_dir / f"{prefix}-preview.jpg"
    card.convert("RGB").save(card_path, quality=93)
    return {
        "name": name,
        "slogan": slogan,
        "symbol": symbol,
        "palette": palette,
        "svg": str(svg_path),
        "mark_png": str(mark_path),
        "lockup_png": str(lockup_path),
        "preview": str(card_path),
    }
