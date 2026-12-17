"""
arena_ear.narrate
=================
تبدیل اندازه‌گیری‌ها به توصیف فارسیِ «چیزی که شنیده شد».
هیچ متنی از خود آهنگ ساخته نمی‌شود؛ فقط توصیف رفتار صدا.
"""
from __future__ import annotations

FA_DIGITS = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")


def fa(s) -> str:
    return str(s).translate(FA_DIGITS)


def mmss(sec: float) -> str:
    sec = max(float(sec), 0.0)
    m, s = divmod(int(round(sec)), 60)
    return f"{fa(m)}:{fa(f'{s:02d}')}"


def _pct(x, nd=0):
    if x is None:
        return "—"
    return fa(f"{round(float(x), nd)}") + "٪"


def headline(a: dict) -> str:
    k = a["key"]
    r = a["rhythm"]
    m = a["mood"]
    parts = [
        f"گام {k['name_fa']} ({k['name_en']})",
        f"تمپوی {fa(round(r['bpm']))} ضربه در دقیقه",
        f"{m['summary_fa']}",
    ]
    return "، ".join(parts)


def section_text(s: dict, chorus_label: str | None) -> str:
    """یک جمله برای هر بخش از آهنگ."""
    bits = []
    e = s.get("energy") or 0
    p = s.get("percussive_ratio") or 0
    v = s.get("vocal_likelihood") or 0
    dur = s.get("length_sec") or 0

    if e < 0.03:
        bits.append("بسیار آرام و کم‌لایه")
    elif e < 0.08:
        bits.append("آرام")
    elif e < 0.16:
        bits.append("با انرژی متوسط")
    else:
        bits.append("پرانرژی و پرفشار")

    if p > 0.42:
        bits.append("ریتم و درام پررنگ")
    elif p > 0.25:
        bits.append("درام در پس‌زمینه")
    else:
        bits.append("بدون درام غالب، بیشتر هارمونیک")

    if v > 0.6:
        bits.append("صدای آواز/خواننده کاملاً شنیده می‌شود")
    elif v > 0.42:
        bits.append("آواز در بخش‌هایی حاضر است")
    else:
        bits.append("احتمالاً بی‌کلام (سازی)")

    if chorus_label and s.get("label") == chorus_label and dur > 6:
        bits.append("تکرارشونده‌ترین و بلندترین بخش — به‌احتمال زیاد کورس/همخوان")

    ch = s.get("chords") or []
    if ch:
        bits.append("آکوردها: " + " ← ".join(ch[:4]))

    return "؛ ".join(bits) + "."


def observation_list(a: dict) -> list[str]:
    """مشاهدات کوتاه و قابل‌اتکا (README-style)."""
    out = []
    r, k, t, i, v = a["rhythm"], a["key"], a["timbre"], a["instruments"], a["vocals"]
    ld = a["loudness"]
    m = a["meter"]

    out.append(f"طول قطعه {mmss(a['analysis']['duration_sec'])} است "
               f"و با نرخ نمونه‌برداری اصلی {fa(a['analysis']['sample_rate_native'])} هرتز رسیده.")
    out.append(f"ضربان حدود {fa(round(r['bpm']))} BPM با حس «{r['feel']}»؛ "
               f"انتظام ضرب {_pct((r['beat_regularity'] or 0) * 100)} "
               f"و اطمینان تمپو {_pct((r['tempo_confidence'] or 0) * 100)}.")
    if m.get("beats_per_bar"):
        out.append(f"الگوی تأکیدها بیشتر شبیه {fa(m['beats_per_bar'])}/۴ است "
                   f"(اطمینان {_pct((m.get('confidence') or 0) * 100)}).")
    out.append(f"مرکز تنال روی {k['name_fa']} است؛ گام دومِ نزدیک: {k['runner_up']}، "
               f"اطمینان {_pct((k['confidence'] or 0) * 100)}"
               + (f"؛ کوک حدود {fa(k['tuning_cents'])} سنت اختلاف با لا=۴۴۰."
                  if abs(k.get("tuning_cents") or 0) > 5 else "."))
    uniq = a["chords"].get("unique") or []
    if uniq:
        out.append("آکوردهایی که در طول قطعه تشخیص داده شد: "
                   + "، ".join(uniq[:10])
                   + f" (حدود {fa(a['chords'].get('changes_per_min') or 0)} تغییر در دقیقه).")
    out.append(f"رنگ صدا: {t['timbre_note']}؛ روشنایی میانه {fa(round(t['brightness_hz']))} هرتز.")
    inst = []
    if i["drums"]:
        inst.append("درام/پرکاشن")
    if i["bass"]:
        inst.append("بیس")
    if i["sub_bass"]:
        inst.append("ساب‌بیس")
    if i["cymbals_or_hats"]:
        inst.append("های‌هت/سنج")
    if i["electronic_texture"]:
        inst.append("بافت الکترونیک")
    out.append("لایه‌های شنیده‌شده: " + ("، ".join(inst) if inst else "فقط لایهٔ هارمونیک/ملودیک") + ".")
    out.append(f"حضور آواز: {'دارد' if v['has_vocals_guess'] else 'کم یا بدون آواز'}"
               f" — حدود {_pct(v.get('vocal_share_percent') or 0)} از زمان قطعه "
               f"با احتمال بالای صدا (نرخ هجا حدود {fa(v.get('syllable_rate_hz') or 0)} در ثانیه).")
    out.append(f"بلندی: {fa(ld.get('lufs') or '—')} LUFS، دامنهٔ دینامیکی "
               f"{fa(ld.get('dynamic_range_db') or '—')} دسی‌بل، کلیپینگ {_pct(ld.get('clipping_percent') or 0, 2)}.")
    out.append(f"ساختار: {fa(a['structure'].get('n_sections') or 0)} بخش با "
               f"{fa(a['structure'].get('clusters') or 0)} الگوی متفاوت؛ "
               f"بخش تکراری/کورس: {a['structure'].get('chorus_label_guess') or '—'}.")
    return out


def caveats() -> list[str]:
    return [
        "این گزارش از تحلیل سیگنال صوتی به دست آمده، نه از شنیدن انسانی: "
        "تمپو، تنالیته، آکورد، رنگ صدا، ساختار و حضور آواز اندازه‌گیری می‌شوند.",
        "هیچ گفتار-به-متنی انجام نمی‌شود و شعر آهنگ استخراج نمی‌شود؛ "
        "«آواز» فقط یعنی حضور صدای انسان، نه محتوای کلام.",
        "تشخیص ساز و آواز تخمینی است (ویژگی‌های طیفی)، نه تشخیص قطعی با مدل آموزش‌دیده.",
        "اگر آهنگ بیش از حد مجاز بلند باشد، فقط بخش ابتدایی تحلیل می‌شود (در گزارش مشخص است).",
    ]
