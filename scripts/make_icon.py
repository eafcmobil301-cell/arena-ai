#!/usr/bin/env python3
# آیکون برنامه — ماهواره + موشک روی زمینه آبی تیره (خروجی: پوشه‌های mipmap)
import os, sys, math
from PIL import Image, ImageDraw, ImageFilter

def make(size):
    S = size
    img = Image.new('RGBA', (S, S), (8, 16, 32, 255))
    d = ImageDraw.Draw(img)
    # گوی زمین (جزیره)
    cx, cy, R = S * 0.5, S * 0.62, S * 0.34
    d.ellipse([cx - R, cy - R, cx + R, cy + R], fill=(20, 70, 120, 255))
    d.ellipse([cx - R, cy - R, cx + R, cy + R], outline=(90, 180, 255, 255), width=max(2, S // 48))
    # جزیره‌ها
    d.ellipse([cx - R * 0.5, cy - R * 0.2, cx + R * 0.1, cy + R * 0.35], fill=(46, 134, 90, 255))
    d.ellipse([cx + R * 0.15, cy - R * 0.45, cx + R * 0.6, cy - R * 0.05], fill=(190, 120, 60, 255))
    # حلقه مدار ماهواره
    for w in (max(2, S // 40),):
        d.arc([cx - R * 1.35, cy - R * 1.35, cx + R * 1.35, cy + R * 1.35], 200, 340, fill=(130, 210, 255, 255), width=w)
    # ماهواره (بدنه + پنل خورشیدی)
    mx, my = cx + R * 0.95, cy - R * 0.95
    s = S * 0.11
    d.rectangle([mx - s * 0.5, my - s * 0.4, mx + s * 0.5, my + s * 0.4], fill=(230, 236, 244, 255))
    d.rectangle([mx - s * 1.7, my - s * 0.25, mx - s * 0.6, my + s * 0.25], fill=(60, 120, 220, 255))
    d.rectangle([mx + s * 0.6, my - s * 0.25, mx + s * 1.7, my + s * 0.25], fill=(60, 120, 220, 255))
    # موشک صعودی با شعله
    rx = cx - R * 0.1
    top, bot = S * 0.10, cy - R * 0.3
    d.polygon([(rx, top), (rx - S * 0.045, top + S * 0.12), (rx + S * 0.045, top + S * 0.12)], fill=(240, 244, 250, 255))
    d.rectangle([rx - S * 0.035, top + S * 0.11, rx + S * 0.035, bot], fill=(220, 60, 45, 255))
    # شعله
    fl = (rx, bot + S * 0.10)
    d.polygon([(rx - S * 0.05, bot), (rx + S * 0.05, bot), fl], fill=(255, 170, 40, 255))
    d.polygon([(rx - S * 0.025, bot), (rx + S * 0.025, bot), (rx, bot + S * 0.06)], fill=(255, 240, 150, 255))
    # درخشش گوشه‌ها
    glow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse([cx - R * 1.5, cy - R * 1.5, cx + R * 1.5, cy + R * 1.5], outline=(80, 160, 255, 60), width=max(3, S // 24))
    glow = glow.filter(ImageFilter.GaussianBlur(S / 28))
    img = Image.alpha_composite(img, glow)
    return img

if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else 'res'
    sizes = {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}
    for dens, s in sizes.items():
        p = os.path.join(out, f'mipmap-{dens}', 'ic_launcher.png')
        os.makedirs(os.path.dirname(p), exist_ok=True)
        make(s).save(p)
        print('icon ->', p)
