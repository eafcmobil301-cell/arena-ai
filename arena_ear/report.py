"""
arena_ear.report
================
ساخت نمودارها و گزارش HTML/Markdown از خروجی analyze().
برچسب نمودارها لاتین است (برای فونت‌های محیط)، متن گزارش فارسی و راست‌به‌چپ.
"""
from __future__ import annotations

import base64
import html
import io
import json
import os

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

from . import narrate as N

plt.rcParams.update({
    "figure.dpi": 130,
    "savefig.dpi": 130,
    "font.size": 8,
    "axes.edgecolor": "#4b5563",
    "axes.labelcolor": "#d1d5db",
    "text.color": "#e5e7eb",
    "xtick.color": "#9ca3af",
    "ytick.color": "#9ca3af",
    "axes.facecolor": "#0f172a",
    "figure.facecolor": "#0f172a",
    "grid.color": "#1f2937",
})

ACC = "#22d3ee"
ACC2 = "#f472b6"
ACC3 = "#a3e635"


def _png_b64(fig) -> str:
    buf = io.BytesIO()
    fig.savefig(buf, format="png", bbox_inches="tight", facecolor=fig.get_facecolor())
    plt.close(fig)
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def _shade_sections(ax, sections, cmap_seed=0):
    colors = ["#1e3a8a", "#7c2d12", "#14532d", "#4c1d95", "#0f766e", "#78350f"]
    for s in sections:
        ax.axvspan(s["start"], s["end"], color=colors[hash(s["label"]) % len(colors)],
                   alpha=0.28, lw=0)
        mid = (s["start"] + s["end"]) / 2
        ax.text(mid, ax.get_ylim()[1] * 0.94 if ax.get_ylim()[1] else 1,
                s["label"], ha="center", va="top", fontsize=7,
                color="#fde68a", alpha=0.9)


def fig_overview(a: dict, y_path: str | None = None) -> str:
    et = a["energy_timeline"]
    t = np.array([p["t"] for p in et]) if et else np.array([0, 1])
    e = np.array([p["e"] for p in et]) if et else np.array([0, 0])
    fig, ax = plt.subplots(figsize=(9.2, 2.7))
    ax.fill_between(t, 0, e, color=ACC, alpha=0.55, lw=0)
    ax.plot(t, e, color=ACC, lw=0.8)
    ax.set_xlim(0, max(t.max(), 1))
    ax.set_ylim(0, max(e.max() * 1.15, 0.01))
    ax.set_xlabel("time (s)")
    ax.set_ylabel("energy (RMS)")
    ax.grid(alpha=0.25)
    _shade_sections(ax, a["structure"].get("sections", []))
    ax.set_title("loudness / energy over time  (letters = sections)", color="#e5e7eb", fontsize=9)
    return _png_b64(fig)


def fig_chroma(a: dict) -> str:
    cm = np.array(a["chroma_mean"])
    names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
    fig, ax = plt.subplots(figsize=(9.2, 1.9))
    ax.bar(range(12), cm, color=[ACC2 if i == a["key"]["tonic_pc"] else ACC for i in range(12)])
    ax.set_xticks(range(12))
    ax.set_xticklabels(names)
    ax.set_ylabel("mean chroma")
    ax.grid(axis="y", alpha=0.25)
    ax.set_title(f"pitch-class profile — key: {a['key']['name_en']}", color="#e5e7eb", fontsize=9)
    return _png_b64(fig)


def fig_chords(a: dict) -> str:
    prog = a["chords"].get("progression") or []
    if not prog:
        return ""
    fig, ax = plt.subplots(figsize=(9.2, 1.5))
    palette = {}
    colors = ["#22d3ee", "#f472b6", "#a3e635", "#fbbf24", "#818cf8", "#f87171", "#2dd4bf"]
    for i, c in enumerate(prog):
        col = palette.setdefault(c["chord"], colors[len(palette) % len(colors)])
        ax.barh(0, c["end"] - c["start"], left=c["start"], color=col, height=0.55,
                edgecolor="#0b1220", lw=0.6)
    shown = set()
    for c in prog:
        if c["end"] - c["start"] > 1.2 and len(shown) < 40:
            ax.text((c["start"] + c["end"]) / 2, 0, c["chord"], ha="center", va="center",
                    fontsize=6.5, color="#0b1220", weight="bold")
            shown.add(c["chord"])
    ax.set_yticks([])
    ax.set_xlim(0, prog[-1]["end"])
    ax.set_xlabel("time (s)")
    ax.set_title("chord track (estimated)", color="#e5e7eb", fontsize=9)
    return _png_b64(fig)


def fig_rhythm(a: dict) -> str:
    tl = a["energy_timeline"]
    t = np.array([p["t"] for p in tl]) if tl else np.array([0, 1])
    e = np.array([p["e"] for p in tl]) if tl else np.array([0, 0])
    beats = np.array([b for b in a["rhythm"].get("first_beats_sec", [])])
    fig, ax = plt.subplots(figsize=(9.2, 1.9))
    ax.plot(t, e, color="#6b7280", lw=0.7, label="energy")
    for b in beats:
        ax.axvline(b, color=ACC3, alpha=0.55, lw=0.7)
    ax.set_xlim(0, max(t.max(), 1))
    ax.grid(alpha=0.2)
    ax.set_xlabel("time (s)")
    ax.set_title(f"first beats detected — {round(a['rhythm']['bpm'])} BPM", color="#e5e7eb", fontsize=9)
    ax.legend(loc="upper right", fontsize=7, frameon=False)
    return _png_b64(fig)


def fig_similarity(a: dict) -> str:
    nov = np.array(a["structure"].get("novelty_curve") or [])
    if nov.size < 4:
        return ""
    fig, ax = plt.subplots(figsize=(9.2, 1.6))
    ax.plot(nov, color="#818cf8", lw=1.0)
    ax.fill_between(range(len(nov)), nov, color="#818cf8", alpha=0.25)
    ax.set_xlabel("normalized song position")
    ax.set_ylabel("novelty")
    ax.set_title("structural change (novelty) — peaks = new section", color="#e5e7eb", fontsize=9)
    ax.grid(alpha=0.25)
    return _png_b64(fig)


def fig_layer(a: dict) -> str:
    vt = a.get("vocal_timeline") or []
    fig, ax = plt.subplots(figsize=(9.2, 2.1))
    if vt:
        tv = [p["t"] for p in vt]
        pv = [p["p"] for p in vt]
        ax.fill_between(tv, 0, pv, color=ACC2, alpha=0.5, lw=0, label="voice presence (est.)")
        ax.plot(tv, pv, color=ACC2, lw=0.9)
    be = a["timbre"]["band_energy_pct"]
    ax2 = ax.twinx()
    ax2.set_ylim(0, max(be.values()) * 1.4 if be else 1)
    ax2.set_ylabel("band %", color="#9ca3af")
    ax2.bar(range(len(be)), list(be.values()), color="#2dd4bf", alpha=0.35, width=0.6)
    ax2.set_xticks(range(len(be)))
    ax2.set_xticklabels([k.split("_")[0] for k in be], fontsize=6.5)
    ax.set_ylim(0, 1.05)
    ax.set_xlabel("time (s)")
    ax.set_ylabel("voice probability")
    ax.set_title("voice presence over time + spectral band energy", color="#e5e7eb", fontsize=9)
    ax.grid(alpha=0.2)
    ax.legend(loc="upper right", fontsize=7, frameon=False)
    return _png_b64(fig)


# ---------------------------------------------------------------- HTML


CSS = """
:root{--bg:#0b1220;--card:#111a2e;--line:#1f2b45;--txt:#e5e7eb;--dim:#94a3b8;--acc:#22d3ee;--acc2:#f472b6}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(1200px 600px at 80% -10%,#1e293b 0%,#0b1220 55%);
     color:var(--txt);font-family:"Vazirmatn","Noto Naskh Arabic",Tahoma,system-ui,sans-serif;
     direction:rtl;line-height:1.9;padding:28px}
.wrap{max-width:1060px;margin:0 auto}
h1{font-size:24px;margin:0 0 4px}
h2{font-size:17px;margin:26px 0 10px;color:var(--acc)}
.sub{color:var(--dim);font-size:13px;margin-bottom:18px}
.card{background:linear-gradient(180deg,#121c31,#0f1727);border:1px solid var(--line);
      border-radius:16px;padding:16px 18px;margin:12px 0;box-shadow:0 10px 30px #0006}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px}
.kv{background:#0d1626;border:1px solid var(--line);border-radius:12px;padding:10px 12px}
.kv b{display:block;color:var(--dim);font-weight:500;font-size:12px;margin-bottom:3px}
.kv span{font-size:18px;font-weight:700}
.kv small{color:var(--dim);font-size:11px}
ul{padding-inline-start:20px;margin:6px 0}
li{margin:5px 0}
img{width:100%;border-radius:12px;border:1px solid var(--line);background:#0b1220;margin:6px 0}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{border-bottom:1px solid var(--line);padding:7px 8px;text-align:right}
th{color:var(--dim);font-weight:500;font-size:12px}
.badge{display:inline-block;background:#0d1626;border:1px solid var(--line);border-radius:999px;
       padding:2px 10px;margin:2px;font-size:12px;color:#cbd5e1}
.tag-a{color:#fde68a}
.bar{height:8px;border-radius:99px;background:#1e293b;overflow:hidden;margin-top:4px}
.bar>i{display:block;height:100%;background:linear-gradient(90deg,var(--acc),var(--acc2))}
.note{color:var(--dim);font-size:12.5px}
audio{width:100%;margin-top:6px}
footer{color:var(--dim);font-size:12px;margin:26px 0 6px;text-align:center}
"""


def _bar(v, mx=100):
    w = max(0, min(100, (float(v or 0) / mx) * 100))
    return f'<div class="bar"><i style="width:{w:.0f}%"></i></div>'


def render_html(a: dict, title: str | None = None, charts: dict | None = None) -> str:
    charts = charts or {}
    k, r, ld, mo = a["key"], a["rhythm"], a["loudness"], a["mood"]
    st, ch, tm, ins, vo = a["structure"], a["chords"], a["timbre"], a["instruments"], a["vocals"]
    name = title or a["file"]
    chorus = st.get("chorus_label_guess")

    sec_rows = []
    for s in st.get("sections", []):
        sec_rows.append(
            "<tr>"
            f"<td>{N.mmss(s['start'])} – {N.mmss(s['end'])}</td>"
            f"<td><b class='tag-a'>{html.escape(str(s['label']))}</b></td>"
            f"<td>{N.fa(round(s.get('percussive_ratio', 0) * 100))}٪</td>"
            f"<td>{N.fa(round(s.get('vocal_likelihood', 0) * 100))}٪</td>"
            f"<td>{html.escape('، '.join(s.get('chords', [])) or '—')}</td>"
            "</tr>"
        )

    sec_text = []
    for s in st.get("sections", []):
        sec_text.append(
            f"<li><b>{N.mmss(s['start'])}–{N.mmss(s['end'])}</b> (بخش {html.escape(str(s['label']))}): "
            f"{html.escape(N.section_text(s, chorus))}</li>"
        )

    obs = "".join(f"<li>{html.escape(x)}</li>" for x in N.observation_list(a))
    cav = "".join(f"<li>{html.escape(x)}</li>" for x in N.caveats())

    img = lambda key: (f'<img alt="{key}" src="{charts[key]}">' if charts.get(key) else "")

    stems = a.get("stems")
    stems_html = ""
    if stems:
        players = ""
        for nm in ("vocals", "drums", "bass", "other"):
            if nm in stems:
                players += (f'<div class="kv"><b>{nm}</b>'
                            f'<audio controls src="{html.escape(stems[nm]["path"])}"></audio></div>')
        stems_html = (f'<h2>لایه‌های جدا‌شده (تا خودت هم بشنوی)</h2>'
                      f'<div class="card"><div class="grid">{players}</div>'
                      f'<p class="note">{html.escape(stems.get("note",""))}</p></div>')

    phases_note = ("فقط بخش ابتدایی قطعه تحلیل شد (سقف زمانی)."
                   if a["analysis"].get("truncated") else "")

    return f"""<!doctype html>
<html lang="fa" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>گزارش شنیدن — {html.escape(name)}</title>
<style>{CSS}</style></head><body><div class="wrap">

<h1>گزارش شنیدن: {html.escape(name)}</h1>
<div class="sub">{html.escape(N.headline(a))} · {N.mmss(a['analysis']['duration_sec'])}
 {(' · ' + phases_note) if phases_note else ''}</div>

<div class="grid">
  <div class="kv"><b>تمپو</b><span>{N.fa(round(r['bpm']))} BPM</span>
    <small>{html.escape(r['feel'])}</small>{_bar(min(r['bpm'],180),180)}</div>
  <div class="kv"><b>گام</b><span>{html.escape(k['name_fa'])}</span>
    <small>{html.escape(k['name_en'])} · اطمینان {N.fa(round((k['confidence'] or 0)*100))}٪</small></div>
  <div class="kv"><b>حس‌وحال</b><span style="font-size:15px">{html.escape(mo['summary_fa'])}</span>
    <small>برانگیختگی {N.fa(mo['arousal'])} · خوشی {N.fa(mo['valence'])}</small></div>
  <div class="kv"><b>آواز</b><span style="font-size:15px">{'دارد' if vo['has_vocals_guess'] else 'کم/ندارد'}</span>
    <small>{N.fa(round(vo.get('vocal_share_percent') or 0))}٪ زمان قطعه</small></div>
  <div class="kv"><b>بلندی</b><span>{N.fa(ld.get('lufs') if ld.get('lufs') is not None else '—')} LUFS</span>
    <small>دامنهٔ دینامیکی {N.fa(ld.get('dynamic_range_db') or '—')} dB</small></div>
  <div class="kv"><b>ساختار</b><span>{N.fa(st.get('n_sections') or 0)} بخش</span>
    <small>{N.fa(st.get('clusters') or 0)} الگو · کورس: {html.escape(str(chorus or '—'))}</small></div>
</div>

<h2>چیزی که شنیده شد</h2>
<div class="card">
  <img alt="energy" src="{charts.get('overview','')}">
  <img alt="chroma" src="{charts.get('chroma','')}">
  <img alt="chords" src="{charts.get('chords','')}">
</div>

<h2>مشاهدات</h2>
<div class="card"><ul>{obs}</ul></div>

<h2>خط زمانی: در هر لحظه چه خبر است</h2>
<div class="card"><ul>{sec_text}</ul></div>

<h2>بخش‌بندی</h2>
<div class="card">
  <table><thead><tr><th>زمان</th><th>بخش</th><th>درام</th><th>آواز</th><th>آکوردها</th></tr></thead>
  <tbody>{''.join(sec_rows) or '<tr><td colspan="5">بخش‌بندی معناداری پیدا نشد.</td></tr>'}</tbody></table>
  <img alt="novelty" src="{charts.get('similarity','')}">
</div>

<h2>ریتم و لایه‌ها</h2>
<div class="card">
  <img alt="beats" src="{charts.get('rhythm','')}">
  <img alt="layers" src="{charts.get('layer','')}">
</div>

{stems_html}

<h2>چه چیزی اندازه‌گیری شده و چه چیزی نه</h2>
<div class="card"><ul>{cav}</ul>
<p class="note">این گزارش با تحلیل سیگنال (librosa) ساخته شده است؛ هیچ‌کدام از بخش‌ها از متن یا شعر آهنگ نیامده.
برای درک معنایی سطح‌بالاتر (توصیف صحنه‌های صوتی، پرسش‌وپاسخ دربارهٔ موسیقی) می‌توان مدل‌های
MOSS-Audio یا Audio Flamingo را روی GPU اجرا کرد.</p></div>

<footer>arena_ear · تحلیل مستقیم روی موج صوتی</footer>
</div></body></html>"""


def render_markdown(a: dict, charts: dict | None = None) -> str:
    k, r, ld, mo = a["key"], a["rhythm"], a["loudness"], a["mood"]
    lines = [f"# گزارش شنیدن — {a['file']}", "",
             f"**{N.headline(a)}** · {N.mmss(a['analysis']['duration_sec'])}", "",
             "## مشاهدات"]
    lines += [f"- {x}" for x in N.observation_list(a)]
    lines += ["", "## خط زمانی"]
    chorus = a["structure"].get("chorus_label_guess")
    for s in a["structure"].get("sections", []):
        lines.append(f"- **{N.mmss(s['start'])}–{N.mmss(s['end'])}** (بخش {s['label']}): "
                     f"{N.section_text(s, chorus)}")
    lines += ["", "## بخش‌بندی", "", "| زمان | بخش | درام | آواز | آکوردها |", "|---|---|---|---|---|"]
    for s in a["structure"].get("sections", []):
        lines.append(f"| {N.mmss(s['start'])}–{N.mmss(s['end'])} | {s['label']} | "
                     f"{N.fa(round(s.get('percussive_ratio',0)*100))}٪ | "
                     f"{N.fa(round(s.get('vocal_likelihood',0)*100))}٪ | "
                     f"{'، '.join(s.get('chords', [])) or '—'} |")
    lines += ["", "## محدودیت‌ها"]
    lines += [f"- {x}" for x in N.caveats()]
    return "\n".join(lines)


def build(a: dict, out_dir: str, title: str | None = None,
          with_charts: bool = True, stems_urls: bool = False) -> dict:
    os.makedirs(out_dir, exist_ok=True)
    charts = {}
    if with_charts:
        charts = {
            "overview": fig_overview(a),
            "chroma": fig_chroma(a),
            "chords": fig_chords(a),
            "rhythm": fig_rhythm(a),
            "similarity": fig_similarity(a),
            "layer": fig_layer(a),
        }
    page = render_html(a, title=title, charts=charts)
    html_path = os.path.join(out_dir, "report.html")
    with open(html_path, "w", encoding="utf-8") as f:
        f.write(page)
    md_path = os.path.join(out_dir, "report.md")
    with open(md_path, "w", encoding="utf-8") as f:
        f.write(render_markdown(a, charts))
    json_path = os.path.join(out_dir, "report.json")
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(a, f, ensure_ascii=False, indent=2)
    return {"html": html_path, "markdown": md_path, "json": json_path}
