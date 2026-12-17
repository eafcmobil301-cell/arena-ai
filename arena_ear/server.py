"""
arena_ear.server
================
یک صفحهٔ ساده: آهنگ را می‌گذاری، برنامه به آن گوش می‌دهد و گزارش می‌دهد.
python -m arena_ear.server       → http://localhost:8000
"""
from __future__ import annotations

import os
import shutil
import threading
import time
import uuid

from flask import Flask, abort, jsonify, redirect, render_template_string, request, send_from_directory

from .analyze import analyze
from .report import build

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UPLOADS = os.path.join(ROOT, "uploads")
REPORTS = os.path.join(ROOT, "reports")
MAX_MB = int(os.environ.get("ARENA_EAR_MAX_MB", "120"))
MAX_SECONDS = float(os.environ.get("ARENA_EAR_MAX_SECONDS", "420"))

ALLOWED = {".wav", ".mp3", ".ogg", ".oga", ".flac", ".aiff", ".aif", ".opus", ".m4a", ".aac"}

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = MAX_MB * 1024 * 1024

JOBS: dict[str, dict] = {}
LOCK = threading.Lock()

PAGE = """<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>arena_ear — گوش دادن به آهنگ</title>
<style>
:root{--bg:#0b1220;--card:#121c31;--line:#1f2b45;--txt:#e5e7eb;--dim:#94a3b8;--acc:#22d3ee;--acc2:#f472b6}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:radial-gradient(1000px 500px at 80% -10%,#1e293b,#0b1220 60%);
color:var(--txt);font-family:"Vazirmatn","Noto Naskh Arabic",Tahoma,system-ui,sans-serif;
direction:rtl;display:flex;align-items:center;justify-content:center;padding:24px;line-height:1.9}
.wrap{width:100%;max-width:760px}
h1{font-size:26px;margin:0 0 6px}
p.sub{color:var(--dim);font-size:14px;margin:0 0 22px}
.card{background:linear-gradient(180deg,#121c31,#0f1727);border:1px solid var(--line);
border-radius:18px;padding:22px;box-shadow:0 20px 60px #0007}
#drop{border:2px dashed #24344f;border-radius:16px;padding:38px 18px;text-align:center;
cursor:pointer;transition:.2s background,.2s border-color;background:#0d1626}
#drop.hot{border-color:var(--acc);background:#0e2033}
#drop b{font-size:16px}
#drop small{display:block;color:var(--dim);font-size:12.5px;margin-top:8px}
input[type=file]{display:none}
.row{display:flex;gap:10px;align-items:center;justify-content:space-between;margin-top:16px;flex-wrap:wrap}
label.chk{display:flex;gap:8px;align-items:center;color:var(--dim);font-size:13px}
button{background:linear-gradient(90deg,var(--acc),#38bdf8);color:#06121f;border:0;border-radius:12px;
padding:12px 22px;font-size:15px;font-weight:700;cursor:pointer;font-family:inherit}
button:disabled{opacity:.45;cursor:not-allowed}
.note{color:var(--dim);font-size:12.5px;margin-top:16px}
ul{color:var(--dim);font-size:13px;padding-inline-start:18px;margin:10px 0 0}
.tag{display:inline-block;background:#0d1626;border:1px solid var(--line);border-radius:999px;padding:2px 10px;
font-size:12px;color:#cbd5e1;margin:2px}
.err{color:#fca5a5;font-size:13.5px;margin-top:12px}
a{color:var(--acc)}
</style></head><body><div class="wrap">
<h1>🎧 به آهنگ گوش می‌دهم</h1>
<p class="sub">فایل آهنگ را بگذار؛ خروجی، توصیفِ آنچه در صدا شنیده شده است — تمپو، گام، آکورد،
لایه‌ها، ساختار و حضور آواز. هیچ شعری استخراج نمی‌شود و آهنگ به متن تبدیل نمی‌شود.</p>
<div class="card">
  <form id="f" method="post" action="/analyze" enctype="multipart/form-data">
    <div id="drop">
      <b>فایل را اینجا رها کن یا کلیک کن</b>
      <small>wav · mp3 · ogg · flac · opus · aiff (m4a/aac نیاز به ffmpeg دارد) · حداکثر {{max_mb}} مگابایت</small>
    </div>
    <input id="file" type="file" name="audio" accept="audio/*,.mp3,.wav,.ogg,.flac,.opus,.aiff">
    <div class="row">
      <label class="chk"><input type="checkbox" name="stems" value="1"> لایه‌ها را هم جدا کن (آواز/درام/بیس)</label>
      <button id="go" type="submit" disabled>گوش بده</button>
    </div>
    <div class="err" id="err"></div>
  </form>
  <div class="note"><span class="tag">تحلیل سیگنال</span><span class="tag">بدون تبدیل به متن</span>
  <span class="tag">بدون متن آهنگ</span></div>
  <ul>
    <li>طول تحلیل تا {{max_seconds}} ثانیه؛ آهنگ‌های بلندتر فقط از ابتدا تحلیل می‌شوند.</li>
    <li>فرمت‌های بدون کدک (m4a/aac) را به mp3 یا wav تبدیل کن.</li>
    <li>خروجی برنامه‌ای هم موجود است: <code>POST /api/analyze</code> و <code>python -m arena_ear.cli song.mp3</code>.</li>
  </ul>
</div></div>
<script>
const drop=document.getElementById('drop'),input=document.getElementById('file'),
      go=document.getElementById('go'),err=document.getElementById('err');
function pick(f){ if(!f) return; input.files=f.files||f; const d=document.createElement('div');
  drop.querySelector('b').textContent=f.name||(f.files&&f.files[0].name)||'فایل انتخاب شد';
  go.disabled=false; }
drop.onclick=()=>input.click();
input.onchange=e=>pick(input);
['dragover','dragenter'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.add('hot')}));
['dragleave','drop'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.remove('hot')}));
drop.addEventListener('drop',e=>{ if(e.dataTransfer.files.length){input.files=e.dataTransfer.files;pick(e.dataTransfer.files[0])} });
document.getElementById('f').onsubmit=()=>{ go.disabled=true; go.textContent='دارم گوش می‌دهم…'; };
</script></body></html>"""

WAIT = """<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>در حال گوش دادن…</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
background:radial-gradient(1000px 500px at 70% -10%,#1e293b,#0b1220 60%);color:#e5e7eb;
font-family:"Vazirmatn",Tahoma,system-ui,sans-serif;direction:rtl;text-align:center;padding:24px}
.c{max-width:560px}h1{font-size:22px}.s{color:#94a3b8;font-size:14px;margin-top:10px}
.b{width:min(420px,80vw);height:6px;background:#1e293b;border-radius:99px;margin:22px auto;overflow:hidden}
.b>i{display:block;height:100%;width:15%;border-radius:99px;
background:linear-gradient(90deg,#22d3ee,#f472b6);animation:go 1.6s ease-in-out infinite}
@keyframes go{0%{margin-inline-start:-15%}100%{margin-inline-start:100%}}
code{color:#22d3ee}</style></head><body><div class="c">
<h1>دارم گوش می‌دهم…</h1>
<div class="s">ضرب‌ها، گام، آکوردها، لایه‌ها و ساختار در حال اندازه‌گیری است
(معمولاً ۲۰ تا ۶۰ ثانیه برای هر آهنگ).</div>
<div class="b"><i></i></div>
<div class="s" id="st">آماده‌سازی…</div>
</div><script>
const id={{sid|tojson}};
async function tick(){
  try{
    const r=await fetch('/status/'+id,{cache:'no-store'}); const j=await r.json();
    document.getElementById('st').textContent=j.stage||j.state;
    if(j.state==='done'){location.replace('/r/'+id+'/');return}
    if(j.state==='error'){document.getElementById('st').textContent='خطا: '+j.error;return}
  }catch(e){}
  setTimeout(tick,1200);
}
tick();
</script></body></html>"""


def _run_job(sid: str, path: str, with_stems: bool):
    out_dir = os.path.join(REPORTS, sid)
    try:
        with LOCK:
            JOBS[sid].update(state="running", stage="گوش دادن به فایل و استخراج ویژگی‌ها")
        t0 = time.time()
        res = analyze(path, max_seconds=MAX_SECONDS, with_stems=with_stems, out_dir=out_dir)
        original = (JOBS.get(sid, {}) or {}).get("file") or os.path.basename(path)
        res["file"] = original
        with LOCK:
            JOBS[sid].update(stage="ساختن نمودارها و گزارش")
        build(res, out_dir, title=original)
        with LOCK:
            JOBS[sid].update(state="done", stage=f"آماده شد ({time.time()-t0:.0f} ثانیه)")
    except Exception as exc:  # noqa: BLE001
        with LOCK:
            JOBS[sid].update(state="error", error=f"{type(exc).__name__}: {exc}")
        app.logger.exception("analysis failed")


def _friendly_error(name: str) -> str:
    ext = os.path.splitext(name)[1].lower()
    if ext in {".m4a", ".aac"}:
        return ("فرمت m4a/aac در این محیط کدک ندارد؛ فایل را به mp3 یا wav تبدیل کن "
                "(مثلاً: ffmpeg -i song.m4a song.mp3).")
    return "فایل صوتی قابل خواندن نبود. فرمت‌های پشتیبانی‌شده: wav، mp3، ogg، flac، opus، aiff."


@app.get("/")
def index():
    return render_template_string(PAGE, max_mb=MAX_MB, max_seconds=int(MAX_SECONDS))


@app.post("/analyze")
def analyze_upload():
    f = request.files.get("audio")
    if f is None or not f.filename:
        return redirect("/")
    ext = os.path.splitext(f.filename)[1].lower()
    if ext not in ALLOWED:
        return render_template_string(PAGE, max_mb=MAX_MB, max_seconds=int(MAX_SECONDS)), 400
    sid = uuid.uuid4().hex[:12]
    os.makedirs(UPLOADS, exist_ok=True)
    safe = f"input{ext}"
    path = os.path.join(UPLOADS, sid + safe)
    f.save(path)
    with LOCK:
        JOBS[sid] = {"state": "queued", "stage": "در صف", "file": f.filename}
    threading.Thread(target=_run_job, args=(sid, path, request.form.get("stems") == "1"),
                     daemon=True).start()
    return redirect(f"/wait/{sid}")


@app.get("/wait/<sid>")
def wait(sid: str):
    if sid not in JOBS:
        abort(404)
    return render_template_string(WAIT, sid=sid)


@app.get("/status/<sid>")
def status(sid: str):
    j = JOBS.get(sid)
    if not j:
        return jsonify({"state": "missing"}), 404
    return jsonify(j)


@app.get("/r/<sid>/")
def report_page(sid: str):
    p = os.path.join(REPORTS, sid, "report.html")
    if not os.path.isfile(p):
        abort(404)
    return send_from_directory(os.path.join(REPORTS, sid), "report.html")


@app.get("/r/<sid>/<path:sub>")
def report_asset(sid: str, sub: str):
    d = os.path.join(REPORTS, sid)
    if not os.path.isdir(d):
        abort(404)
    return send_from_directory(d, sub)


@app.get("/api/<sid>")
def api_result(sid: str):
    p = os.path.join(REPORTS, sid, "report.json")
    if not os.path.isfile(p):
        abort(404)
    with open(p, encoding="utf-8") as fh:
        return app.response_class(fh.read(), mimetype="application/json")


@app.post("/api/analyze")
def api_analyze():
    """تحلیل همگام برای استفادهٔ برنامه‌ای؛ JSON برمی‌گرداند."""
    f = request.files.get("audio")
    if f is None or not f.filename:
        return jsonify({"error": "فایل صوتی داده نشد (فیلد audio)"}), 400
    sid = uuid.uuid4().hex[:12]
    os.makedirs(UPLOADS, exist_ok=True)
    path = os.path.join(UPLOADS, sid + (os.path.splitext(f.filename)[1].lower() or ".wav"))
    f.save(path)
    out_dir = os.path.join(REPORTS, sid)
    try:
        res = analyze(path, max_seconds=MAX_SECONDS,
                      with_stems=request.args.get("stems") == "1", out_dir=out_dir)
    except Exception as exc:  # noqa: BLE001
        return jsonify({"error": _friendly_error(f.filename), "detail": str(exc)}), 415
    res["file"] = f.filename
    build(res, out_dir, title=f.filename)
    res["report_url"] = f"/r/{sid}/"
    return jsonify(res)


if __name__ == "__main__":
    os.makedirs(REPORTS, exist_ok=True)
    os.makedirs(UPLOADS, exist_ok=True)
    port = int(os.environ.get("PORT", "8000"))
    app.run(host="0.0.0.0", port=port, threaded=True, debug=False)
