#!/usr/bin/env python3
"""Render VANGAR branding assets, opening title overlay, end card (Scene 9), and real-frame poster.

Never deletes, redesigns, flips, or overwrites `assets/vangar_profile_logo.png`.
If the original PNG is absent, renders a clean minimal typographic fallback for layout
and clearly records `missing_original_asset` in report metadata.
"""

from __future__ import annotations

import math
import subprocess
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, features

from common import (
    BRANDING_DIR,
    DEFAULT_FPS,
    DEFAULT_HEIGHT,
    DEFAULT_WIDTH,
    END_CARD_DURATION_SEC,
    EPISODE_LABEL_FA,
    EPISODE_TITLE_FA,
    NEXT_EPISODE_FA,
    ORIGINAL_LOGO_PATH,
    POSTER_PATH,
    check_original_logo,
    ensure_dirs,
    find_font,
    get_ffmpeg_exe,
)

GOLD = (212, 164, 74)
GOLD_BRIGHT = (238, 200, 118)
CREAM = (244, 238, 224)
OBSIDIAN = (11, 13, 16)


def shape_fa(text: str) -> str:
    """Shape Persian RTL text properly even when Pillow is built without HarfBuzz/Raqm."""
    if features.check("raqm"):
        return text
    import arabic_reshaper
    from bidi.algorithm import get_display

    # Keep ZWNJ (\u200c) as a non-joining break by reshaping runs around it if needed
    reshaper = arabic_reshaper.ArabicReshaper(
        {
            "delete_harakat": False,
            "use_unshaped_instead_of_isolated": False,
            "support_ligatures": True,
            "support_zwj": True,
            "shift_harakat_position": False,
        }
    )
    # arabic_reshaper handles standard Persian letters; verify ZWNJ breaks cursive joining
    reshaped = reshaper.reshape(text)
    return get_display(reshaped, base_dir="R")


def _load_font(size: int, bold: bool = False, extra_bold: bool = False) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(find_font(bold=bold, extra_bold=extra_bold)), size=size)


def _draw_centered_text(
    draw: ImageDraw.ImageDraw,
    center_x: int,
    y: int,
    text: str,
    font: ImageFont.FreeTypeFont,
    fill: tuple[int, int, int, int],
    is_persian: bool = True,
    shadow_alpha: int = 160,
) -> int:
    rendered = shape_fa(text) if is_persian else text
    bbox = draw.textbbox((0, 0), rendered, font=font)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    x = int(center_x - tw / 2)
    if shadow_alpha > 0:
        draw.text((x + 2, y + 3), rendered, font=font, fill=(0, 0, 0, shadow_alpha))
    draw.text((x, y), rendered, font=font, fill=fill)
    return th


def _load_logo_rgba(max_w: int, max_h: int) -> tuple[Image.Image | None, dict[str, Any]]:
    info = check_original_logo()
    if info["status"] != "original_found":
        return None, info
    im = Image.open(ORIGINAL_LOGO_PATH).convert("RGBA")
    ow, oh = im.size
    scale = min(max_w / ow, max_h / oh)
    nw = max(1, int(round(ow * scale)))
    nh = max(1, int(round(oh * scale)))
    # Preserve exact aspect ratio and gold palette; never flip or recolor
    resized = im.resize((nw, nh), Image.Resampling.LANCZOS)
    return resized, info


def render_opening_title_overlay(
    width: int = DEFAULT_WIDTH,
    height: int = DEFAULT_HEIGHT,
    out_path: Path | None = None,
) -> Path:
    """Transparent 16:9 opening title overlay for Scene 1 (VANGAR ORIGINAL — شاهنامه | قسمت اول)."""
    ensure_dirs()
    out_path = out_path or (BRANDING_DIR / "opening_title.png")
    canvas = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    # Subtle soft radial scrim behind title for crisp legibility over dawn sky
    scrim = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    sdraw = ImageDraw.Draw(scrim)
    cx, cy = width // 2, int(height * 0.44)
    sdraw.ellipse((cx - int(width * 0.34), cy - int(height * 0.16), cx + int(width * 0.34), cy + int(height * 0.16)), fill=(0, 0, 0, 115))
    scrim = scrim.filter(ImageFilter.GaussianBlur(radius=46))
    canvas.alpha_composite(scrim)

    draw = ImageDraw.Draw(canvas)
    f_brand = _load_font(int(height * 0.028), bold=True)
    f_label = _load_font(int(height * 0.036), bold=True)
    f_title = _load_font(int(height * 0.072), extra_bold=True)

    y = int(height * 0.34)
    th1 = _draw_centered_text(draw, cx, y, "VANGAR ORIGINAL", f_brand, (*GOLD_BRIGHT, 235), is_persian=False)
    y += th1 + int(height * 0.020)
    # Thin golden hairline divider
    div_w = int(width * 0.14)
    draw.line([(cx - div_w, y), (cx + div_w, y)], fill=(*GOLD, 185), width=2)
    y += int(height * 0.024)
    th2 = _draw_centered_text(draw, cx, y, EPISODE_LABEL_FA, f_label, (*GOLD, 245), is_persian=True)
    y += th2 + int(height * 0.018)
    _draw_centered_text(draw, cx, y, EPISODE_TITLE_FA, f_title, (*CREAM, 255), is_persian=True, shadow_alpha=190)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_path, "PNG")
    return out_path


def render_corner_mark_overlay(
    width: int = DEFAULT_WIDTH,
    height: int = DEFAULT_HEIGHT,
    out_path: Path | None = None,
) -> tuple[Path, dict[str, Any]]:
    """Small semi-transparent V mark in safe bottom-right corner (never blocks faces or subtitles)."""
    ensure_dirs()
    out_path = out_path or (BRANDING_DIR / "corner_mark.png")
    canvas = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    margin_x = int(width * 0.032)
    margin_y = int(height * 0.042)
    mark_size = int(height * 0.068)

    logo, info = _load_logo_rgba(mark_size, mark_size)
    if logo is not None:
        # Reduce alpha cleanly without altering colors or aspect ratio
        r, g, b, a = logo.split()
        a = a.point(lambda p: int(p * 0.42))
        logo_soft = Image.merge("RGBA", (r, g, b, a))
        px = width - margin_x - logo_soft.width
        py = height - margin_y - logo_soft.height
        canvas.alpha_composite(logo_soft, (px, py))
    else:
        # Minimal typographic fallback "V" strictly labeled as missing_original_asset
        draw = ImageDraw.Draw(canvas)
        f_v = _load_font(int(height * 0.052), extra_bold=True)
        txt = "V"
        bbox = draw.textbbox((0, 0), txt, font=f_v)
        tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
        px = width - margin_x - tw - 12
        py = height - margin_y - th - 6
        draw.text((px + 1, py + 2), txt, font=f_v, fill=(0, 0, 0, 95))
        draw.text((px, py), txt, font=f_v, fill=(*GOLD, 118))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_path, "PNG")
    return out_path, info


def _build_end_card_bg(width: int, height: int) -> np.ndarray:
    yy, xx = np.mgrid[0:height, 0:width].astype(np.float32)
    nx = (xx - width * 0.5) / (width * 0.55)
    ny = (yy - height * 0.46) / (height * 0.65)
    rad = np.sqrt(nx * nx + ny * ny)
    glow = np.exp(-(rad ** 2) * 1.45)
    bg = np.zeros((height, width, 3), dtype=np.float32)
    bg[:, :, 0] = 8.0 + 30.0 * glow
    bg[:, :, 1] = 10.0 + 23.0 * glow
    bg[:, :, 2] = 13.0 + 11.0 * glow
    return np.clip(bg, 0, 255).astype(np.uint8)


def render_end_card_video(
    width: int = DEFAULT_WIDTH,
    height: int = DEFAULT_HEIGHT,
    fps: int = DEFAULT_FPS,
    duration_sec: float = END_CARD_DURATION_SEC,
    out_mp4: Path | None = None,
) -> tuple[Path, dict[str, Any]]:
    """Render Scene 9 dark & gold end card (6.0s) with drifting gold dust & centered logo."""
    ensure_dirs()
    out_mp4 = out_mp4 or (BRANDING_DIR / "end_card.mp4")
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    base_rgb = _build_end_card_bg(width, height)
    cx = width // 2

    logo, info = _load_logo_rgba(int(width * 0.24), int(height * 0.30))

    # Pre-render static logo & text layers onto RGBA canvases for smooth alpha fades
    logo_layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    if logo is not None:
        lx = cx - logo.width // 2
        ly = int(height * 0.20) + (int(height * 0.24) - logo.height) // 2
        logo_layer.alpha_composite(logo, (lx, ly))
        text1_y = int(height * 0.53)
    else:
        ldraw = ImageDraw.Draw(logo_layer)
        f_fb = _load_font(int(height * 0.085), extra_bold=True)
        f_sub = _load_font(int(height * 0.022), bold=True)
        _draw_centered_text(ldraw, cx, int(height * 0.27), "VANGAR", f_fb, (*GOLD_BRIGHT, 255), is_persian=False)
        _draw_centered_text(ldraw, cx, int(height * 0.385), "STUDIO  |  ORIGINAL ASSET PENDING", f_sub, (*GOLD, 165), is_persian=False)
        div_w = int(width * 0.16)
        ldraw.line([(cx - div_w, int(height * 0.445)), (cx + div_w, int(height * 0.445))], fill=(*GOLD, 150), width=2)
        text1_y = int(height * 0.53)

    t1_layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    d1 = ImageDraw.Draw(t1_layer)
    f_t1 = _load_font(int(height * 0.056), extra_bold=True)
    th1 = _draw_centered_text(d1, cx, text1_y, "ادامه دارد…", f_t1, (*CREAM, 255), is_persian=True)

    t2_layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    d2 = ImageDraw.Draw(t2_layer)
    f_t2 = _load_font(int(height * 0.044), bold=True)
    _draw_centered_text(d2, cx, text1_y + th1 + int(height * 0.042), NEXT_EPISODE_FA, f_t2, (*GOLD_BRIGHT, 255), is_persian=True)

    # Save a preview PNG of the end card settled frame
    preview = Image.fromarray(base_rgb).convert("RGBA")
    preview.alpha_composite(logo_layer)
    preview.alpha_composite(t1_layer)
    preview.alpha_composite(t2_layer)
    preview.convert("RGB").save(BRANDING_DIR / "end_card_preview.png", "PNG")

    # Gold dust particle positions (deterministic)
    rng = np.random.default_rng(9090)
    n_dust = 42
    dust_x = rng.uniform(0.08, 0.92, n_dust) * width
    dust_y0 = rng.uniform(0.15, 0.98, n_dust) * height
    dust_vy = rng.uniform(12.0, 34.0, n_dust)
    dust_r = rng.integers(1, 4, n_dust)
    dust_a = rng.uniform(0.18, 0.62, n_dust)

    n_frames = int(round(duration_sec * fps))
    ffmpeg = get_ffmpeg_exe()
    cmd = [
        ffmpeg,
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-s",
        f"{width}x{height}",
        "-r",
        str(fps),
        "-i",
        "pipe:0",
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        "18",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        str(out_mp4),
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    assert proc.stdin is not None

    def _ramp(t: float, t0: float, t1: float) -> float:
        if t <= t0:
            return 0.0
        if t >= t1:
            return 1.0
        u = (t - t0) / (t1 - t0)
        return u * u * (3.0 - 2.0 * u)

    def _scale_alpha(layer: Image.Image, factor: float) -> Image.Image:
        if factor >= 0.999:
            return layer
        r, g, b, a = layer.split()
        a = a.point(lambda p, f=factor: int(p * f))
        return Image.merge("RGBA", (r, g, b, a))

    try:
        for i in range(n_frames):
            ts = i / fps
            fade_out = 1.0 - _ramp(ts, duration_sec - 0.85, duration_sec - 0.05)
            a_logo = _ramp(ts, 0.20, 1.05) * fade_out
            a_t1 = _ramp(ts, 0.65, 1.55) * fade_out
            a_t2 = _ramp(ts, 2.05, 3.00) * fade_out

            frame = Image.fromarray(base_rgb).convert("RGBA")
            # Drifting gold motes
            dd = ImageDraw.Draw(frame)
            for j in range(n_dust):
                py = (dust_y0[j] - dust_vy[j] * ts) % height
                px = dust_x[j] + math.sin(ts * 1.3 + j) * 10.0
                alpha = int(255 * dust_a[j] * fade_out * (0.55 + 0.45 * math.sin(ts * 2.2 + j)))
                r = int(dust_r[j])
                dd.ellipse((px - r, py - r, px + r, py + r), fill=(*GOLD_BRIGHT, alpha))

            if a_logo > 0.01:
                frame.alpha_composite(_scale_alpha(logo_layer, a_logo))
            if a_t1 > 0.01:
                frame.alpha_composite(_scale_alpha(t1_layer, a_t1))
            if a_t2 > 0.01:
                frame.alpha_composite(_scale_alpha(t2_layer, a_t2))
            proc.stdin.write(frame.convert("RGB").tobytes())
    finally:
        proc.stdin.close()
        ret = proc.wait()
        if ret != 0:
            raise RuntimeError(f"ffmpeg failed rendering end card (exit {ret})")

    return out_mp4, info


def render_poster_from_real_clip(
    source_clip: Path,
    timestamp_sec: float = 2.0,
    width: int = DEFAULT_WIDTH,
    height: int = DEFAULT_HEIGHT,
    out_jpg: Path = POSTER_PATH,
) -> dict[str, Any]:
    """Extract a real frame from a generated T2V clip and compose the official episode poster."""
    if not source_clip.exists():
        raise FileNotFoundError(f"Real clip required for poster not found: {source_clip}")
    ensure_dirs()
    raw_frame = BRANDING_DIR / "poster_raw_frame.png"
    raw_frame.parent.mkdir(parents=True, exist_ok=True)
    ffmpeg = get_ffmpeg_exe()
    cmd = [
        ffmpeg,
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-ss",
        f"{timestamp_sec:.2f}",
        "-i",
        str(source_clip),
        "-frames:v",
        "1",
        "-vf",
        f"scale={width}:{height}:force_original_aspect_ratio=increase:flags=lanczos,crop={width}:{height},eq=contrast=1.08:saturation=1.10:brightness=-0.02",
        str(raw_frame),
    ]
    subprocess.run(cmd, check=True)

    img = Image.open(raw_frame).convert("RGBA")
    # Dark cinema top/bottom gradient scrim
    yy = np.linspace(0.0, 1.0, height, dtype=np.float32)[:, None]
    alpha_top = np.clip((0.30 - yy) / 0.30, 0.0, 1.0) ** 1.4 * 0.72
    alpha_bot = np.clip((yy - 0.45) / 0.55, 0.0, 1.0) ** 1.3 * 0.88
    scrim_a = (np.clip(alpha_top + alpha_bot, 0.0, 0.90) * 255).astype(np.uint8)
    scrim_arr = np.zeros((height, width, 4), dtype=np.uint8)
    scrim_arr[:, :, 0] = 6
    scrim_arr[:, :, 1] = 8
    scrim_arr[:, :, 2] = 12
    scrim_arr[:, :, 3] = scrim_a
    img.alpha_composite(Image.fromarray(scrim_arr, mode="RGBA"))

    draw = ImageDraw.Draw(img)
    cx = width // 2

    # VANGAR logo at top center
    logo, logo_info = _load_logo_rgba(int(width * 0.14), int(height * 0.14))
    if logo is not None:
        img.alpha_composite(logo, (cx - logo.width // 2, int(height * 0.05)))
    else:
        f_top = _load_font(int(height * 0.032), bold=True)
        _draw_centered_text(draw, cx, int(height * 0.065), "VANGAR ORIGINAL", f_top, (*GOLD_BRIGHT, 240), is_persian=False)

    # Readable Persian episode label + main title near bottom
    f_label = _load_font(int(height * 0.042), bold=True)
    f_title = _load_font(int(height * 0.095), extra_bold=True)
    y_label = int(height * 0.67)
    th_l = _draw_centered_text(draw, cx, y_label, EPISODE_LABEL_FA, f_label, (*GOLD_BRIGHT, 255), is_persian=True)
    div_w = int(width * 0.13)
    y_div = y_label + th_l + int(height * 0.022)
    draw.line([(cx - div_w, y_div), (cx + div_w, y_div)], fill=(*GOLD, 210), width=3)
    _draw_centered_text(draw, cx, y_div + int(height * 0.020), EPISODE_TITLE_FA, f_title, (*CREAM, 255), is_persian=True, shadow_alpha=210)

    out_jpg.parent.mkdir(parents=True, exist_ok=True)
    img.convert("RGB").save(out_jpg, "JPEG", quality=93, optimize=True)
    return {"poster_path": str(out_jpg), "source_clip": str(source_clip), "logo_info": logo_info}
