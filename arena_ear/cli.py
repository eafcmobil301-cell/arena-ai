"""
arena_ear.cli
=============
python -m arena_ear.cli song.mp3 --stems --out reports/song
"""
from __future__ import annotations

import argparse
import json
import os
import sys

from .analyze import analyze
from .report import build
from . import narrate as N


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(
        prog="arena_ear",
        description="به فایل صوتی «گوش می‌دهد» و آنچه شنیده را توصیف می‌کند "
                    "(بدون تبدیل آهنگ به متن).")
    ap.add_argument("audio", help="مسیر فایل صوتی (wav, mp3, ogg, flac…)")
    ap.add_argument("--out", "-o", default=None, help="پوشهٔ خروجی گزارش")
    ap.add_argument("--stems", action="store_true", help="تفکیک تقریبی لایه‌ها (آواز/درام/بیس/بقیه)")
    ap.add_argument("--max-seconds", type=float, default=420.0, help="سقف طول تحلیل (ثانیه)")
    ap.add_argument("--json-only", action="store_true", help="فقط چاپ JSON")
    args = ap.parse_args(argv)

    if not os.path.isfile(args.audio):
        print(f"فایل پیدا نشد: {args.audio}", file=sys.stderr)
        return 2

    out = args.out or os.path.join("reports", os.path.splitext(os.path.basename(args.audio))[0])
    res = analyze(args.audio, max_seconds=args.max_seconds,
                  with_stems=args.stems, out_dir=out)
    files = build(res, out, title=os.path.basename(args.audio))

    if args.json_only:
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0

    print(f"\n🎧 {res['file']}")
    print(f"   {N.headline(res)}\n")
    for line in N.observation_list(res):
        print(" •", line)
    print("\nخط زمانی:")
    chorus = res["structure"].get("chorus_label_guess")
    for s in res["structure"].get("sections", []):
        print(f"  {N.mmss(s['start'])}–{N.mmss(s['end'])} [{s['label']}] "
              f"{N.section_text(s, chorus)}")
    print("\nگزارش‌ها:")
    for k, v in files.items():
        print(f"  {k}: {v}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
