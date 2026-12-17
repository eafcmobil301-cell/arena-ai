"""آزمون دودی: گوش روی یک آهنگ با حقیقت مشخص باید چیزهای معقول بشنود."""
from __future__ import annotations

import os
import sys
import tempfile

import numpy as np
import soundfile as sf

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from arena_ear.analyze import analyze  # noqa: E402
from tests.make_test_song import song  # noqa: E402


def main() -> int:
    y = song()   # ۴۸ ثانیه: ۴ میزان اینترو + ۸ کوپله + ۸ کورس + ۴ اوترو
    path = os.path.join(tempfile.gettempdir(), "arena_ear_smoke.wav")
    sf.write(path, y, 44100, subtype="PCM_16")

    a = analyze(path, with_stems=False)

    bpm = a["rhythm"]["bpm"]
    assert 105 <= bpm <= 135, f"تمپو دور از انتظار: {bpm}"
    assert a["key"]["mode"] in {"major", "minor"}, a["key"]
    assert a["key"]["name_en"].startswith("A"), f"گام باید لا مینور باشد: {a['key']}"
    assert a["structure"]["sections"], "بخشی پیدا نشد"
    assert a["chords"]["progression"], "آکوردی پیدا نشد"
    assert 1 <= len(a["chords"]["unique"]) <= 24
    assert a["loudness"]["lufs"] is not None
    assert "lyrics" not in a and "transcript" not in a, "نباید هیچ متنی از آهنگ استخراج شود"
    assert a["vocals"]["has_vocals_guess"] in (True, False)

    print("OK —", a["key"]["name_fa"], bpm, "BPM ·",
          len(a["structure"]["sections"]), "بخش ·",
          "،".join(a["chords"]["unique"][:6]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
