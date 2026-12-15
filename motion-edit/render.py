#!/usr/bin/env python3
"""
Circe — cinematic lyric edit (9:16, 1080x1920, 30fps)
AI-driven motion graphics pipeline: scenes + kinetic typography + analog film FX.
Everything is deterministic and rendered frame-by-frame with Pillow + numpy,
then piped to ffmpeg (imageio-ffmpeg binary).

Usage:
    python3 render.py                     # full render -> out/circe_reel.mp4
    python3 render.py --preview 1.2,3.8   # stills at given seconds -> out/preview/
    python3 render.py --from 5.4 --to 8.1 # render a range only
"""
import argparse
import math
import os
import subprocess
import sys
import time

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.abspath(__file__))
FONT_DIR = os.path.join(ROOT, "fonts")
ASSET_DIR = os.path.join(ROOT, "assets", "build")
OUT_DIR = os.path.join(ROOT, "out")

W, H, FPS = 1080, 1920, 30
SRC_W, SRC_H = 1440, 2560  # background master size (1.33x canvas, room for ken-burns)

# ----------------------------------------------------------------------------
# Fonts
# ----------------------------------------------------------------------------
FONTS = {
    "barlow":         ("BarlowCondensed-Regular.ttf", None),
    "barlow-medium":  ("BarlowCondensed-Medium.ttf", None),
    "barlow-semi":    ("BarlowCondensed-SemiBold.ttf", None),
    "barlow-bold":    ("BarlowCondensed-Bold.ttf", None),
    "barlow-xbold":   ("BarlowCondensed-ExtraBold.ttf", None),
    "playfair":       ("PlayfairDisplay-Variable.ttf", (400, 900)),
    "playfair-italic": ("PlayfairDisplay-Italic-Variable.ttf", (400, 900)),
    "cormorant":      ("CormorantGaramond-Variable.ttf", (300, 700)),
    "cormorant-italic": ("CormorantGaramond-Italic-Variable.ttf", (300, 700)),
    "vazir":          ("Vazirmatn-Bold.ttf", None),
}
_font_cache = {}


def get_font(key, size, weight=None):
    ck = (key, size, weight)
    if ck in _font_cache:
        return _font_cache[ck]
    fname, var = FONTS[key]
    f = ImageFont.truetype(os.path.join(FONT_DIR, fname), size)
    if var is not None and weight is not None:
        w = max(var[0], min(var[1], weight))
        f.set_variation_by_axes([w])
    _font_cache[ck] = f
    return f


# ----------------------------------------------------------------------------
# Easing
# ----------------------------------------------------------------------------
def clamp(x, a=0.0, b=1.0):
    return max(a, min(b, x))


def lerp(a, b, p):
    return a + (b - a) * p


def ease_out_cubic(p):
    return 1 - (1 - p) ** 3


def ease_in_cubic(p):
    return p ** 3


def ease_out_expo(p):
    return 1.0 if p >= 1 else 1 - 2 ** (-10 * p)


def ease_in_out(p):
    return 3 * p * p - 2 * p * p * p


def ease_out_back(p, s=1.70158):
    p -= 1
    return 1 + p * p * ((s + 1) * p + s)


# ----------------------------------------------------------------------------
# Palette
# ----------------------------------------------------------------------------
CREAM = (244, 234, 217)
WARM_WHITE = (250, 242, 228)
CRIMSON = (222, 72, 48)
DEEP_RED = (150, 26, 22)
SHADOW = (10, 6, 6)


# ----------------------------------------------------------------------------
# Text sprites (alpha masks so blur / recolor stay fringe-free)
# ----------------------------------------------------------------------------
_mask_cache = {}


def text_mask(text, font_key, size, tracking=0.0, weight=None):
    """Returns an L mask of the text + its padding offset, cached."""
    key = (text, font_key, size, round(tracking * 2) / 2, weight)
    if key in _mask_cache:
        return _mask_cache[key]
    font = get_font(font_key, size, weight)
    pad = 10
    if abs(tracking) < 0.01:
        bbox = font.getbbox(text)
        tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
        img = Image.new("L", (int(tw) + 2 * pad, int(th) + 2 * pad), 0)
        d = ImageDraw.Draw(img)
        d.text((pad - bbox[0], pad - bbox[1]), text, font=font, fill=255)
    else:
        advances = [font.getlength(ch) for ch in text]
        total = sum(advances) + tracking * (len(text) - 1)
        bbox = font.getbbox(text)
        th = bbox[3] - bbox[1]
        img = Image.new("L", (int(total) + 2 * pad, int(th) + 2 * pad), 0)
        d = ImageDraw.Draw(img)
        x = pad
        for ch, adv in zip(text, advances):
            d.text((x, pad - bbox[1]), ch, font=font, fill=255)
            x += adv + tracking
    _mask_cache[key] = img
    return img


_brush_cache = {}


def brush_underline(width, thickness, progress):
    """Tapered hand-drawn swash mask, drawn left->right by `progress`."""
    q = round(progress * 24) / 24
    key = (int(width), int(thickness), q)
    if key in _brush_cache:
        return _brush_cache[key]
    ss = 2
    w, h = int(width * q), int(thickness * 4)
    if w < 4:
        img = Image.new("L", (4, max(4, h)), 0)
        _brush_cache[key] = img
        return img
    big = Image.new("L", (int(width) * ss, int(thickness * 4) * ss), 0)
    d = ImageDraw.Draw(big)
    n = 48
    top, bot = [], []
    for i in range(n + 1):
        u = i / n
        x = width * u
        mid = h * 0.5 + math.sin(u * math.pi * 2.2) * thickness * 0.28 - u * thickness * 0.15
        half = max(0.6, (thickness * 0.5) * (math.sin(math.pi * clamp(u, 0.02, 0.98)) ** 0.55))
        top.append((x * ss, (mid - half) * ss))
        bot.append((x * ss, (mid + half) * ss))
    poly = top + bot[::-1]
    d.polygon(poly, fill=255)
    img = big.resize((int(width), int(thickness * 4)), Image.Resampling.LANCZOS)
    if q < 1.0:
        img = img.crop((0, 0, max(4, w), img.height))
    _brush_cache[key] = img
    return img


# ----------------------------------------------------------------------------
# Line definition + animation
# ----------------------------------------------------------------------------
class Line:
    def __init__(self, text, start, end, y, size, font="playfair", weight=None,
                 color=CREAM, tracking=0.0, x=W // 2, enter="rise", enter_dur=0.45,
                 exit="fade", exit_dur=0.22, drift=4.0, grow=0.0, enter_scale=1.35,
                 shadow=0.6, underline=False, underline_color=CRIMSON,
                 underline_w=None, underline_h=None, max_w=930):
        if max_w and tracking == 0.0 or max_w:
            m = text_mask(text, font, size, tracking, weight)
            if m.width - 20 > max_w:
                size = int(size * max_w / (m.width - 20))
        self.text = text
        self.start, self.end = start, end
        self.y = y
        self.size = size
        self.font = font
        self.weight = weight
        self.color = color
        self.tracking = tracking
        self.x = x
        self.enter, self.enter_dur = enter, enter_dur
        self.exit, self.exit_dur = exit, exit_dur
        self.drift, self.grow = drift, grow
        self.enter_scale = enter_scale
        self.shadow = shadow
        self.underline = underline
        self.underline_color = underline_color
        self.underline_w = underline_w
        self.underline_h = underline_h or max(8, size // 9)

    def state(self, t):
        if t < self.start or t > self.end:
            return None
        tl = t - self.start
        te = self.end - t
        dx = dy = 0.0
        sc = 1.0
        alpha = 1.0
        bl = 0.0
        trk = self.tracking
        streak = 0.0
        done_enter = True

        if self.enter and tl < self.enter_dur:
            done_enter = False
            p = clamp(tl / self.enter_dur)
            if self.enter == "slam":
                e = ease_out_expo(p)
                sc = lerp(self.enter_scale, 1.0, e)
                alpha = clamp(p * 7)
                streak = 30.0 * (1 - e)
                dy = lerp(18, 0, e)
            elif self.enter == "rise":
                e = ease_out_cubic(p)
                dy = lerp(70, 0, e)
                alpha = clamp(p * 2.4)
                bl = lerp(9, 0, e)
                sc = lerp(0.94, 1.0, e)
            elif self.enter == "track":
                e = ease_out_cubic(p)
                trk = lerp(self.tracking + 48, self.tracking, e)
                alpha = clamp(p * 2.6)
                dy = lerp(12, 0, e)
            elif self.enter == "fade":
                alpha = p
            elif self.enter == "stamp":
                e = ease_out_back(p, 2.0)
                sc = lerp(self.enter_scale, 1.0, min(1.12, e))
                alpha = clamp(p * 5)

        if self.exit and self.exit != "cut" and te < self.exit_dur:
            q = clamp(te / self.exit_dur)  # 1 -> exit begins, 0 -> gone
            e = 1 - q
            if self.exit == "fade":
                alpha *= q
                dy += e * 24
            elif self.exit == "blur":
                alpha *= q
                bl += e * 11
                sc *= 1 + e * 0.16
                dy -= e * 34
            elif self.exit == "punch":
                ee = ease_in_cubic(e)
                sc *= 1 + ee * 0.55
                alpha *= 1 - ee * 0.9
                bl += ee * 5

        if done_enter:
            dy -= self.drift * tl
            sc *= 1 + self.grow * tl
        return dict(dx=dx, dy=dy, sc=sc, alpha=clamp(alpha), bl=bl, trk=trk,
                    streak=streak if not done_enter else 0.0, tl=tl)


def composite_mask(frame, mask, cx, cy, alpha=1.0, color=CREAM, shadow=0.0,
                   bl=0.0, sc=1.0, streak=0.0, streak_dir=(1.0, 0.0)):
    w, h = mask.size
    if bl > 0.25:
        mask = mask.filter(ImageFilter.GaussianBlur(bl))
    if abs(sc - 1.0) > 0.004:
        nw, nh = max(1, int(w * sc)), max(1, int(h * sc))
        mask = mask.resize((nw, nh), Image.Resampling.BICUBIC)
        w, h = nw, nh
    x0, y0 = cx - w / 2, cy - h / 2

    if shadow > 0:
        sm = mask.filter(ImageFilter.GaussianBlur(max(6, h // 26)))
        if alpha < 1.0:
            sm = sm.point(lambda p: int(p * alpha * shadow))
        else:
            sm = sm.point(lambda p: int(p * shadow))
        frame.paste(Image.new("RGB", (w, h), SHADOW), (int(x0), int(y0 + max(6, h // 40))), sm)

    if streak > 1.2:
        for k in (-1.0, -0.55, 0.55, 1.0):
            ox = int(streak_dir[0] * streak * k)
            oy = int(streak_dir[1] * streak * k)
            ghost = mask.point(lambda p, a=alpha * 0.3: int(p * a))
            frame.paste(Image.new("RGB", (w, h), color), (int(x0) + ox, int(y0) + oy), ghost)

    m = mask.point(lambda p: int(p * alpha)) if alpha < 1.0 else mask
    frame.paste(Image.new("RGB", (w, h), color), (int(x0), int(y0)), m)


def draw_line(frame, L, t):
    st = L.state(t)
    if st is None or st["alpha"] <= 0.004:
        return
    cx = L.x + st["dx"]
    cy = L.y + st["dy"]
    mask = text_mask(L.text, L.font, L.size, st["trk"], L.weight)

    if L.underline and st["tl"] > 0.18:
        uw = L.underline_w or int(mask.width * 0.82)
        up = clamp((st["tl"] - 0.18) / 0.35)
        ue = ease_out_cubic(up)
        bu = brush_underline(uw, L.underline_h, ue)
        ux = cx - (uw if ue >= 1 else bu.width) / 2
        uy = cy + mask.height / 2 * st["sc"] + bu.height * 0.30
        composite_mask(frame, bu, ux + bu.width / 2, uy, alpha=st["alpha"] * 0.95,
                       color=L.underline_color, shadow=0.35)

    composite_mask(frame, mask, cx, cy, alpha=st["alpha"], color=L.color,
                   shadow=L.shadow, bl=st["bl"], sc=st["sc"], streak=st["streak"])


# ----------------------------------------------------------------------------
# Grading + scenes
# ----------------------------------------------------------------------------
def grade_np(arr, contrast=1.0, saturation=1.0, lift=0.0, gain=(1.0, 1.0, 1.0),
             gamma=1.0, vignette=0.0, glow=0.0, tint_shadows=None):
    x = arr.astype(np.float32) / 255.0
    # lift + contrast around mid grey
    x = (x - 0.5) * contrast + 0.5 + lift
    if gamma != 1.0:
        x = np.clip(x, 0, 1) ** gamma
    if saturation != 1.0:
        lum = x @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
        x = lum[..., None] + (x - lum[..., None]) * saturation
    if gain != (1.0, 1.0, 1.0):
        x = x * np.array(gain, dtype=np.float32)
    if glow > 0:
        im = Image.fromarray(np.clip(x * 255, 0, 255).astype(np.uint8))
        blur = np.asarray(im.filter(ImageFilter.GaussianBlur(14)), dtype=np.float32) / 255
        x = 1 - (1 - np.clip(x, 0, 1)) * (1 - blur * glow)
    if vignette > 0:
        yy, xx = np.mgrid[0:x.shape[0], 0:x.shape[1]].astype(np.float32)
        nx = (xx / (x.shape[1] - 1) - 0.5) * 2
        ny = (yy / (x.shape[0] - 1) - 0.5) * 2
        r2 = nx * nx + ny * ny
        vig = 1 - vignette * np.clip(r2 - 0.35, 0, None) ** 1.25
        x = x * vig[..., None]
    return Image.fromarray(np.clip(x * 255, 0, 255).astype(np.uint8))


def cover_crop(im, tw, th):
    sw, sh = im.size
    scale = max(tw / sw, th / sh)
    nw, nh = int(math.ceil(sw * scale)), int(math.ceil(sh * scale))
    im = im.resize((nw, nh), Image.Resampling.LANCZOS)
    left = (nw - tw) // 2
    top = (nh - th) // 2
    return im.crop((left, top, left + tw, top + th))


class Scene:
    def __init__(self, name, image, start, end, zoom=(1.0, 1.10), pan=(0.0, 0.05, 0.0, -0.02),
                 grade=None):
        self.name = name
        self.start, self.end = start, end
        self.zoom = zoom
        self.pan = pan  # (dx0, dx1, dy0, dy1) in [-1, 1] over the slack
        im = Image.open(image).convert("RGB")
        im = cover_crop(im, SRC_W, SRC_H)
        if grade:
            im = grade_np(np.asarray(im), **grade)
        self.src = im

    def render(self, t):
        p = clamp((t - self.start) / (self.end - self.start))
        pe = ease_in_out(p)
        z = lerp(self.zoom[0], self.zoom[1], pe)
        fw, fh = self.src.width / z, self.src.height / z
        px = lerp(self.pan[0], self.pan[1], pe) * (self.src.width - fw) / 2
        py = lerp(self.pan[2], self.pan[3], pe) * (self.src.height - fh) / 2
        cx = self.src.width / 2 + px
        cy = self.src.height / 2 + py
        box = (int(cx - fw / 2), int(cy - fh / 2), int(cx + fw / 2), int(cy + fh / 2))
        box = (clamp(box[0], 0, SRC_W), clamp(box[1], 0, SRC_H),
               clamp(box[2], 0, SRC_W), clamp(box[3], 0, SRC_H))
        return self.src.crop(box).resize((W, H), Image.Resampling.LANCZOS)


# ----------------------------------------------------------------------------
# Film FX helpers
# ----------------------------------------------------------------------------
def make_leak(corner, size=(W, H), color=(255, 138, 52)):
    """Soft additive light-leak texture."""
    w, h = size
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    nx = xx / (w - 1)
    ny = yy / (h - 1)
    if corner == "tr":
        d = np.sqrt((nx - 1.0) ** 2 * 1.2 + (ny - 0.05) ** 2 * 1.6)
    elif corner == "bl":
        d = np.sqrt((nx - 0.05) ** 2 * 1.3 + (ny - 0.95) ** 2 * 1.4)
    elif corner == "left":
        d = np.sqrt((nx + 0.08) ** 2 * 1.0 + (ny - 0.5) ** 2 * 0.55)
    else:
        d = np.sqrt((nx - 0.5) ** 2 * 1.0 + (ny - 0.5) ** 2 * 1.2)
    fall = np.clip(1.0 - d * 1.35, 0, 1) ** 2.2
    arr = (fall[..., None] * np.array(color, dtype=np.float32)).astype(np.uint8)
    return Image.fromarray(arr, "RGB")


class FilmFX:
    def __init__(self, seed=7):
        self.rng = np.random.default_rng(seed)
        self.leak_tr = make_leak("tr")
        self.leak_bl = make_leak("bl", color=(255, 96, 40))
        self.leak_left = make_leak("left", color=(255, 170, 90))

    def apply(self, frame, t, cuts, duration, fade_out=0.35, fade_in=0.45):
        rng = self.rng
        arr = np.asarray(frame, dtype=np.uint8).copy()

        # ---- RGB split glitch right after a cut
        for c in cuts:
            d = t - c
            if 0 <= d < 0.10:
                k = int((1 - d / 0.10) * 9) + 1
                if rng.random() < 0.5:
                    k = -k
                arr[..., 0] = np.roll(arr[..., 0], k, axis=1)
                arr[..., 2] = np.roll(arr[..., 2], -k // 2, axis=1)

        frame = Image.fromarray(arr, "RGB")

        # ---- flash on cut
        for c in cuts:
            d = abs(t - c)
            if d < 0.085:
                k = (1 - d / 0.085) ** 1.6
                white = Image.new("RGB", (W, H), (255, 238, 220))
                frame = Image.blend(frame, white, 0.55 * k)

        # ---- light leaks around cuts + opening
        leak_k = 0.0
        which = None
        for i, c in enumerate(cuts):
            d = abs(t - (c - 0.14))
            if d < 0.42:
                k = (1 - d / 0.42) ** 2.2
                if k > leak_k:
                    leak_k = k
                    which = i % 3
        if t < 0.7:
            k = (1 - t / 0.7) ** 2
            if k > leak_k:
                leak_k, which = k, 2
        if leak_k > 0.01 and which is not None:
            leak = [self.leak_tr, self.leak_bl, self.leak_left][which]
            frame = ImageChops.add(frame, leak.point(lambda p, k=leak_k: int(p * k * 0.8)))

        # ---- skratches (sparse, horizontal + vertical, analog scan look)
        ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        d = ImageDraw.Draw(ov)
        if rng.random() < 0.65:  # persistent vertical scratch that walks
            x = int(W * 0.5 + math.sin(t * 1.7) * W * 0.36 + rng.normal(0, 14))
            y0 = int(rng.uniform(0, H * 0.5))
            y1 = y0 + int(rng.uniform(H * 0.25, H * 0.9))
            a = int(rng.uniform(12, 36))
            d.line([(x, y0), (x + int(rng.normal(0, 3)), y1)], fill=(255, 245, 230, a), width=1)
        for _ in range(int(rng.integers(0, 3))):
            x = int(W * 0.5 + rng.normal(0, W * 0.3))
            y0 = int(rng.uniform(0, H))
            ln = int(rng.uniform(120, 520))
            a = int(rng.uniform(10, 30))
            d.line([(x, y0), (x + int(rng.normal(0, 6)), min(H, y0 + ln))],
                   fill=(255, 240, 225, a), width=1)
        # ---- dust
        for _ in range(int(rng.integers(3, 9))):
            x, y = int(rng.uniform(0, W)), int(rng.uniform(0, H))
            r = int(rng.integers(1, 3))
            bright = rng.random() < 0.6
            a = int(rng.uniform(30, 120))
            col = (255, 244, 228, a) if bright else (12, 8, 8, a)
            d.ellipse([x - r, y - r, x + r, y + r], fill=col)
        # occasional hair
        if rng.random() < 0.05:
            x, y = rng.uniform(0, W), rng.uniform(0, H)
            pts = [(x, y)]
            for _ in range(6):
                x += rng.normal(0, 26)
                y += rng.normal(0, 26)
                pts.append((x, y))
            d.line(pts, fill=(255, 240, 225, 60), width=1)
        frame = Image.alpha_composite(frame.convert("RGBA"), ov).convert("RGB")

        # ---- exposure flicker
        k = 1.0 + rng.normal(0, 0.012) + 0.035 * math.sin(t * 3.1)
        k = clamp(k, 0.9, 1.12)
        lut = [min(255, int(i * k)) for i in range(256)]
        frame = frame.point(lut * 3)

        # ---- film grain: clumpy, generated at half-res and upscaled
        #      (reads like analogue grain and stays cheap to encode)
        arr = np.asarray(frame, dtype=np.float32)
        gh, gw = H // 2, W // 2
        g = rng.standard_normal((gh, gw), dtype=np.float32) * 11.0
        g = np.asarray(Image.fromarray(g, mode="F").resize((W, H), Image.Resampling.BILINEAR))
        cb = rng.standard_normal((gh // 2, gw // 2), dtype=np.float32) * 5.0
        cb = np.asarray(Image.fromarray(cb, mode="F").resize((W, H), Image.Resampling.BILINEAR))
        cr = rng.standard_normal((gh // 2, gw // 2), dtype=np.float32) * 5.0
        cr = np.asarray(Image.fromarray(cr, mode="F").resize((W, H), Image.Resampling.BILINEAR))
        arr[..., 0] += g + cr
        arr[..., 1] += g
        arr[..., 2] += g + cb
        frame = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB")

        # ---- fades
        if t < fade_in:
            p = ease_in_out(clamp(t / fade_in))
            frame = Image.blend(Image.new("RGB", (W, H), (0, 0, 0)), frame, p)
        if t > duration - fade_out:
            p = ease_in_out(clamp((duration - t) / fade_out))
            frame = Image.blend(Image.new("RGB", (W, H), (0, 0, 0)), frame, p)
        return frame


# ----------------------------------------------------------------------------
# The edit
# ----------------------------------------------------------------------------
def build():
    scenes = [
        Scene("velvet", os.path.join(ASSET_DIR, "bg_velvet.png"), 0.0, 2.7,
              zoom=(1.0, 1.14), pan=(0.0, 0.35, 0.2, -0.3),
              grade=dict(contrast=1.12, saturation=1.05, lift=-0.02, gain=(1.04, 0.96, 0.96),
                         vignette=0.5, glow=0.10)),
        Scene("lovers", os.path.join(ASSET_DIR, "bg_lovers.png"), 2.7, 5.4,
              zoom=(1.10, 1.0), pan=(-0.2, 0.15, -0.25, 0.35),
              grade=dict(contrast=1.10, saturation=1.08, gain=(1.05, 0.98, 0.90),
                         vignette=0.55, glow=0.14)),
        Scene("petals", os.path.join(ASSET_DIR, "bg_petals.png"), 5.4, 8.1,
              zoom=(1.0, 1.12), pan=(0.25, -0.2, 0.15, 0.4),
              grade=dict(contrast=1.10, saturation=1.02, gain=(1.05, 0.97, 0.93),
                         vignette=0.55, glow=0.10)),
        Scene("painting", os.path.join(ASSET_DIR, "bg_painting.png"), 8.1, 11.4,
              zoom=(1.02, 1.16), pan=(-0.1, 0.12, 0.0, 0.28),
              grade=dict(contrast=1.08, saturation=1.05, gain=(1.05, 0.99, 0.92),
                         vignette=0.6, glow=0.10)),
    ]
    duration = 11.4
    cuts = [s.start for s in scenes[1:]]

    header = [
        Line("NO. 001", 0.0, duration, y=98, size=27, font="barlow-medium", tracking=10,
             x=86, color=CREAM, enter="fade", enter_dur=0.6, exit="cut", drift=0, shadow=0.4),
        Line("CIRCE", 0.0, duration, y=98, size=29, font="barlow-semi", tracking=13,
             x=W - 86, color=CREAM, enter="fade", enter_dur=0.6, exit="cut", drift=0, shadow=0.4),
        Line("A CIRCE LYRIC EDIT", 0.0, duration, y=H - 84, size=24, font="barlow-medium",
             tracking=9, color=CREAM, enter="fade", enter_dur=0.8, exit="cut", drift=0,
             shadow=0.4),
    ]

    lines = header + [
        # ---------------- beat 1 — velvet
        Line("Some love stories", 0.28, 2.62, y=812, size=66, font="barlow-medium",
             tracking=13, enter="track", enter_dur=0.65, exit="fade", exit_dur=0.25,
             drift=3, weight=None),
        Line("ARE NOT", 1.04, 2.72, y=1000, size=214, font="playfair", weight=800,
             tracking=-3, enter="slam", enter_dur=0.24, exit="punch", exit_dur=0.2,
             drift=5, grow=0.03, underline=True, underline_w=560, underline_h=15),

        # ---------------- beat 2 — lovers in the rain
        Line("they simply", 2.84, 5.42, y=1148, size=128, font="playfair-italic", weight=500,
             enter="rise", enter_dur=0.55, exit="blur", exit_dur=0.2, drift=4),
        Line("misbehave.", 3.62, 5.40, y=1332, size=214, font="playfair-italic", weight=900,
             enter="slam", enter_dur=0.22, exit="cut", drift=5, grow=0.035,
             underline=True, underline_w=760, underline_h=17),

        # ---------------- beat 3 — petals on the floor
        Line("and when the world", 5.52, 8.16, y=782, size=86, font="barlow-medium",
             tracking=8, enter="track", enter_dur=0.6, exit="fade", exit_dur=0.2, drift=3),
        Line("told them to stop,", 5.80, 8.16, y=894, size=86, font="barlow-medium",
             tracking=8, enter="track", enter_dur=0.6, exit="fade", exit_dur=0.2, drift=3),
        Line("they danced", 6.74, 8.14, y=1128, size=180, font="playfair-italic", weight=800,
             enter="slam", enter_dur=0.2, exit="cut", drift=5, grow=0.03),
        Line("anyway.", 7.50, 8.12, y=1352, size=246, font="playfair-italic", weight=900,
             enter="slam", enter_dur=0.22, exit="cut", drift=5, grow=0.035,
             underline=True, underline_w=800, underline_h=18),

        # ---------------- beat 4 — the old painting
        Line("— and the world", 8.30, 11.42, y=752, size=122, font="cormorant-italic",
             weight=600, enter="rise", enter_dur=0.6, exit="fade", exit_dur=0.3, drift=2),
        Line("called it a", 9.02, 11.42, y=930, size=118, font="cormorant-italic", weight=500,
             enter="rise", enter_dur=0.5, exit="fade", exit_dur=0.3, drift=2),
        Line("masterpiece.", 9.28, 11.42, y=1124, size=196, font="cormorant", weight=700,
             enter="slam", enter_dur=0.24, exit="fade", exit_dur=0.3, drift=3, grow=0.02,
             underline=True, underline_w=780, underline_h=13, underline_color=DEEP_RED),
        Line("— CIRCE", 10.42, 11.42, y=1632, size=42, font="barlow-semi", tracking=15,
             enter="track", enter_dur=0.55, exit="fade", exit_dur=0.3, drift=0, shadow=0.5),
    ]
    return scenes, lines, cuts, duration


# ----------------------------------------------------------------------------
# Frame renderer
# ----------------------------------------------------------------------------
class Renderer:
    def __init__(self):
        self.scenes, self.lines, self.cuts, self.duration = build()
        self.fx = FilmFX(seed=11)
        self.frame_i = 0

    def scene_at(self, t):
        for s in self.scenes:
            if s.start <= t < s.end:
                return s
        return self.scenes[-1]

    def frame(self, t, frame_i=0):
        sc = self.scene_at(t)
        frame = sc.render(t)
        # static header hairlines
        d = ImageDraw.Draw(frame, "RGBA")
        d.line([(86, 130), (W - 86, 130)], fill=(244, 234, 217, 70), width=1)
        d.line([(86, 132), (W - 86, 132)], fill=(0, 0, 0, 60), width=1)
        for L in self.lines:
            draw_line(frame, L, t)
        frame = self.fx.apply(frame, t, self.cuts, self.duration)
        return frame

    def render_video(self, path, t0=0.0, t1=None, crf=17):
        import imageio_ffmpeg
        t1 = self.duration if t1 is None else t1
        ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
        n0 = int(round(t0 * FPS))
        n1 = int(round(t1 * FPS))
        cmd = [
            ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
            "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS),
            "-i", "-",
            "-c:v", "libx264", "-preset", "slow", "-crf", str(crf),
            "-maxrate", "10M", "-bufsize", "20M",
            "-x264-params", "keyint=60:min-keyint=30",
            "-pix_fmt", "yuv420p", "-movflags", "+faststart",
            path,
        ]
        proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
        t_start = time.time()
        try:
            for i in range(n0, n1):
                t = i / FPS
                f = self.frame(t, i)
                proc.stdin.write(f.tobytes())
                if (i - n0) % 30 == 0:
                    el = time.time() - t_start
                    done = i - n0 + 1
                    eta = el / done * (n1 - n0 - done)
                    print(f"  frame {i}/{n1}  t={t:5.2f}s  {el:5.1f}s elapsed  eta {eta:5.1f}s",
                          flush=True)
        finally:
            proc.stdin.close()
            proc.wait()
        print(f"encoded -> {path} in {time.time() - t_start:.1f}s")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--preview", default=None, help="comma separated seconds for stills")
    ap.add_argument("--from", dest="t0", type=float, default=0.0)
    ap.add_argument("--to", dest="t1", type=float, default=None)
    ap.add_argument("--out", default=os.path.join(OUT_DIR, "circe_reel.mp4"))
    ap.add_argument("--crf", type=int, default=21)
    ap.add_argument("--poster", action="store_true", help="also save poster stills")
    args = ap.parse_args()

    os.makedirs(OUT_DIR, exist_ok=True)
    r = Renderer()

    if args.preview:
        pdir = os.path.join(OUT_DIR, "preview")
        os.makedirs(pdir, exist_ok=True)
        secs = [float(s) for s in args.preview.split(",")]
        for s in secs:
            t0 = time.time()
            f = r.frame(s)
            p = os.path.join(pdir, f"frame_{s:05.2f}.png")
            f.save(p)
            print(f"{p}  ({time.time() - t0:.2f}s)")
        return

    r.render_video(args.out, args.t0, args.t1, crf=args.crf)
    if args.poster:
        for name, s in (("poster_1", 1.6), ("poster_2", 4.6), ("poster_3", 7.8),
                        ("poster_4", 10.2)):
            r.frame(s).save(os.path.join(OUT_DIR, f"{name}.png"))


if __name__ == "__main__":
    main()
