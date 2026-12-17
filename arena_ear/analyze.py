"""
arena_ear.analyze
=================
«گوش» برنامه‌ای: به فایل صوتی نگاه نمی‌کند که متنش کند؛ خودِ موج صوتی را
اندازه‌گیری می‌کند. خروجی: توصیف کمّی و کیفی آنچه در آهنگ شنیده می‌شود.

هیچ تبدیل گفتار-به-متن (ASR) و هیچ استخراج شعر (lyrics) در این ماژول نیست.
"""
from __future__ import annotations

import math
import os
from dataclasses import dataclass

import librosa
import numpy as np
import pyloudnorm as pyln
import soundfile as sf
from scipy.signal import butter, sosfiltfilt

SR = 22050
HOP = 512
MAX_SECONDS_DEFAULT = 420.0  # ۷ دقیقه؛ برای سرعت تحلیل

# ---------------------------------------------------------------- utilities


def _f(x, nd: int = 3):
    """numpy → float تمیز و قابل‌سریال‌سازی."""
    if x is None:
        return None
    try:
        v = float(x)
    except (TypeError, ValueError):
        return x
    if not math.isfinite(v):
        return None
    return round(v, nd)


def _arr(x, nd: int = 4):
    return [_f(v, nd) for v in np.asarray(x).ravel()]


def _norm(v: np.ndarray) -> np.ndarray:
    v = np.asarray(v, dtype=float)
    n = np.linalg.norm(v, axis=0, keepdims=True)
    n[n == 0] = 1.0
    return v / n


def _db(x: float) -> float:
    return 20.0 * math.log10(max(float(x), 1e-10))


# ---------------------------------------------------------------- loading


@dataclass
class Loaded:
    y: np.ndarray          # mono @ SR برای تحلیل
    sr: int
    y_stereo: np.ndarray   # (2, n) یا (1, n) برای تفکیک تقریبی استم‌ها
    native_sr: int
    duration: float
    truncated: bool


def load_audio(path: str, max_seconds: float = MAX_SECONDS_DEFAULT) -> Loaded:
    info = sf.info(path)
    native_sr = info.samplerate
    duration = float(info.duration)
    truncated = duration > max_seconds

    y_stereo, sr_n = sf.read(path, always_2d=True, dtype="float32",
                             frames=int(max_seconds * native_sr))
    # soundfile: (n, ch)
    y_stereo = np.ascontiguousarray(y_stereo.T)
    if y_stereo.shape[0] > 2:
        y_stereo = y_stereo[:2]
    if y_stereo.shape[0] == 1:
        y_stereo = np.vstack([y_stereo, y_stereo])

    mono = y_stereo.mean(axis=0)
    if sr_n != SR:
        y = librosa.resample(mono, orig_sr=sr_n, target_sr=SR)
    else:
        y = mono
    y = np.asarray(y, dtype=np.float32)
    y = y / (np.max(np.abs(y)) + 1e-9) * 0.95
    return Loaded(y=y, sr=SR, y_stereo=y_stereo, native_sr=sr_n,
                  duration=min(duration, max_seconds), truncated=truncated)


# ---------------------------------------------------------------- loudness


def loudness(y: np.ndarray, sr: int) -> dict:
    peak = float(np.max(np.abs(y)))
    clip_ratio = float(np.mean(np.abs(y) > 0.999))
    try:
        meter = pyln.Meter(sr)
        lufs = float(meter.integrated_loudness(y)) if len(y) > sr * 0.5 else None
    except Exception:
        lufs = None

    # دامنهٔ دینامیکی: تفاوت بلندی بین بخش‌های آرام و بلند
    frame = int(0.5 * sr)
    rms_frames = np.array([
        float(np.sqrt(np.mean(y[i:i + frame] ** 2)))
        for i in range(0, max(len(y) - frame, 1), frame)
    ])
    rms_db = 20 * np.log10(np.maximum(rms_frames, 1e-9))
    dr = float(np.percentile(rms_db, 95) - np.percentile(rms_db, 10))

    return {
        "lufs": _f(lufs, 2),
        "peak_dbfs": _f(_db(peak), 2),
        "rms_dbfs": _f(_db(float(np.sqrt(np.mean(y ** 2)))), 2),
        "clipping_percent": _f(clip_ratio * 100, 3),
        "dynamic_range_db": _f(dr, 2),
        "crest_db": _f(_db(peak) - _db(float(np.sqrt(np.mean(y ** 2)))), 2),
    }


# ---------------------------------------------------------------- rhythm


def rhythm(y: np.ndarray, sr: int) -> dict:
    onset_env = librosa.onset.onset_strength(y=y, sr=sr, hop_length=HOP)
    tempo, beats = librosa.beat.beat_track(onset_envelope=onset_env, sr=sr,
                                           hop_length=HOP, trim=False)
    tempo = float(np.atleast_1d(tempo)[0])

    # اطمینان ریتم: قدرت قله در تمپوگرام نسبت به میانه
    tg = librosa.feature.tempogram(onset_envelope=onset_env, sr=sr, hop_length=HOP)
    tg_mean = tg.mean(axis=1)
    bpms = librosa.tempo_frequencies(tg.shape[0], hop_length=HOP, sr=sr)
    bpms = np.where(np.isfinite(bpms), bpms, 0.0)
    valid = (bpms >= 40) & (bpms <= 220)
    if valid.any():
        prof = tg_mean[valid]
        bp = bpms[valid]
        conf = float((prof.max() - np.median(prof)) / (prof.max() + 1e-9))
        # رتبهٔ دوم تمپو (برای وضوح ضربان)
        order = np.argsort(prof)[::-1]
        second = float(bp[order[1]]) if len(order) > 1 else None
    else:
        conf, second = 0.0, None

    beat_times = librosa.frames_to_time(beats, sr=sr, hop_length=HOP)
    ibi = np.diff(beat_times)
    cv = float(np.std(ibi) / np.mean(ibi)) if len(ibi) > 2 else None

    # حس ضرب: تقسیم سرعت (نیم/دوبرابر)
    feel = "متوسط"
    if tempo < 70:
        feel = "کند و کشیده"
    elif tempo < 95:
        feel = "آرام/میانه"
    elif tempo < 120:
        feel = "متوسط و راه‌رونده"
    elif tempo < 145:
        feel = "پرانرژی"
    else:
        feel = "تند و ضربانی"

    return {
        "bpm": _f(tempo, 1),
        "bpm_alt": _f(tempo * 2 if tempo < 70 else tempo / 2, 1),
        "feel": feel,
        "tempo_confidence": _f(conf, 3),
        "second_tempo_peak": _f(second, 1),
        "beat_count": int(len(beats)),
        "beat_regularity": _f(1 - cv, 3) if cv is not None else None,
        "first_beats_sec": _arr(beat_times[:24], 2),
    }


def meter_guess(y: np.ndarray, sr: int, beat_times: np.ndarray) -> dict:
    """حدس 3/4 یا 4/4 از الگوی تکرار تأکیدها روی ضرب‌ها."""
    if len(beat_times) < 12:
        return {"beats_per_bar": None, "confidence": 0.0}
    sos = butter(4, 150 / (sr / 2), btype="low", output="sos")
    low = sosfiltfilt(sos, y)
    hop_times = librosa.time_to_frames(beat_times, sr=sr, hop_length=HOP)
    acc = []
    for i, t in enumerate(hop_times):
        a = int(t)
        b = int(hop_times[i + 1]) if i + 1 < len(hop_times) else a + int(0.2 * sr / HOP)
        seg = low[a * HOP:max(b * HOP, a * HOP + 64)]
        acc.append(float(np.sqrt(np.mean(seg ** 2))) if seg.size else 0.0)
    acc = np.array(acc) - np.mean(acc)
    if np.allclose(acc, 0):
        return {"beats_per_bar": None, "confidence": 0.0}
    ac = np.correlate(acc, acc, mode="full")[len(acc) - 1:]
    ac = ac / (ac[0] + 1e-12)
    r3 = float(ac[3]) if len(ac) > 3 else 0.0
    r4 = float(ac[4]) if len(ac) > 4 else 0.0
    best = 4 if r4 >= r3 else 3
    conf = abs(r4 - r3) / (abs(r4) + abs(r3) + 1e-9)
    return {"beats_per_bar": int(best), "confidence": _f(conf, 3),
            "r3": _f(r3, 3), "r4": _f(r4, 3)}


# ---------------------------------------------------------------- harmony

KS_MAJOR = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
KS_MINOR = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
NOTE_FA = ["دو", "دو دیز", "ر", "ر دیز", "می", "فا", "فا دیز", "سل", "سل دیز", "لا", "لا دیز", "سی"]
NOTE_EN = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

CHORD_TEMPLATES = {
    "maj":  [1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0],
    "min":  [1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0],
    "dom7": [1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
    "min7": [1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0],
    "maj7": [1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1],
    "dim":  [1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0],
    "sus4": [1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0],
}
CHORD_FA = {"maj": "", "min": "m", "dom7": "7", "min7": "m7", "maj7": "maj7",
            "dim": "dim", "sus4": "sus4"}


def key_estimate(chroma_mean: np.ndarray, tuning: float | None) -> dict:
    cm = chroma_mean / (np.linalg.norm(chroma_mean) + 1e-9)
    scores = []
    for tonic in range(12):
        for mode, prof in (("major", KS_MAJOR), ("minor", KS_MINOR)):
            p = np.roll(prof, tonic)
            p = p / np.linalg.norm(p)
            scores.append((float(np.dot(cm, p)), tonic, mode))
    scores.sort(reverse=True)
    vals = np.array([s[0] for s in scores])
    best, second = scores[0], scores[1]
    z = (best[0] - vals.mean()) / (vals.std() + 1e-9)
    conf = float(1.0 / (1.0 + math.exp(-1.6 * (z - 1.0))))
    return {
        "tonic_pc": best[1],
        "mode": best[2],
        "name_fa": f"{NOTE_FA[best[1]]} {'ماژور' if best[2] == 'major' else 'مینور'}",
        "name_en": f"{NOTE_EN[best[1]]}{'' if best[2] == 'major' else 'm'}",
        "confidence": _f(conf, 3),
        "runner_up": f"{NOTE_EN[second[1]]}{'' if second[2] == 'major' else 'm'}",
        "tuning_cents": _f((tuning or 0.0) * 100, 1),
        "scores": {f"{t}:{m}": _f(v, 4) for v, t, m in scores},
    }


def refine_key(key_info: dict, chords: dict) -> dict:
    """رفع ابهام «ماژور نسبی / مینور نسبی» با کمک آکوردهایی که واقعاً شنیده شد.

    آهنگ مینور معمولاً روی آکورد مینورِ تنیک می‌نشیند و آهنگ ماژور روی ماژورِ تنیک.
    """
    prog = chords.get("progression") or []
    if not prog:
        return key_info
    dur: dict[tuple[int, str], float] = {}
    total = 0.0
    for c in prog:
        root, qual = c.get("root_pc"), c.get("quality")
        if root is None:
            continue
        w = max(c["end"] - c["start"], 0.0)
        dur[(root, qual)] = dur.get((root, qual), 0.0) + w
        total += w
    if total <= 0:
        return key_info

    best, best_score = None, -9.9
    scored = []
    for k, v in (key_info.get("scores") or {}).items():
        tonic_s, mode = k.split(":")
        tonic = int(tonic_s)
        base = float(v)
        bonus = dur.get((tonic, "min" if mode == "minor" else "maj"), 0.0) / total
        # سوم و پنجمِ تنیک هم وزن کمی دارند
        third = (tonic + (3 if mode == "minor" else 4)) % 12
        bonus += 0.4 * dur.get((third, "min" if mode == "minor" else "maj"), 0.0) / total
        sc = base + 0.9 * bonus
        scored.append((sc, tonic, mode))
        if sc > best_score:
            best, best_score = (tonic, mode), sc
    if best is None:
        return key_info

    scored.sort(reverse=True)
    margin = scored[0][0] - scored[1][0]
    conf = float(1.0 / (1.0 + math.exp(-6.0 * margin)))
    tonic, mode = best
    key_info = dict(key_info)
    key_info.update({
        "tonic_pc": tonic,
        "mode": mode,
        "name_fa": f"{NOTE_FA[tonic]} {'ماژور' if mode == 'major' else 'مینور'}",
        "name_en": f"{NOTE_EN[tonic]}{'' if mode == 'major' else 'm'}",
        "confidence": _f(conf, 3),
        "runner_up": f"{NOTE_EN[scored[1][1]]}{'' if scored[1][2] == 'major' else 'm'}",
        "refined_by_chords": True,
    })
    return key_info


def _templates():
    names, mats = [], []
    for r in range(12):
        for q, tm in CHORD_TEMPLATES.items():
            v = np.zeros(12)
            for pc, on in enumerate(tm):
                if on:
                    v[(r + pc) % 12] = 1.0
            v = v / np.linalg.norm(v)
            names.append(f"{NOTE_EN[r]}{CHORD_FA[q]}")
            mats.append(v)
    return names, np.array(mats)


def _triads():
    """۲۴ آکورد سه‌صدایی + وزن هماهنگ‌ها."""
    names, mats = [], []
    for q, ivs in (("", (0, 4, 7)), ("m", (0, 3, 7))):
        for r in range(12):
            v = np.zeros(12)
            for o in (0, 12, -12, 19):
                pc = (r + ivs[0] + o) % 12
                v[pc] = max(v[pc], 1.0)
            for pc_off in ivs[1:]:
                v[(r + pc_off) % 12] = 0.85
            mats.append(v / np.linalg.norm(v))
            names.append(f"{NOTE_EN[r]}{q}")
    return names, np.array(mats)


def chord_estimate(chroma: np.ndarray, beats: np.ndarray, sr: int,
                   bass_chroma: np.ndarray | None = None) -> dict:
    """آکوردها با NNLS روی ۲۴ سه‌صدایی + ترجیح ریشهٔ بیس + Viterbi."""
    from scipy.ndimage import median_filter
    from scipy.optimize import nnls

    c = median_filter(chroma, size=(1, 9), mode="nearest")
    c = librosa.util.normalize(np.maximum(c, 1e-6) ** 0.75, norm=2, axis=0)
    n_ch = c.shape[1]
    if n_ch < 4:
        return {"progression": [], "unique": [], "changes_per_min": None}

    idx = librosa.util.fix_frames(beats, x_min=0, x_max=n_ch)
    if len(idx) < 2:
        idx = np.array([0, n_ch])
    cs = librosa.util.sync(c, idx, aggregate=np.mean)

    bc = None
    if bass_chroma is not None:
        b = median_filter(bass_chroma, size=(1, 9), mode="nearest")
        b = librosa.util.normalize(np.maximum(b, 1e-6), norm=2, axis=0)
        bc = librosa.util.sync(b, idx, aggregate=np.mean)

    names, triads = _triads()
    roots = np.array([i % 12 for i in range(24)])
    n_seg = cs.shape[1]
    scores = np.zeros((n_seg, 24))
    for i in range(n_seg):
        v = cs[:, i]
        if np.max(v) < 1e-6:
            continue
        coef, _ = nnls(triads.T, v)
        s_ = coef / (coef.max() + 1e-9)
        if bc is not None:
            bv = bc[:, i].astype(float)
            b_root = int(np.argmax(bv))
            same_root = (roots == b_root).astype(float)
            s_ = 0.75 * s_ + 0.40 * bc[roots, i].astype(float) + 0.18 * same_root
        scores[i] = s_

    # Viterbi: امتیازها به شکل «لگ‌احتمال منفی» درمی‌آیند تا ماندن روی یک آکورد
    # بی‌نهایت پاداش نگیرد؛ تغییر آکورد یک جریمهٔ ثابت دارد.
    emission = scores - 1.0           # در بازهٔ [-1, 0]
    switch_penalty = 0.28
    dp = np.zeros((n_seg, 24))
    back = np.zeros((n_seg, 24), dtype=np.int16)
    dp[0] = emission[0]
    for t in range(1, n_seg):
        prev = dp[t - 1]
        order = np.argsort(prev)[::-1]
        best, second = int(order[0]), int(order[1])
        for s in range(24):
            if s == best:
                dp[t, s] = prev[s]
                back[t, s] = s
            else:
                a = prev[s]
                b = prev[best] - switch_penalty
                if b > a:
                    dp[t, s] = b
                    back[t, s] = best
                else:
                    dp[t, s] = a
                    back[t, s] = s
        dp[t] += emission[t]
    path = np.zeros(n_seg, dtype=int)
    path[-1] = int(np.argmax(dp[-1]))
    for t in range(n_seg - 1, 0, -1):
        path[t - 1] = back[t, path[t]]

    # ارتقا به هفت: اگر نت هفتم واضح باشد
    seg_times = librosa.frames_to_time(idx, sr=sr, hop_length=HOP)
    prog, unique = [], []
    for i, st in enumerate(path):
        root = roots[st]
        quality = "min" if st >= 12 else "maj"
        nm = names[st]
        seventh = (root + (10 if quality == "maj" else 10)) % 12
        rel = float(cs[seventh, i] / (cs[root, i] + 1e-9))
        if rel > 0.55 and float(cs[seventh, i]) > 0.25:
            nm = f"{NOTE_EN[root]}{'7' if quality == 'maj' else 'm7'}"
        start = float(seg_times[min(i, len(seg_times) - 1)])
        end = float(seg_times[min(i + 1, len(seg_times) - 1)])
        if prog and prog[-1]["chord"] == nm:
            prog[-1]["end"] = _f(end, 2)
        else:
            prog.append({"chord": nm, "start": _f(start, 2), "end": _f(end, 2),
                         "root_pc": int(root), "quality": quality})
        if nm not in unique:
            unique.append(nm)
    # حذف آکوردهای خیلی کوتاه (فلیکر) با ادغام در همسایه
    def _smooth(seq, min_len=1.2):
        out = []
        for c in seq:
            if out and (c["end"] - c["start"]) < min_len:
                out[-1]["end"] = c["end"]
                continue
            if out and c["chord"] == out[-1]["chord"]:
                out[-1]["end"] = c["end"]
                continue
            out.append(dict(c))
        return out

    prog = _smooth(prog)
    unique = list(dict.fromkeys(c["chord"] for c in prog))
    dur_min = max(float(seg_times[-1]), 1e-6) / 60.0
    return {
        "progression": prog,
        "unique": unique,
        "changes_per_min": _f(max(len(prog) - 1, 0) / dur_min, 2),
    }


# ---------------------------------------------------------------- timbre


def _band(y: np.ndarray, sr: int, lo: float, hi: float) -> np.ndarray:
    nyq = sr / 2
    lo = max(lo, 20.0)
    hi = min(hi, nyq * 0.98)
    if lo >= hi:
        return np.zeros_like(y)
    sos = butter(4, [lo / nyq, hi / nyq], btype="band", output="sos")
    return sosfiltfilt(sos, y)


def timbre(y: np.ndarray, sr: int, y_harm: np.ndarray) -> dict:
    S = np.abs(librosa.stft(y, hop_length=HOP, n_fft=2048))
    cent = librosa.feature.spectral_centroid(S=S, sr=sr)[0]
    roll = librosa.feature.spectral_rolloff(S=S, sr=sr, roll_percent=0.85)[0]
    flat = librosa.feature.spectral_flatness(S=S)[0]
    contrast = librosa.feature.spectral_contrast(S=S, sr=sr)

    bands = {
        "sub_20_60": (20, 60),
        "bass_60_250": (60, 250),
        "low_mid_250_500": (250, 500),
        "mid_500_2k": (500, 2000),
        "high_mid_2k_6k": (2000, 6000),
        "air_6k_12k": (6000, 12000),
    }
    energy = {}
    total = float(np.sum(y ** 2)) + 1e-12
    for k, (lo, hi) in bands.items():
        b = _band(y_harm, sr, lo, hi)
        energy[k] = _f(float(np.sum(b ** 2)) / total * 100, 2)

    return {
        "brightness_hz": _f(np.median(cent), 1),
        "rolloff_hz": _f(np.median(roll), 1),
        "spectral_flatness": _f(float(np.mean(flat)), 4),
        "contrast_mean": _arr(np.mean(contrast, axis=1), 2),
        "band_energy_pct": energy,
        "is_electronic_guess": bool(np.mean(flat) > 0.09 and float(np.median(cent)) > 2200),
        "timbre_note": ("شفاف و نویزی‌تر (احتمالاً صدای الکترونیک/سینت)"
                        if np.mean(flat) > 0.09 else
                        "دارای هارمونی گرم و پیوسته (سازهای آکوستیک/صدای نرم)"),
    }


def instrument_flags(y_perc: np.ndarray, y_harm: np.ndarray, y: np.ndarray,
                     sr: int, timbre_info: dict) -> dict:
    p_rms = float(np.sqrt(np.mean(y_perc ** 2)))
    h_rms = float(np.sqrt(np.mean(y_harm ** 2)))
    perc_ratio = p_rms / (p_rms + h_rms + 1e-9)

    bass = _band(y_harm, sr, 40, 180)
    bass_ratio = float(np.sqrt(np.mean(bass ** 2))) / (h_rms + 1e-9)

    sub = _band(y, sr, 25, 60)
    sub_ratio = float(np.sqrt(np.mean(sub ** 2))) / (float(np.sqrt(np.mean(y ** 2))) + 1e-9)

    hat = _band(y, sr, 6500, 11000)
    hat_ratio = float(np.sqrt(np.mean(hat ** 2))) / (float(np.sqrt(np.mean(y ** 2))) + 1e-9)

    flags = {
        "drums": bool(perc_ratio > 0.30),
        "percussion_strength": _f(perc_ratio, 3),
        "bass": bool(bass_ratio > 0.28),
        "bass_strength": _f(bass_ratio, 3),
        "sub_bass": bool(sub_ratio > 0.12),
        "cymbals_or_hats": bool(hat_ratio > 0.035),
        "electronic_texture": bool(timbre_info.get("is_electronic_guess")),
    }
    return flags


# ---------------------------------------------------------------- vocals


def _modulation_peak(env: np.ndarray, sr: int, hop: int,
                     lo: float = 2.0, hi: float = 8.0) -> tuple[float, float]:
    """قدرت مدولاسیون هجا-مانند (۲–۸ هرتز) در پوش انرژی."""
    if env.size < 16:
        return 0.0, 0.0
    e = env - env.mean()
    spec = np.abs(np.fft.rfft(e * np.hanning(len(e))))
    freqs = np.fft.rfftfreq(len(e), d=hop / sr)
    m = (freqs >= lo) & (freqs <= hi)
    if not m.any():
        return 0.0, 0.0
    idx = np.argmax(spec[m])
    peak_f = float(freqs[m][idx])
    ref = spec[(freqs > 0.2) & (freqs < 20)]
    ratio = float(spec[m][idx] / (np.mean(ref) + 1e-12))
    return ratio, peak_f


def vocal_activity(y: np.ndarray, y_harm: np.ndarray, sr: int) -> dict:
    """حضور «صدا/آواز» (نه متن، نه شعر): انرژی باند گفتاری + مدولاسیون هجایی."""
    band = _band(y_harm, sr, 300, 3400)
    hop = 512
    env = librosa.feature.rms(y=band, hop_length=hop)[0]
    env = env / (np.max(env) + 1e-12)

    win = max(int(2.0 * sr / hop), 16)  # پنجرهٔ ۲ ثانیه‌ای
    hop_w = max(int(0.5 * sr / hop), 1)
    times, lik = [], []
    for start in range(0, max(len(env) - win, 1), hop_w):
        chunk = env[start:start + win]
        ratio, peak_f = _modulation_peak(chunk, sr, hop, 2.0, 8.0)
        energy = float(np.sqrt(np.mean(chunk ** 2)))
        # نگاشت به احتمال ۰..۱ (تخمینی)
        p = min(1.0, (0.55 * min(ratio / 6.0, 1.0) + 0.65 * min(energy / 0.35, 1.0)))
        times.append((start * hop) / sr)
        lik.append(p)

    lik = np.array(lik) if lik else np.zeros(1)
    times = np.array(times) if times else np.zeros(1)
    return {
        "timeline": [{"t": _f(t, 1), "p": _f(p, 2)} for t, p in zip(times, lik)],
        "mean": _f(float(np.mean(lik)), 3),
        "peak": _f(float(np.max(lik)), 3),
        "vocal_share_percent": _f(float(np.mean(lik > 0.55) * 100), 1),
        "has_vocals_guess": bool(np.mean(lik) > 0.45 and np.mean(lik > 0.55) > 0.25),
        "syllable_rate_hz": _f(_modulation_peak(
            librosa.feature.rms(y=_band(y_harm, sr, 300, 3400), hop_length=512)[0],
            sr, 512, 2.0, 8.0)[1], 2),
    }


# ---------------------------------------------------------------- structure


def _checkerboard(L: int = 40, sigma: float | None = None) -> np.ndarray:
    sigma = sigma or L / 4.0
    x = np.arange(L) - (L - 1) / 2.0
    g = np.exp(-0.5 * (x / sigma) ** 2)
    return np.outer(g, g) * np.sign(np.outer(x, x))


def _kmeans(X: np.ndarray, k: int, iters: int = 60, seed: int = 0) -> tuple[np.ndarray, float]:
    rng = np.random.default_rng(seed)
    n = len(X)
    centers = [X[rng.integers(n)]]
    for _ in range(k - 1):
        d = np.min([np.linalg.norm(X - c, axis=1) ** 2 for c in centers], axis=0)
        probs = d / (d.sum() + 1e-12)
        centers.append(X[rng.choice(n, p=probs)])
    C = np.array(centers)
    labels = np.zeros(n, dtype=int)
    for _ in range(iters):
        D = np.linalg.norm(X[:, None, :] - C[None, :, :], axis=2)
        new = np.argmin(D, axis=1)
        if np.array_equal(new, labels):
            break
        labels = new
        for j in range(k):
            if np.any(labels == j):
                C[j] = X[labels == j].mean(axis=0)
    # silhouette ساده
    D = np.linalg.norm(X[:, None, :] - C[None, :, :], axis=2)
    s = []
    for i in range(n):
        own = labels[i]
        a = D[i, own]
        other = np.min([D[i, j] for j in range(k) if j != own]) if k > 1 else 0.0
        s.append((other - a) / (max(a, other) + 1e-12))
    return labels, float(np.mean(s))


def structure(chroma: np.ndarray, mfcc: np.ndarray, beats: np.ndarray,
              sr: int, rms: np.ndarray | None = None,
              beats_per_bar: int = 4) -> dict:
    """بخش‌بندی در سطح «میزان» (bar): نوآوری هارمونیک + پرش انرژی."""
    n = chroma.shape[1]
    idx = librosa.util.fix_frames(beats, x_min=0, x_max=n)
    if len(idx) < 8:
        return {"sections": [], "boundaries_sec": [], "note": "قطعهٔ خیلی کوتاه"}

    per = int(beats_per_bar or 4)
    per = max(2, min(per, 8))
    starts = list(idx[::per])
    if starts[-1] != idx[-1]:
        starts.append(idx[-1])
    if len(starts) < 4:
        starts = list(np.linspace(0, idx[-1], 5).astype(int))
    nb = len(starts) - 1

    def barmean(mat):
        out = []
        for i in range(nb):
            a, b = starts[i], max(starts[i + 1], starts[i] + 1)
            out.append(np.mean(mat[..., a:b], axis=-1))
        return np.array(out)

    C = _norm(barmean(chroma).T).T
    M = _norm(barmean(mfcc)[:, 1:13].T).T
    feat = np.hstack([C, 0.7 * M])

    if rms is not None:
        rbar = np.array([np.mean(rms[starts[i]:max(starts[i + 1], starts[i] + 1)])
                         for i in range(nb)])
        rdb = 20 * np.log10(np.maximum(rbar, 1e-9))
        rnorm = (rdb - rdb.mean()) / (rdb.std() + 1e-9)
        jump = np.zeros(nb)
        jump[1:] = np.abs(np.diff(rnorm))
        jump = np.convolve(jump, np.ones(2) / 2, mode="same")
        jump = jump / (jump.max() + 1e-9)
    else:
        jump = np.zeros(nb)

    L = int(np.clip(nb // 3, 4, 8))
    K = _checkerboard(L)
    from scipy.signal import convolve2d
    sim = np.clip(_norm(feat.T).T @ _norm(feat.T), -1, 1)
    nov = np.diag(convolve2d(sim, K[::-1, ::-1], mode="same", boundary="fill"))
    nov = (nov - nov.min()) / (np.ptp(nov) + 1e-12) if np.ptp(nov) > 0 else nov
    nov_s = np.convolve(nov, np.ones(2) / 2, mode="same")

    score = 0.65 * nov_s + 0.75 * jump
    thr = float(np.mean(score) + 0.55 * np.std(score))

    cands = [i for i in range(1, nb)
             if score[i] >= thr and score[i] >= score[i - 1]
             and (i + 1 >= nb or score[i] >= score[i + 1])]
    bounds = [0]
    for b in cands:
        if b - bounds[-1] >= 3:
            bounds.append(b)
    if nb - bounds[-1] >= 2:
        bounds.append(nb)
    else:
        bounds[-1] = nb
    if len(bounds) < 3 and nb >= 8:
        bounds = sorted(set([0, nb // 2, nb]))

    feats, bsec = [], []
    for i in range(len(bounds) - 1):
        a, b = bounds[i], bounds[i + 1]
        feats.append(feat[a:b].mean(axis=0))
        f0 = starts[min(a, len(starts) - 1)]
        f1 = starts[min(b, len(starts) - 1)]
        t0 = float(librosa.frames_to_time(f0, sr=sr, hop_length=HOP))
        t1 = float(librosa.frames_to_time(f1, sr=sr, hop_length=HOP))
        bsec.append({"start": _f(t0, 2), "end": _f(t1, 2)})

    X = _norm(np.array(feats).T).T
    best = (2, -1.0)
    for k in range(2, min(6, len(X)) + 1):
        _, sil = _kmeans(X, k, seed=7)
        if sil > best[1]:
            best = (k, sil)
    k, _ = best
    labels, sil = _kmeans(X, k, seed=7) if len(X) >= k else (np.zeros(len(X), int), 0.0)

    order, sections = {}, []
    for i, (bnd, lab) in enumerate(zip(bsec, labels)):
        if int(lab) not in order:
            order[int(lab)] = "ABCDEFGH"[len(order) % 8]
        sections.append({
            "index": i,
            "label": order[int(lab)],
            "start": bnd["start"],
            "end": bnd["end"],
            "length_sec": _f(bnd["end"] - bnd["start"], 1),
        })

    chorus_label = None
    if sections:
        counts = {}
        for s in sections:
            counts[s["label"]] = counts.get(s["label"], 0) + 1
        repeated = [l for l, c in counts.items() if c >= 2]
        chorus_label = repeated[-1] if repeated else sections[-1]["label"]

    return {
        "sections": sections,
        "n_sections": len(sections),
        "bars": int(nb),
        "beats_per_bar": per,
        "clusters": int(k),
        "cluster_quality": _f(sil, 3),
        "chorus_label_guess": chorus_label,
        "novelty_curve": _arr(nov_s[::max(len(nov_s) // 120, 1)], 3),
    }


# ---------------------------------------------------------------- mood


def mood(rhythm_info: dict, key_info: dict, timbre_info: dict,
         vocal_info: dict, loud: dict) -> dict:
    bpm = rhythm_info.get("bpm") or 100
    major = key_info.get("mode") == "major"
    bright = timbre_info.get("brightness_hz") or 2000
    dr = loud.get("dynamic_range_db") or 8

    arousal = (min(bpm, 170) / 170) * 55
    arousal += min(bright / 5000, 1) * 20
    arousal += min(dr / 20, 1) * 15
    arousal += 10 if timbre_info.get("spectral_flatness", 0) > 0.07 else 0
    arousal = float(np.clip(arousal, 0, 100))

    valence = 58 if major else 40
    valence += 10 if 90 <= bpm <= 130 else -4
    valence += min(bright / 6000, 1) * 18 - 8
    valence += 6 if timbre_info.get("spectral_flatness", 0) < 0.06 else 0
    valence = float(np.clip(valence, 0, 100))

    def label_arousal(v):
        return "پرانرژی و تند" if v > 70 else "متوسط" if v > 45 else "آرام و کم‌تحرک"

    def label_valence(v):
        return "روشن و شاد" if v > 62 else "خنثی" if v > 45 else "تیره و ملانکولیک"

    return {
        "arousal": _f(arousal, 1),
        "valence": _f(valence, 1),
        "arousal_fa": label_arousal(arousal),
        "valence_fa": label_valence(valence),
        "summary_fa": f"{label_valence(valence)}، {label_arousal(arousal)}",
        "vocal_share_percent": vocal_info.get("vocal_share_percent"),
    }


# ---------------------------------------------------------------- main entry


def analyze(path: str, max_seconds: float = MAX_SECONDS_DEFAULT,
            with_stems: bool = False, out_dir: str | None = None) -> dict:
    L = load_audio(path, max_seconds=max_seconds)
    y, sr = L.y, L.sr

    y_harm, y_perc = librosa.effects.hpss(y)
    S_full = np.abs(librosa.stft(y, hop_length=HOP))

    tuning = float(librosa.estimate_tuning(y=y, sr=sr))
    chroma = librosa.feature.chroma_cqt(y=y_harm, sr=sr, hop_length=HOP,
                                        bins_per_octave=36, tuning=tuning)
    chroma_mean = chroma.mean(axis=1)
    mfcc = librosa.feature.mfcc(y=y, sr=sr, hop_length=HOP, n_mfcc=20)

    rh = rhythm(y, sr)
    beat_times = np.array(rh["first_beats_sec"], dtype=float)
    beats = librosa.time_to_frames(beat_times, sr=sr, hop_length=HOP)
    # برای آهنگ‌های بلند، همهٔ ضرب‌ها لازم است
    _, all_beats = librosa.beat.beat_track(y=y, sr=sr, hop_length=HOP, trim=False)
    key_info = key_estimate(chroma_mean, tuning)
    bass_chroma = librosa.feature.chroma_cqt(
        y=_band(y_harm, sr, 40, 260), sr=sr, hop_length=HOP, bins_per_octave=36,
        tuning=tuning)
    chords = chord_estimate(chroma, all_beats, sr, bass_chroma=bass_chroma)
    key_info = refine_key(key_info, chords)

    tm = timbre(y, sr, y_harm)
    flags = instrument_flags(y_perc, y_harm, y, sr, tm)
    voc = vocal_activity(y, y_harm, sr)
    rms_all = librosa.feature.rms(y=y, hop_length=HOP)[0]
    all_beat_times = librosa.frames_to_time(all_beats, sr=sr, hop_length=HOP)
    meter = meter_guess(y, sr, all_beat_times)
    st = structure(chroma, mfcc, all_beats, sr, rms=rms_all,
                   beats_per_bar=meter.get("beats_per_bar") or 4)
    loud = loudness(y, sr)
    mo = mood(rh, key_info, tm, voc, loud)

    # انرژی در طول زمان (برای نمودار و توصیف بخش‌ها)
    rms = librosa.feature.rms(y=y, hop_length=HOP)[0]
    en_times = librosa.frames_to_time(np.arange(len(rms)), sr=sr, hop_length=HOP)
    step = max(len(rms) // 400, 1)
    energy_timeline = [{"t": _f(en_times[i], 1), "e": _f(rms[i], 4)}
                       for i in range(0, len(rms), step)]

    perc_env = librosa.feature.rms(y=y_perc, hop_length=HOP)[0]
    harm_env = librosa.feature.rms(y=y_harm, hop_length=HOP)[0]

    for s in st.get("sections", []):
        a, b = s["start"], s["end"]
        ia = int(a * sr / HOP)
        ib = max(int(b * sr / HOP), ia + 1)
        seg_e = float(np.mean(rms[ia:ib])) if ib <= len(rms) else float(np.mean(rms[ia:]))
        seg_p = float(np.mean(perc_env[ia:ib])) if ib <= len(perc_env) else 0.0
        seg_h = float(np.mean(harm_env[ia:ib])) if ib <= len(harm_env) else 0.0
        s["energy"] = _f(seg_e, 4)
        s["percussive_ratio"] = _f(seg_p / (seg_p + seg_h + 1e-9), 3)
        seg_v = [p["p"] for p in voc["timeline"] if a <= p["t"] < b]
        s["vocal_likelihood"] = _f(float(np.mean(seg_v)) if seg_v else 0.0, 3)
        chords_in = [c["chord"] for c in chords["progression"]
                     if c["start"] < b and c["end"] > a]
        s["chords"] = list(dict.fromkeys(chords_in))[:6]

    secs = st.get("sections", [])
    if len(secs) >= 3:
        loudest = max(secs, key=lambda s: (s.get("energy") or 0) * min(s.get("length_sec") or 1, 30))
        st["chorus_label_guess"] = loudest["label"]
        st["chorus_start"] = loudest["start"]

    result = {
        "file": os.path.basename(path),
        "analysis": {
            "sample_rate_native": L.native_sr,
            "duration_sec": _f(L.duration, 1),
            "truncated": L.truncated,
            "engine": "arena_ear (librosa features, no speech-to-text)",
        },
        "loudness": loud,
        "rhythm": rh,
        "meter": meter,
        "key": key_info,
        "chords": chords,
        "timbre": tm,
        "instruments": flags,
        "vocals": {k: v for k, v in voc.items() if k != "timeline"},
        "vocal_timeline": voc["timeline"],
        "structure": st,
        "mood": mo,
        "energy_timeline": energy_timeline,
        "chroma_mean": _arr(chroma_mean, 4),
        "beat_frames": _arr(np.asarray(all_beats), 0),
    }

    if with_stems:
        from .stems import separate_stems
        stem_dir = os.path.join(out_dir or ".", "stems")
        result["stems"] = separate_stems(L, stem_dir)

    return result
