#!/usr/bin/env python3
# تولید تکسچرهای بزرگ باکیفیت برای بازی (خروجی: textures/)
# هر تکسچر واقعاً در بازی استفاده می‌شود (نقشه زمین، فایساد شهر، آب، جنگل، ...)
import os, math, sys
import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'textures')
os.makedirs(OUT, exist_ok=True)

def vnoise(h, w, freq, seed, octaves=5, gain=0.5):
    """فیلد نویز چندلایه (value noise) با درهم‌ریزی — آرایه float32 در [0,1]."""
    rng = np.random.default_rng(seed)
    total = np.zeros((h, w), np.float32)
    amp, norm, f = 1.0, 0.0, freq
    for _ in range(octaves):
        gh, gw = max(2, int(h / max(1, w) * f) + 2), max(2, int(f) + 2)
        grid = rng.random((gh, gw)).astype(np.float32)
        # بزرگ‌نمایی نرم با PIL (bicubic)
        up = np.asarray(Image.fromarray((grid * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC), np.float32) / 255.0
        total += amp * up
        norm += amp
        amp *= gain
        f *= 2.03
    return total / norm

def to_img(arr_rgb):
    return Image.fromarray(np.clip(arr_rgb * 255, 0, 255).astype(np.uint8))

def save(img, name, target_mb=None):
    path = os.path.join(OUT, name)
    img.save(path, format='PNG', optimize=False)
    mb = os.path.getsize(path) / 1e6
    print(f'  {name:24s} {img.size[0]}x{img.size[1]}  {mb:7.1f} MB', flush=True)
    return mb

# ─────────────────────────────────────────────
# ۱) نقشه ماهواره‌ای زمین — 4096² (بزرگ‌ترین، اصلی)
# ─────────────────────────────────────────────
def gen_terrain_sat():
    N = 4096
    print('terrain_sat (4096)...', flush=True)
    # نویزهای زمین‌شناسی
    large = vnoise(N, N, 6, seed=11, octaves=6)      # توده‌های بزرگ
    med   = vnoise(N, N, 18, seed=22, octaves=5)     # میانی
    fine  = vnoise(N, N, 64, seed=33, octaves=4)     # ریز
    forest= vnoise(N, N, 10, seed=44, octaves=5)
    urb   = vnoise(N, N, 4,  seed=55, octaves=4)
    # مختصات نقشه: بازتاب heightAt — دو جزیره در ±10000
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    wx = (xx / N - 0.5) * 44000.0
    wz = (yy / N - 0.5) * 44000.0
    def isl_mask(cx, cz, r):
        d = np.sqrt((wx - cx) ** 2 + (wz - cz) ** 2) / r
        edge = (large - 0.5) * 0.35
        t = d + edge
        m = np.clip(1.0 - np.clip((t - 0.55) / 0.49, 0, 1), 0, 1)
        return m * m * (3 - 2 * m)
    m1 = isl_mask(-10200, 2800, 7800)
    m2 = isl_mask(10600, -3600, 8400)
    land = np.maximum(m1, m2)
    # رنگ دریا
    depth = np.clip(1 - land, 0, 1)
    r = 10 + 18 * (1 - depth) ** 2 + 14 * fine
    g = 40 + 46 * (1 - depth) ** 2 + 22 * fine
    b = 74 + 50 * (1 - depth) ** 2 + 14 * fine
    # ساحل شنی
    beach = (land > 0.02) & (land < 0.16)
    sand = np.clip((land - 0.02) / 0.14, 0, 1)
    r = np.where(beach, r * (1 - sand) + 214 * sand, r)
    g = np.where(beach, g * (1 - sand) + 200 * sand, g)
    b = np.where(beach, b * (1 - sand) + 156 * sand, b)
    # خشکی
    grass_r = 96 + 70 * med
    grass_g = 138 + 62 * med
    grass_b = 74 + 46 * med
    fr = (forest > 0.56)
    r = np.where(land > 0.16, grass_r, r); g = np.where(land > 0.16, grass_g, g); b = np.where(land > 0.16, grass_b, b)
    # جنگل تیره
    r = np.where(fr & (land > 0.16), 34 + 30 * fine, r)
    g = np.where(fr & (land > 0.16), 78 + 40 * fine, g)
    b = np.where(fr & (land > 0.16), 44 + 26 * fine, b)
    # ارتفاعات/سنگ (با نویز بزرگ)
    rocky = (large > 0.66) & (land > 0.45)
    r = np.where(rocky, 138 + 44 * fine, r); g = np.where(rocky, 134 + 40 * fine, g); b = np.where(rocky, 122 + 38 * fine, b)
    # لکه‌های شهری (خاکستری با الگو)
    urban = (urb > 0.665) & (land > 0.3) & (fine > 0.4)
    r = np.where(urban, 118 + 34 * fine, r); g = np.where(urban, 116 + 32 * fine, g); b = np.where(urban, 112 + 30 * fine, b)
    # شبکه جاده‌ها: خطوط مستقیم با نویز
    road = np.zeros((N, N), bool)
    for ang in (0.32, 1.21, 2.15):
        proj = (xx * math.cos(ang) + yy * math.sin(ang))
        spacing = 460.0 + 180 * ((xx * math.sin(ang) - yy * math.cos(ang)) / N * 6)
        ph = np.abs(((proj % spacing) / spacing) - 0.5) * spacing
        road |= (ph < 4.5) & (land > 0.2)
    r = np.where(road, 58, r); g = np.where(road, 60, g); b = np.where(road, 64, b)
    rgb = np.stack([r, g, b], -1) / 255.0
    rgb = np.clip(rgb + (fine[..., None] - 0.5) * 0.10, 0, 1)   # دانه‌داری ماهواره‌ای
    gr = np.random.default_rng(999).random((N, N, 1)).astype(np.float32)
    rgb = np.clip(rgb + (gr - 0.5) * 0.075, 0, 1)               # گرین سنسور ماهواره (تمام‌پیکسل)
    return save(to_img(rgb), 'terrain_sat.png')

# ─────────────────────────────────────────────
# ۲) فایساد شهر با جزئیات بالا — 4096² (نور شب + نقشه ساختمان)
# ─────────────────────────────────────────────
def gen_city_facade():
    N = 4096
    print('city_facade (4096)...', flush=True)
    rng = np.random.default_rng(7)
    img = np.zeros((N, N, 3), np.float32)
    # بتن
    grain = vnoise(N, N, 90, seed=71, octaves=4)
    base = 0.32 + 0.18 * grain
    img[..., 0] = base; img[..., 1] = base * 0.99; img[..., 2] = base * 0.97
    # شبکه پنجره‌ها با جزئیات
    cell = 64
    lit = rng.random((N // cell, N // cell)) < 0.46
    warm = rng.random((N // cell, N // cell)) < 0.75
    for gy in range(N // cell):
        for gx in range(N // cell):
            y0, x0 = gy * cell, gx * cell
            # قاب پنجره
            img[y0 + 6:y0 + cell - 6, x0 + 6:x0 + cell - 6] = 0.10
            # شیشه
            gy0, gy1 = y0 + 10, y0 + cell - 10
            gx0, gx1 = x0 + 10, x0 + cell - 10
            if lit[gy, gx]:
                if warm[gy, gx]:
                    img[gy0:gy1, gx0:gx1, 0] = 0.98
                    img[gy0:gy1, gx0:gx1, 1] = 0.82
                    img[gy0:gy1, gx0:gx1, 2] = 0.45
                else:
                    img[gy0:gy1, gx0:gx1, 0] = 0.66
                    img[gy0:gy1, gx0:gx1, 1] = 0.86
                    img[gy0:gy1, gx0:gx1, 2] = 1.0
            else:
                img[gy0:gy1, gx0:gx1] = 0.14 + 0.08 * grain[gy0:gy1, gx0:gx1, None]
            # جداکننده طبقات
            if gy % 4 == 0:
                img[y0:y0 + 4, :] = 0.42
    # کمی کثیفی و سایه
    dirt = vnoise(N, N, 24, seed=72, octaves=4)
    img *= (0.8 + 0.4 * dirt)[..., None]
    gr = np.random.default_rng(77).random((N, N, 1)).astype(np.float32)
    img = np.clip(img + (gr - 0.5) * 0.085, 0, 1)
    return save(to_img(np.clip(img, 0, 1)), 'city_facade.png')

# ─────────────────────────────────────────────
# بقیه تکسچرها 2048²
# ─────────────────────────────────────────────
def gen_detail_normal():
    N = 2048
    print('normal_detail (2048)...', flush=True)
    h = vnoise(N, N, 48, seed=101, octaves=5)
    h2 = vnoise(N, N, 160, seed=102, octaves=3)
    wn = np.random.default_rng(103).random((N, N)).astype(np.float32)
    h = h * 0.62 + h2 * 0.26 + wn * 0.12
    gy, gx = np.gradient(h)
    strength = 6.0
    nx, ny, nz = -gx * strength, -gy * strength, np.ones_like(h)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz)
    rgb = np.stack([nx / ln, ny / ln, nz / ln], -1) * 0.5 + 0.5
    return save(to_img(rgb), 'normal_detail.png')

def gen_water_normal():
    N = 2048
    print('water_normal (2048)...', flush=True)
    a = vnoise(N, N, 26, seed=201, octaves=4)
    b = vnoise(N, N, 90, seed=202, octaves=3)
    # موج‌های جهت‌دار
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    w = np.sin(xx / 14 + a * 9) * 0.5 + np.sin(yy / 22 + b * 7) * 0.5
    wn = np.random.default_rng(203).random((N, N)).astype(np.float32)
    h = a * 0.55 + b * 0.25 + w * 0.2 + wn * 0.10
    gy, gx = np.gradient(h)
    nx, ny, nz = -gx * 9.0, -gy * 9.0, np.ones_like(h)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz)
    rgb = np.stack([nx / ln, ny / ln, nz / ln], -1) * 0.5 + 0.5
    return save(to_img(rgb), 'water_normal.png')

def gen_ground_rough():
    N = 2048
    print('ground_rough (2048)...', flush=True)
    n1 = vnoise(N, N, 30, seed=301, octaves=5)
    n2 = vnoise(N, N, 120, seed=302, octaves=4)
    wn = np.random.default_rng(303).random((N, N)).astype(np.float32)
    v = np.clip(0.65 + 0.3 * n1 + 0.12 * (n2 - 0.5) + (wn - 0.5) * 0.16, 0, 1)
    rgb = np.stack([v, v, v], -1)
    return save(to_img(rgb), 'ground_rough.png')

def gen_road_asphalt():
    N = 1024
    print('road_asphalt (1024)...', flush=True)
    n = vnoise(N, N, 120, seed=401, octaves=4)
    wn = np.random.default_rng(403).random((N, N)).astype(np.float32)
    v = 0.20 + 0.14 * n + (wn - 0.5) * 0.10
    rgb = np.stack([v, v * 1.01, v * 1.04], -1)
    # ترک‌های ریز
    rng = np.random.default_rng(4)
    for _ in range(40):
        x = rng.integers(0, N); y = rng.integers(0, N)
        ln = rng.integers(30, 140)
        for i in range(ln):
            x2 = min(N - 1, x + rng.integers(-2, 3)); y2 = min(N - 1, y + rng.integers(-2, 3))
            rgb[y, x] *= 0.55
            x, y = x2, y2
    return save(to_img(np.clip(rgb, 0, 1)), 'road_asphalt.png')

def gen_cloud_sheet():
    N = 2048
    print('cloud_sheet (2048)...', flush=True)
    n = vnoise(N, N, 7, seed=501, octaves=6)
    n2 = vnoise(N, N, 22, seed=502, octaves=4)
    a = np.clip((n * 0.75 + n2 * 0.25 - 0.36) * 2.4, 0, 1)
    v = 0.72 + 0.28 * n2
    rgb = np.stack([v, v, v * 1.03], -1)
    img = np.dstack([rgb, a[..., None]])
    out = Image.fromarray(np.clip(img * 255, 0, 255).astype(np.uint8), 'RGBA')
    path = os.path.join(OUT, 'cloud_sheet.png')
    out.save(path, format='PNG', optimize=False)
    print(f'  {"cloud_sheet.png":24s} {N}x{N}  {os.path.getsize(path)/1e6:7.1f} MB', flush=True)
    return os.path.getsize(path) / 1e6

def gen_forest_detail():
    N = 2048
    print('forest_detail (2048)...', flush=True)
    n = vnoise(N, N, 70, seed=601, octaves=5)
    n2 = vnoise(N, N, 190, seed=602, octaves=3)
    wn = np.random.default_rng(603).random((N, N)).astype(np.float32)
    r = 0.13 + 0.16 * n + (wn - 0.5) * 0.10
    g = 0.34 + 0.30 * n + 0.10 * n2 + (wn - 0.5) * 0.14
    b = 0.16 + 0.14 * n2 + (wn - 0.5) * 0.08
    rgb = np.stack([r, g, b], -1)
    return save(to_img(np.clip(rgb, 0, 1)), 'forest_detail.png')

def gen_fireball():
    N = 1024
    print('fireball (1024)...', flush=True)
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    cx = cy = N / 2
    d = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) / (N / 2)
    n = vnoise(N, N, 30, seed=701, octaves=5)
    edge = np.clip(1 - d + (n - 0.5) * 0.7, 0, 1)
    core = np.clip(1 - d * 1.4, 0, 1)
    r = np.clip(core * 1.6 + edge * 0.9, 0, 1)
    g = np.clip(core * 1.1 + edge * edge * 0.55, 0, 1)
    b = np.clip(edge * edge * edge * 0.35, 0, 1)
    a = np.clip(edge * 1.8, 0, 1)
    img = np.dstack([r, g, b, a])
    out = Image.fromarray(np.clip(img * 255, 0, 255).astype(np.uint8), 'RGBA')
    path = os.path.join(OUT, 'fireball.png')
    out.save(path, format='PNG', optimize=False)
    print(f'  {"fireball.png":24s} {N}x{N}  {os.path.getsize(path)/1e6:7.1f} MB', flush=True)
    return os.path.getsize(path) / 1e6

def gen_minimap_sat():
    N = 2048
    print('minimap_sat (2048)...', flush=True)
    # نسخه کوچک‌تر همان نقشه ماهواره‌ای
    img = gen_terrain_sat_small(N)
    return save(img, 'minimap_sat.png')

def gen_terrain_sat_small(N):
    large = vnoise(N, N, 5, seed=11, octaves=6)
    fine  = vnoise(N, N, 40, seed=33, octaves=4)
    forest= vnoise(N, N, 9, seed=44, octaves=5)
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    wx = (xx / N - 0.5) * 44000.0
    wz = (yy / N - 0.5) * 44000.0
    def isl_mask(cx, cz, r):
        d = np.sqrt((wx - cx) ** 2 + (wz - cz) ** 2) / r
        t = d + (large - 0.5) * 0.35
        m = np.clip(1.0 - np.clip((t - 0.55) / 0.49, 0, 1), 0, 1)
        return m * m * (3 - 2 * m)
    land = np.maximum(isl_mask(-10200, 2800, 7800), isl_mask(10600, -3600, 8400))
    r = 12 + 20 * land + 12 * fine
    g = 44 + 50 * land + 20 * fine
    b = 76 + 46 * land + 12 * fine
    fr = (forest > 0.56) & (land > 0.2)
    r = np.where(fr, 36 + 26 * fine, r); g = np.where(fr, 82 + 38 * fine, g); b = np.where(fr, 46 + 24 * fine, b)
    beach = (land > 0.02) & (land < 0.14)
    r = np.where(beach, 210, r); g = np.where(beach, 196, g); b = np.where(beach, 152, b)
    rgb = np.stack([r, g, b], -1) / 255.0
    return to_img(np.clip(rgb, 0, 1))


def gen_debris_atlas():
    N = 1024
    print('debris_atlas (2048)...', flush=True)
    n = vnoise(N, N, 60, seed=801, octaves=5)
    n2 = vnoise(N, N, 170, seed=802, octaves=4)
    wn = np.random.default_rng(803).random((N, N)).astype(np.float32)
    v = 0.28 + 0.30 * n + 0.18 * n2 + (wn - 0.5) * 0.24
    # لکه‌های تیره سوختگی
    burn = vnoise(N, N, 12, seed=804, octaves=4)
    v = np.where(burn > 0.68, v * 0.35, v)
    r = np.clip(v * 1.06, 0, 1); g = np.clip(v * 0.97, 0, 1); b = np.clip(v * 0.88, 0, 1)
    return save(to_img(np.stack([r, g, b], -1)), 'debris_atlas.png')

def gen_metal_plate():
    N = 1024
    print('metal_plate (1024)...', flush=True)
    n = vnoise(N, N, 80, seed=901, octaves=4)
    wn = np.random.default_rng(903).random((N, N)).astype(np.float32)
    v = 0.55 + 0.25 * n + (wn - 0.5) * 0.12
    # پنل‌های فلزی
    yy, xx = np.mgrid[0:N, 0:N]
    seam = ((xx % 128) < 3) | ((yy % 128) < 3)
    v = np.where(seam, v * 0.55, v)
    # زنگ‌زدگی موضعی
    rust = vnoise(N, N, 16, seed=904, octaves=4)
    r = np.where(rust > 0.7, np.clip(v * 1.25, 0, 1), v)
    g = np.where(rust > 0.7, v * 0.75, v)
    b = np.where(rust > 0.7, v * 0.5, v * 1.03)
    return save(to_img(np.clip(np.stack([r, g, b], -1), 0, 1)), 'metal_plate.png')

def gen_runway_tex():
    """علائم واقعی باند (ICAO): کلید آستانه، خط مرکزی خط‌چین، TDZ، خطوط لبه"""
    N = 1024
    print('runway_tex (1024, ICAO markings)...', flush=True)
    wn = np.random.default_rng(1001).random((N, N)).astype(np.float32)
    n = vnoise(N, N, 100, seed=1002, octaves=4)
    v = 0.19 + 0.09 * n + (wn - 0.5) * 0.10
    rgb = np.stack([v, v * 1.01, v * 1.03], -1)
    W = [0.93, 0.93, 0.95]
    WB = [0.96, 0.96, 0.98]
    # خطوط لبه باند
    rgb[:, 24:38] = W
    rgb[:, N - 38:N - 24] = W
    # خط مرکزی خط‌چین
    for y in range(24, N - 60, 86):
        rgb[y:y + 54, N // 2 - 7:N // 2 + 7] = W
    # کلیدهای آستانه (piano keys) در هر دو انتها
    for y0 in (16, N - 166):
        for i in range(8):
            x0 = 118 + i * 98
            rgb[y0:y0 + 150, x0:x0 + 60] = WB
    # علائم منطقهٔ فرود (TDZ): سه جفت میله در دو سمت محور
    for base in (250, N - 430):
        for k in range(3):
            y = base + k * 58
            rgb[y:y + 26, N // 2 - 168:N // 2 - 44] = W
            rgb[y:y + 26, N // 2 + 44:N // 2 + 168] = W
    # علائم عرضی جانبی (ناوبری تاکسی)
    for y in range(60, N - 60, 140):
        rgb[y:y + 46, 56:150] = [0.9, 0.9, 0.92]
        rgb[y:y + 46, N - 150:N - 56] = [0.9, 0.9, 0.92]
    return save(to_img(np.clip(rgb, 0, 1)), 'runway_tex.png')

def gen_smoke_puff():
    N = 1024
    print('smoke_puff (1024)...', flush=True)
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    d = np.sqrt((xx - N/2)**2 + (yy - N/2)**2) / (N/2)
    n = vnoise(N, N, 14, seed=1101, octaves=5)
    a = np.clip((1 - d) * (0.5 + n) * 1.5, 0, 1)
    a = a * a * (3 - 2 * a)
    v = 0.55 + 0.35 * n
    img = np.dstack([v, v, v, a])
    out = Image.fromarray(np.clip(img * 255, 0, 255).astype(np.uint8), 'RGBA')
    path = os.path.join(OUT, 'smoke_puff.png')
    out.save(path, format='PNG', optimize=False)
    print(f'  {"smoke_puff.png":24s} {N}x{N}  {os.path.getsize(path)/1e6:7.1f} MB', flush=True)
    return os.path.getsize(path) / 1e6

def gen_water_foam():
    N = 2048
    print('water_foam (2048)...', flush=True)
    n = vnoise(N, N, 40, seed=1201, octaves=5)
    n2 = vnoise(N, N, 130, seed=1202, octaves=4)
    wn = np.random.default_rng(1203).random((N, N)).astype(np.float32)
    v = np.clip(0.75 + 0.2 * n + (wn - 0.5) * 0.10, 0, 1)
    a = np.clip((n * 0.7 + n2 * 0.3 - 0.42) * 2.6, 0, 1)
    img = np.dstack([v, v, v, a])
    out = Image.fromarray(np.clip(img * 255, 0, 255).astype(np.uint8), 'RGBA')
    path = os.path.join(OUT, 'water_foam.png')
    out.save(path, format='PNG', optimize=False)
    print(f'  {"water_foam.png":24s} {N}x{N}  {os.path.getsize(path)/1e6:7.1f} MB', flush=True)
    return os.path.getsize(path) / 1e6

if __name__ == '__main__':
    only = sys.argv[1] if len(sys.argv) > 1 else None
    total = 0.0
    jobs = [
        ('terrain_sat', gen_terrain_sat),
        ('city_facade', gen_city_facade),
        ('normal_detail', gen_detail_normal),
        ('water_normal', gen_water_normal),
        ('ground_rough', gen_ground_rough),
        ('road_asphalt', gen_road_asphalt),
        ('cloud_sheet', gen_cloud_sheet),
        ('forest_detail', gen_forest_detail),
        ('fireball', gen_fireball),
        ('minimap_sat', gen_minimap_sat),
        ('debris_atlas', gen_debris_atlas),
        ('metal_plate', gen_metal_plate),
        ('runway_tex', gen_runway_tex),
        ('smoke_puff', gen_smoke_puff),
        ('water_foam', gen_water_foam),
    ]
    for name, fn in jobs:
        if only and only not in name:
            continue
        total += fn()
    print(f'مجموع: {total:.1f} MB', flush=True)
