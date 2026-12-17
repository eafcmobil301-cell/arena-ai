"""
arena_ear.stems
===============
تفکیک «تقریبی» لایه‌های صدا تا خودت هم بتوانی بشنوی برنامه چه چیزهایی شنیده:
آواز (کانال میانی)، درام/کوبنده، بیس، و بقیهٔ هارمونی.

این جداسازی ساده و کلاسیک است (Mid/Side + HPSS + فیلتر باند)، نه مدل عصبی.
برای جداسازی دقیق‌تر: facebookresearch/demucs یا harvardnlp/audio-split.
"""
from __future__ import annotations

import os

import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfiltfilt

SR = 22050


def _bp(y, sr, lo, hi, order=4):
    nyq = sr / 2
    lo, hi = max(lo, 20.0), min(hi, nyq * 0.98)
    if lo >= hi:
        return np.zeros_like(y)
    return sosfiltfilt(butter(order, [lo / nyq, hi / nyq], btype="band", output="sos"), y)


def _lp(y, sr, cut):
    return sosfiltfilt(butter(4, cut / (sr / 2), btype="low", output="sos"), y)


def _hp(y, sr, cut):
    return sosfiltfilt(butter(4, cut / (sr / 2), btype="high", output="sos"), y)


def _save(path: str, y: np.ndarray, sr: int):
    peak = float(np.max(np.abs(y))) or 1.0
    sf.write(path, np.clip(y / peak * 0.92, -1, 1), sr, subtype="PCM_16")
    return {"path": os.path.basename(path),
            "seconds": round(len(y) / sr, 1),
            "kb": round(os.path.getsize(path) / 1024, 1)}


def separate_stems(loaded, out_dir: str) -> dict:
    """loaded: arena_ear.analyze.Loaded"""
    os.makedirs(out_dir, exist_ok=True)
    sr = loaded.sr
    st = loaded.y_stereo
    if st.shape[0] >= 2:
        mid = (st[0] + st[1]) / 2.0
        side = (st[0] - st[1]) / 2.0
    else:
        mid = st[0]
        side = np.zeros_like(mid)

    import librosa
    if loaded.native_sr != sr:
        mid = librosa.resample(mid, orig_sr=loaded.native_sr, target_sr=sr)
        side = librosa.resample(side, orig_sr=loaded.native_sr, target_sr=sr)

    mid_h, mid_p = librosa.effects.hpss(mid.astype(np.float32))
    side_h, side_p = librosa.effects.hpss(side.astype(np.float32))

    # آواز معمولاً در مرکز استریو است؛ کانال میانی منهای باند بیس
    vocals = _hp(_bp(mid_h, sr, 180, 9000), sr, 180)
    # درام: بخش کوبندهٔ میانه + های‌هت استریو
    drums = mid_p + 0.6 * side_p + 0.25 * _hp(mid, sr, 6000)
    # بیس: پایین‌ترین باند هارمونیک
    bass = _lp(mid_h, sr, 180)
    # بقیه: هارمونی میانی/استریو
    other = side_h + _bp(mid_h, sr, 900, 9000) * 0.8

    out = {}
    for name, sig in (("vocals", vocals), ("drums", drums),
                      ("bass", bass), ("other", other)):
        out[name] = _save(os.path.join(out_dir, f"{name}.wav"), sig, sr)
    out["note"] = ("جداسازی تقریبی (Mid/Side + HPSS + فیلتر باند)؛ برای کیفیت استودیویی "
                   "از demucs استفاده کن.")
    return out
