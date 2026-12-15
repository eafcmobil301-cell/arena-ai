#!/usr/bin/env python3
"""Temporary coverage plates for shots whose dedicated key plate is not generated yet.

The 2.5D cut needs a frame for every shot.  While a dedicated AI key plate is
still missing, this helper derives an honest *coverage* plate from an existing
related frame of the same scene (re-crop + re-grade + mirror — a normal editorial
practice), and records the substitution in ``state/coverage_temp.json`` so the
report never claims a dedicated plate that does not exist.

Run once; delete the generated files (and this note) when the real plates land.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageEnhance, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
FRAMES = ROOT / "assets" / "frames"

# target_id -> (source_id, crop(relative box), mirror, blend-to-blue, brightness, saturation, blur)
RECIPES = {
    "S06_02": ("S06_01", (0.18, 0.02, 0.98, 0.86), True, 0.14, 0.80, 0.72, 0.0),
    "S06_03": ("S06_01", (0.04, 0.10, 0.62, 0.98), True, 0.10, 0.86, 0.68, 0.6),
    "S07_01": ("S06_01", (0.00, 0.46, 0.72, 1.00), False, 0.34, 0.62, 0.34, 1.4),
    "S07_02": ("S02_01", (0.05, 0.00, 0.95, 0.92), False, 0.30, 0.58, 0.40, 0.4),
    "S08_01": ("S02_02", (0.00, 0.06, 0.82, 1.00), True, 0.22, 0.66, 0.58, 0.5),
    "S08_02": ("S03_02", (0.06, 0.04, 0.90, 0.96), True, 0.26, 0.70, 0.52, 0.8),
}


def grade(img: Image.Image, blue: float, bright: float, sat: float, blur: float) -> Image.Image:
    if blur:
        img = img.filter(ImageFilter.GaussianBlur(blur))
    img = ImageEnhance.Brightness(img).enhance(bright)
    img = ImageEnhance.Color(img).enhance(sat)
    arr = np.asarray(img).astype(np.float32)
    arr[..., 2] = np.clip(arr[..., 2] * (1.0 + blue) + blue * 22.0, 0, 255)
    arr[..., 0] = np.clip(arr[..., 0] * (1.0 - blue * 0.35), 0, 255)
    return Image.fromarray(arr.astype(np.uint8))


def main() -> None:
    made: dict[str, dict] = {}
    for target, (source, box, mirror, blue, bright, sat, blur) in RECIPES.items():
        dst = FRAMES / f"{target}.jpg"
        if dst.exists():
            continue
        src_path = FRAMES / f"{source}.jpg"
        if not src_path.exists():
            print(f"skip {target}: no source {source}")
            continue
        img = Image.open(src_path).convert("RGB")
        w, h = img.size
        crop = img.crop((int(box[0] * w), int(box[1] * h), int(box[2] * w), int(box[3] * h)))
        if mirror:
            crop = crop.transpose(Image.FLIP_LEFT_RIGHT)
        crop = crop.resize((1376, 768), Image.LANCZOS)
        crop = grade(crop, blue, bright, sat, blur)
        crop.save(dst, quality=92)
        made[target] = {"source": source, "kind": "temporary_coverage", "box": box, "mirror": mirror}
        print(f"made {dst.name} from {source}")

    ledger = ROOT / "state" / "coverage_temp.json"
    existing = json.loads(ledger.read_text()) if ledger.exists() else {}
    existing.update(made)
    ledger.write_text(json.dumps(existing, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
