"""Background jobs and artifact registry for ARTA Studio."""

from __future__ import annotations

import json
import shutil
import subprocess
import threading
import uuid
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from .config import DATA_DIR, JOB_DIR, JOB_WORKERS, MUSIC_DIR, OUTPUT_DIR, REPO_DIR, TMP_DIR, ensure_data_dirs
from .director import create_directed_video
from .image_studio import _seed_for, generate_logo, generate_poster
from .media import (
    MediaError,
    analyze_audio,
    cues_from_text,
    edit_video,
    export_gif,
    extract_audio,
    image_to_video,
    make_thumbnail,
    mix_audio,
    parse_srt,
    probe_media,
    remove_silence,
    write_ass,
)
from .motion import create_motion_video
from .music_synth import generate_music, seed_music_library
from .search_service import detect_mood, download_audio, search_music, web_search
from .text_utils import clean_text


def utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


class FileRegistry:
    def __init__(self) -> None:
        ensure_data_dirs()
        self.path = DATA_DIR / "files.json"
        self.lock = threading.RLock()
        if not self.path.exists():
            self._write({})

    def _read(self) -> dict:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return {}

    def _write(self, payload: dict) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temp = self.path.with_suffix(".tmp")
        temp.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        temp.replace(self.path)

    def add(self, path: Path, *, name: str, kind: str, source: str = "upload") -> dict:
        record = {
            "id": uuid.uuid4().hex,
            "name": Path(name).name,
            "kind": kind,
            "source": source,
            "path": str(Path(path).resolve()),
            "created_at": utc_now(),
            "size_bytes": Path(path).stat().st_size,
        }
        with self.lock:
            payload = self._read()
            payload[record["id"]] = record
            self._write(payload)
        return self.public(record)

    def get(self, file_id: str) -> dict | None:
        with self.lock:
            record = self._read().get(file_id)
        if not record:
            return None
        path = Path(record["path"])
        if not path.exists():
            return None
        return record

    def list(self, limit: int = 50) -> list[dict]:
        with self.lock:
            records = list(self._read().values())
        records.sort(key=lambda item: item.get("created_at", ""), reverse=True)
        return [self.public(record) for record in records[:limit] if Path(record["path"]).exists()]

    def records(self, kind: str | None = None) -> list[dict]:
        with self.lock:
            items = list(self._read().values())
        if kind:
            items = [item for item in items if item.get("kind") == kind]
        return [item for item in items if Path(item["path"]).exists()]

    def public(self, record: dict) -> dict:
        return {
            "id": record["id"],
            "name": record["name"],
            "kind": record["kind"],
            "source": record["source"],
            "created_at": record["created_at"],
            "size_bytes": record["size_bytes"],
            "url": f"/api/files/{record['id']}",
            "media": probe_media(Path(record["path"])) if record["kind"] in {"video", "audio", "image"} else {},
        }

    def delete(self, file_id: str) -> bool:
        with self.lock:
            payload = self._read()
            record = payload.pop(file_id, None)
            if record:
                self._write(payload)
        if not record:
            return False
        path = Path(record["path"]).resolve()
        if DATA_DIR.resolve() in path.parents and path.exists():
            path.unlink(missing_ok=True)
        return True


class JobManager:
    def __init__(self) -> None:
        ensure_data_dirs()
        self.executor = ThreadPoolExecutor(max_workers=JOB_WORKERS, thread_name_prefix="arta-job")
        self.lock = threading.RLock()

    def _path(self, job_id: str) -> Path:
        return JOB_DIR / f"{job_id}.json"

    def get(self, job_id: str) -> dict | None:
        path = self._path(job_id)
        if not path.exists():
            return None
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return None

    def list(self, limit: int = 30) -> list[dict]:
        jobs = []
        for path in JOB_DIR.glob("*.json"):
            try:
                jobs.append(json.loads(path.read_text(encoding="utf-8")))
            except (OSError, json.JSONDecodeError):
                continue
        jobs.sort(key=lambda item: item.get("created_at", ""), reverse=True)
        return jobs[:limit]

    def _save(self, job: dict) -> None:
        job["updated_at"] = utc_now()
        temp = self._path(job["id"]).with_suffix(".tmp")
        temp.write_text(json.dumps(job, ensure_ascii=False, indent=2), encoding="utf-8")
        temp.replace(self._path(job["id"]))

    def update(self, job_id: str, **changes) -> None:
        with self.lock:
            job = self.get(job_id)
            if not job:
                return
            job.update(changes)
            self._save(job)

    def log(self, job_id: str, message: str) -> None:
        with self.lock:
            job = self.get(job_id)
            if not job:
                return
            logs = job.setdefault("logs", [])
            if not logs or logs[-1].get("message") != message:
                logs.append({"at": utc_now(), "message": clean_text(message)[:400]})
                job["logs"] = logs[-80:]
                self._save(job)

    def submit(self, kind: str, title: str, worker: Callable[[str], dict], payload: dict | None = None) -> dict:
        job_id = uuid.uuid4().hex[:16]
        job = {
            "id": job_id,
            "kind": kind,
            "title": title,
            "status": "queued",
            "progress": 0.0,
            "message": "در صف اجرا",
            "created_at": utc_now(),
            "updated_at": utc_now(),
            "payload": payload or {},
            "logs": [],
            "result": None,
            "error": None,
        }
        with self.lock:
            self._save(job)

        def run() -> None:
            self.update(job_id, status="running", progress=0.01, message="Agent شروع به کار کرد")
            self.log(job_id, "برنامهٔ اجرایی تحویل Job Runner شد")
            try:
                result = worker(job_id)
                self.update(
                    job_id,
                    status="completed",
                    progress=1.0,
                    message="انجام شد",
                    result=result,
                )
                self.log(job_id, "همهٔ ابزارها با موفقیت اجرا شدند")
            except Exception as exc:
                message = str(exc) or exc.__class__.__name__
                self.update(job_id, status="failed", message="اجرا ناموفق بود", error=message[:5000])
                self.log(job_id, f"خطا: {message[:500]}")

        self.executor.submit(run)
        return self.public(job)

    @staticmethod
    def public(job: dict) -> dict:
        return {key: value for key, value in job.items() if key != "payload"}

    def _progress(self, job_id: str, start: float, end: float) -> Callable[[float, str], None]:
        def callback(value: float, message: str) -> None:
            value = min(1.0, max(0.0, value))
            self.update(
                job_id,
                progress=round(start + (end - start) * value, 4),
                message=message,
            )
            self.log(job_id, message)

        return callback

    def run_media_plan(self, file_id: str, plan: dict, subtitle_file_id: str | None = None) -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            registry: FileRegistry = self.registry  # type: ignore[attr-defined]
            source = registry.get(file_id)
            if not source:
                raise MediaError("فایل ورودی پیدا نشد؛ دوباره آپلود کن.")
            current = Path(source["path"])
            source_info = probe_media(current)
            if not source_info.get("has_video"):
                raise MediaError("این عملیات به فایل ویدیویی نیاز دارد.")
            options = dict(plan.get("options") or {})
            artifacts: list[dict] = []
            video_artifact: dict | None = None
            is_image_source = source["kind"] == "image"

            if is_image_source:
                image_base = TMP_DIR / f"{job_id}-image.mp4"
                image_duration = float(options.get("duration") or 5.0)
                image_aspect = str(options.get("aspect") or "16:9")
                self.log(job_id, "ابزار image.animate: ساخت حرکت دوربین روی تصویر")
                image_to_video(
                    current,
                    image_base,
                    duration=image_duration,
                    aspect=image_aspect,
                    progress=self._progress(job_id, 0.03, 0.35),
                )
                current = image_base
                options.pop("duration", None)
                options.pop("aspect", None)

            if plan.get("silence"):
                silent_path = TMP_DIR / f"{job_id}-silence.mp4"
                self.log(job_id, "ابزار audio.silence: تحلیل دامنهٔ صدا")
                silence_result = remove_silence(
                    current,
                    silent_path,
                    progress=self._progress(job_id, 0.04, 0.40),
                )
                current = silent_path
                self.log(job_id, f"حذف سکوت: {silence_result['removed_seconds']} ثانیه؛ {silence_result['segments']} قطعه")

            if options:
                output = new_output_path("arta-edit", ".mp4")
                overlay_ass = None
                title = str(options.get("title") or "")
                subtitle_text = str(options.get("subtitle_text") or "")
                cues = []
                if subtitle_file_id:
                    subtitle_record = registry.get(subtitle_file_id)
                    if not subtitle_record:
                        raise MediaError("فایل زیرنویس انتخاب‌شده پیدا نشد.")
                    cues = parse_srt(Path(subtitle_record["path"]))
                    if not cues:
                        raise MediaError("هیچ دیالوگ معتبری در فایل SRT پیدا نشد.")
                current_info = probe_media(current)
                current_duration = float(current_info.get("duration") or source_info.get("duration") or 0.0)
                if subtitle_text:
                    cues = cues_from_text(subtitle_text, current_duration)
                if title or cues:
                    aspect = options.get("aspect")
                    width, height = _dimensions_for(aspect, current_info)
                    overlay_ass = TMP_DIR / f"{job_id}-overlay.ass"
                    write_ass(
                        overlay_ass,
                        width=width,
                        height=height,
                        cues=cues,
                        title=title,
                        title_duration=float(options.get("title_duration") or 3.2),
                        total_duration=current_duration,
                    )
                    self.log(job_id, f"لایهٔ گرافیکی: {len(cues)} زیرنویس" + (" + عنوان متحرک" if title else ""))
                render_options = {key: value for key, value in options.items() if key not in {"subtitle_text"}}
                if overlay_ass:
                    render_options["overlay_ass"] = str(overlay_ass)
                self.log(job_id, "ابزار video.edit: رندر ترکیب‌شده با FFmpeg")
                edit_video(
                    current,
                    output,
                    render_options,
                    progress=self._progress(job_id, 0.40 if plan.get("silence") else 0.05, 0.82),
                )
                current = output
                video_artifact = registry.add(output, name=output.name, kind="video", source="agent")
                artifacts.append(video_artifact)

            if is_image_source and not options:
                output = new_output_path("arta-image-video", ".mp4")
                shutil.copyfile(current, output)
                video_artifact = registry.add(output, name=output.name, kind="video", source="agent")
                artifacts.append(video_artifact)

            if plan.get("silence") and not options:
                output = new_output_path("arta-silence", ".mp4")
                shutil.copyfile(current, output)
                video_artifact = registry.add(output, name=output.name, kind="video", source="agent")
                artifacts.append(video_artifact)

            if plan.get("audio_only"):
                output = new_output_path("arta-audio", ".mp3")
                self.log(job_id, "ابزار audio.extract: ساخت MP3")
                extract_audio(current, output, progress=self._progress(job_id, 0.82, 0.91))
                artifacts.append(registry.add(output, name=output.name, kind="audio", source="agent"))

            if plan.get("gif"):
                output = new_output_path("arta-gif", ".gif")
                self.log(job_id, "ابزار video.gif: ساخت پالت و GIF")
                export_gif(current, output, progress=self._progress(job_id, 0.84, 0.94))
                artifacts.append(registry.add(output, name=output.name, kind="image", source="agent"))

            if plan.get("thumbnail"):
                output = new_output_path("arta-cover", ".jpg")
                self.log(job_id, "ابزار video.thumbnail: طراحی کاور")
                make_thumbnail(current, output, title=str(options.get("title") or ""))
                artifacts.append(registry.add(output, name=output.name, kind="image", source="agent"))

            if not artifacts:
                raise MediaError("هیچ خروجی ساخته نشد؛ دستور را دقیق‌تر بنویس.")
            primary_kind = plan.get("primary_output") or "video"
            primary = next((item for item in artifacts if item["kind"] == primary_kind), None)
            if primary_kind == "gif":
                primary = next((item for item in artifacts if item["name"].endswith(".gif")), None)
            primary = primary or video_artifact or artifacts[0]
            plan_path = OUTPUT_DIR / f"{job_id}-plan.json"
            plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2), encoding="utf-8")
            self._cleanup_job_tmp(job_id)
            return {
                "primary": primary,
                "artifacts": artifacts,
                "plan_url": f"/api/jobs/{job_id}/plan",
                "summary": f"{len(artifacts)} خروجی ساخته شد",
            }

        worker.registry = self.registry  # type: ignore[attr-defined]
        return worker

    def run_motion(self, motion: dict) -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            registry: FileRegistry = self.registry  # type: ignore[attr-defined]
            output = new_output_path("arta-motion", ".mp4")
            self.log(job_id, "ابزار motion.render: ساخت صحنه، ذرات و تایپوگرافی")
            result = create_motion_video(output, progress=self._progress(job_id, 0.04, 0.95), **motion)
            video = registry.add(output, name=output.name, kind="video", source="motion")
            artifacts = [video]
            poster_path = Path(result["poster"])
            if poster_path.exists():
                artifacts.append(registry.add(poster_path, name=poster_path.name, kind="image", source="motion"))
            return {
                "primary": video,
                "artifacts": artifacts,
                "summary": f"موشن {result['duration']:g} ثانیه‌ای رندر شد",
            }

        worker.registry = self.registry  # type: ignore[attr-defined]
        return worker

    def run_directed_video(self, request: dict) -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            registry: FileRegistry = self.registry  # type: ignore[attr-defined]
            output = new_output_path("arta-directed", ".mp4")
            self.log(job_id, "ابزار director.storyboard: تبدیل ایده به صحنه و برنامهٔ روایت")
            result = create_directed_video(
                output,
                progress=self._progress(job_id, 0.04, 0.95),
                **request,
            )
            video = registry.add(output, name=output.name, kind="video", source="director")
            artifacts = [video]
            poster_path = Path(result["poster"])
            if poster_path.exists():
                artifacts.append(registry.add(poster_path, name=poster_path.name, kind="image", source="director"))
            return {
                "primary": video,
                "artifacts": artifacts,
                "storyboard": result["scenes"],
                "scene_count": result["scene_count"],
                "summary": f"ویدیوی خودکار {result['scene_count']} صحنه‌ای، {result['duration']:g} ثانیه رندر شد",
            }

        worker.registry = self.registry  # type: ignore[attr-defined]
        return worker

    def _music_catalog(self) -> list[dict]:
        catalog_path = MUSIC_DIR / "catalog.json"
        if catalog_path.exists():
            try:
                return json.loads(catalog_path.read_text(encoding="utf-8"))
            except json.JSONDecodeError:
                pass
        return seed_music_library(MUSIC_DIR)

    def run_search(self, query: str, search_type: str = "web") -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            self.log(job_id, f"ابزار search.{search_type}: {query}")
            if search_type == "music":
                result = search_music(query, self._music_catalog(), self.registry.records("audio"))  # type: ignore[attr-defined]
                records = self.registry.records("audio")  # type: ignore[attr-defined]
                for item in result.get("results", []):
                    path = item.pop("path", None)
                    if path:
                        match = next((record for record in records if record["path"] == path), None)
                        if match:
                            item["file_id"] = match["id"]
                            item["url"] = f"/api/files/{match['id']}"
            else:
                result = web_search(query)
            count = len(result.get("results", []))
            result["summary"] = f"{count} نتیجه از {result.get('provider', 'local')} پیدا شد"
            return result

        return worker

    def run_music_add(self, file_id: str, query: str, music_id: str | None = None) -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            registry: FileRegistry = self.registry  # type: ignore[attr-defined]
            source = registry.get(file_id)
            if not source or source["kind"] != "video":
                raise MediaError("برای افزودن موسیقی، یک ویدیو انتخاب کن.")
            catalog = self._music_catalog()
            self.log(job_id, f"ابزار music.search: جست‌وجوی «{query}»")
            search = search_music(query, catalog, registry.records("audio"))
            chosen = None
            if music_id:
                chosen = next((item for item in catalog if item.get("id") == music_id), None)
                if not chosen:
                    record = registry.get(music_id)
                    if record and record["kind"] == "audio":
                        chosen = {"id": record["id"], "title": record["name"], "path": record["path"], "source": "Uploaded audio"}
            if not chosen:
                chosen = next((item for item in search.get("results", []) if item.get("local") and item.get("path")), None)
            music_path = Path(chosen["path"]) if chosen and chosen.get("path") else None
            if not music_path:
                remote = next((item for item in search.get("results", []) if item.get("audio_url")), None)
                if remote:
                    candidate = TMP_DIR / f"{job_id}-music.mp3"
                    try:
                        self.log(job_id, f"دانلود موسیقی با مجوز اعلام‌شده: {remote.get('license')}")
                        music_path = download_audio(remote["audio_url"], candidate)
                        chosen = remote
                    except Exception as exc:
                        self.log(job_id, f"دانلود موسیقی ناموفق بود؛ جایگزین اورجینال ساخته می‌شود: {str(exc)[:120]}")
            if not music_path:
                mood = search.get("mood") or detect_mood(query)
                music_path = TMP_DIR / f"{job_id}-music.wav"
                generated = generate_music(music_path, mood=mood, duration=35)
                chosen = {**generated, "source": "ARTA Original", "license": "original-generated"}
                self.log(job_id, f"موسیقی اورجینال {chosen.get('title')} با حال‌وهوای {mood} ساخته شد")
            output = new_output_path("arta-scored", ".mp4")
            self.log(job_id, "ابزار audio.mix: ترکیب موسیقی با صدای ویدیو")
            mix_audio(
                Path(source["path"]),
                music_path,
                output,
                music_volume=0.24,
                original_volume=0.92,
                progress=self._progress(job_id, 0.35, 0.95),
            )
            video = registry.add(output, name=output.name, kind="video", source="agent")
            artifacts = [video]
            if chosen and chosen.get("source") == "ARTA Original" and music_path.exists() and music_path.parent == TMP_DIR:
                artifacts.append(registry.add(music_path, name=music_path.name, kind="audio", source="music"))
            return {
                "primary": video,
                "artifacts": artifacts,
                "music": {key: value for key, value in (chosen or {}).items() if key != "path"},
                "search_results": search.get("results", [])[:5],
                "summary": f"موسیقی «{(chosen or {}).get('title', 'ARTA')}» به ویدیو اضافه شد",
            }

        worker.registry = self.registry  # type: ignore[attr-defined]
        return worker

    def run_music_import(self, file_id: str, url: str, title: str = "Online audio") -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            registry: FileRegistry = self.registry  # type: ignore[attr-defined]
            source = registry.get(file_id)
            if not source or source["kind"] != "video":
                raise MediaError("برای افزودن موسیقی، یک ویدیو انتخاب کن.")
            suffix = Path(urllib.parse.urlparse(url).path).suffix.lower()
            if suffix not in {".mp3", ".wav", ".ogg", ".m4a", ".aac", ".flac", ".opus"}:
                suffix = ".audio"
            candidate = TMP_DIR / f"{job_id}-remote{suffix}"
            self.log(job_id, "ابزار music.download: دریافت مستقیم فایل صوتی از منبع اعلام‌شده")
            try:
                download_audio(url, candidate)
                media = probe_media(candidate)
                if not media.get("has_audio"):
                    raise MediaError("فایل دانلودشده صدای قابل پخش ندارد.")
            except Exception:
                candidate.unlink(missing_ok=True)
                raise
            audio = registry.add(candidate, name=Path(urllib.parse.urlparse(url).path).name or candidate.name, kind="audio", source="online-music")
            output = new_output_path("arta-scored", ".mp4")
            self.log(job_id, "ابزار audio.mix: ترکیب فایل صوتی آنلاین با ویدیو")
            result = mix_audio(
                Path(source["path"]),
                candidate,
                output,
                music_volume=0.24,
                original_volume=0.92,
                progress=self._progress(job_id, 0.4, 0.95),
            )
            video = registry.add(output, name=output.name, kind="video", source="agent")
            return {
                "primary": video,
                "artifacts": [video, audio],
                "music": {"id": audio["id"], "title": title or audio["name"], "source": "online", "license": "check-source-license", "url": url},
                "summary": f"موسیقی آنلاین «{title or audio['name']}» دانلود و به ویدیو اضافه شد",
                "media": result.get("media"),
            }

        worker.registry = self.registry  # type: ignore[attr-defined]
        return worker

    def run_audio_analysis(self, file_id: str) -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            registry: FileRegistry = self.registry  # type: ignore[attr-defined]
            source = registry.get(file_id)
            if not source:
                raise MediaError("فایل صوتی پیدا نشد.")
            self.log(job_id, "ابزار audio.listen: تحلیل بلندی، سکوت، طیف و تمپو")
            analysis = analyze_audio(Path(source["path"]))
            waveform_path = new_output_path("arta-waveform", ".png")
            _render_waveform(analysis, waveform_path)
            image = registry.add(waveform_path, name=waveform_path.name, kind="image", source="listen")
            return {
                "primary": image,
                "artifacts": [image],
                "analysis": analysis,
                "summary": analysis["summary"],
            }

        worker.registry = self.registry  # type: ignore[attr-defined]
        return worker

    def run_image_generation(self, request: dict) -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            registry: FileRegistry = self.registry  # type: ignore[attr-defined]
            prompt = str(request.get("prompt") or "ARTA")
            count = max(1, min(3, int(request.get("count") or 2)))
            artifacts = []
            for index in range(count):
                output = new_output_path("arta-image", ".png")
                self.log(job_id, f"ابزار image.generate: واریانت {index + 1} از {count}")
                generate_poster(
                    output,
                    prompt=prompt,
                    aspect=str(request.get("aspect") or "16:9"),
                    palette=str(request.get("palette") or "violet"),
                    style=str(request.get("style") or "neon"),
                    seed=_seed_for(prompt) + index * 7919,
                )
                artifacts.append(registry.add(output, name=output.name, kind="image", source="image-gen"))
            return {
                "primary": artifacts[0],
                "artifacts": artifacts,
                "summary": f"{len(artifacts)} واریانت تصویر ساخته شد",
            }

        worker.registry = self.registry  # type: ignore[attr-defined]
        return worker

    def run_logo_generation(self, request: dict) -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            registry: FileRegistry = self.registry  # type: ignore[attr-defined]
            prefix = f"arta-logo-{uuid.uuid4().hex[:8]}"
            self.log(job_id, "ابزار logo.generate: طراحی نشان، SVG و قفل‌بندی لوگو")
            result = generate_logo(
                OUTPUT_DIR,
                name=str(request.get("name") or "ARTA"),
                slogan=str(request.get("slogan") or ""),
                palette=str(request.get("palette") or "violet"),
                symbol=str(request.get("symbol") or "spark"),
                prefix=prefix,
            )
            preview = registry.add(Path(result["preview"]), name=Path(result["preview"]).name, kind="image", source="logo")
            artifacts = [preview]
            for key in ("lockup_png", "mark_png", "svg"):
                path = Path(result[key])
                artifacts.append(registry.add(path, name=path.name, kind="image", source="logo"))
            return {
                "primary": preview,
                "artifacts": artifacts,
                "logo": {key: value for key, value in result.items() if key in {"name", "slogan", "symbol", "palette"}},
                "summary": f"لوگوی «{result['name']}» در قالب SVG و PNG ساخته شد",
            }

        worker.registry = self.registry  # type: ignore[attr-defined]
        return worker

    def run_music_generation(self, mood: str, duration: float) -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            registry: FileRegistry = self.registry  # type: ignore[attr-defined]
            mood = mood if mood in {"energy", "calm", "epic", "ambient"} else "energy"
            output = MUSIC_DIR / f"arta-{mood}-{uuid.uuid4().hex[:6]}.wav"
            self.log(job_id, f"ابزار music.generate: ساخت موسیقی اورجینال {mood}")
            metadata = generate_music(output, mood=mood, duration=duration)
            audio = registry.add(output, name=output.name, kind="audio", source="music")
            return {
                "primary": audio,
                "artifacts": [audio],
                "music": metadata,
                "summary": f"موسیقی اورجینال «{metadata['title']}» ساخته شد",
            }

        worker.registry = self.registry  # type: ignore[attr-defined]
        return worker

    def run_github_import(self, url: str) -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            if not url.startswith("https://github.com/"):
                raise MediaError("فقط نشانی مستقیم github.com پذیرفته می‌شود.")
            destination = REPO_DIR / f"repo-{job_id}"
            self.log(job_id, "ابزار github.import: git clone --depth 1 (بدون اجرا)")
            try:
                result = subprocess.run(
                    [
                        "git",
                        "clone",
                        "--depth",
                        "1",
                        "--filter=blob:limit=2m",
                        "--",
                        url,
                        str(destination),
                    ],
                    capture_output=True,
                    text=True,
                    timeout=180,
                    check=False,
                )
            except subprocess.TimeoutExpired as exc:
                raise MediaError("دریافت مخزن بیش از ۱۸۰ ثانیه طول کشید.") from exc
            if result.returncode != 0:
                raise MediaError("دریافت مخزن ناموفق بود:\n" + (result.stderr or result.stdout)[-1800:])
            files = [path for path in destination.rglob("*") if path.is_file() and ".git" not in path.parts]
            markers = {
                "python": (destination / "requirements.txt").exists() or (destination / "pyproject.toml").exists(),
                "node": (destination / "package.json").exists(),
                "docker": (destination / "Dockerfile").exists(),
                "readme": (destination / "README.md").exists(),
            }
            relative = [str(path.relative_to(destination)) for path in files[:120]]
            return {
                "repo": {
                    "url": url,
                    "path": str(destination),
                    "file_count": len(files),
                    "markers": markers,
                    "files": relative,
                    "execution": "disabled",
                },
                "summary": f"مخزن دریافت شد؛ {len(files)} فایل. اجرا/نصب خودکار انجام نشد.",
            }

        return worker

    @staticmethod
    def _cleanup_job_tmp(job_id: str) -> None:
        for path in TMP_DIR.glob(f"{job_id}-*"):
            path.unlink(missing_ok=True)


def _render_waveform(analysis: dict, output_path: Path) -> None:
    from PIL import Image, ImageDraw

    from .text_utils import load_font, shape_fa

    width, height = 1200, 360
    image = Image.new("RGBA", (width, height), (8, 11, 19, 255))
    draw = ImageDraw.Draw(image, "RGBA")
    for y in range(height):
        draw.line((0, y, width, y), fill=(12, 16 + int(y / height * 8), 29, 255))
    values = analysis.get("waveform") or [0.1] * 72
    gap = width / max(len(values), 1)
    for index, value in enumerate(values):
        bar_height = max(4, int(value * (height * 0.62)))
        x = int(index * gap + gap * 0.25)
        color = (155 - min(80, index), 123 + min(80, index * 2), 255, 230)
        draw.rounded_rectangle(
            (x, (height - bar_height) // 2, x + max(3, int(gap * 0.5)), (height + bar_height) // 2),
            radius=3,
            fill=color,
        )
    font = load_font(23, "medium")
    label = analysis.get("summary", "")
    draw.text((28, height - 48), shape_fa(label), font=font, fill=(235, 238, 248, 220))
    image.convert("RGB").save(output_path, quality=92)


def new_output_path(prefix: str, suffix: str) -> Path:
    from .media import new_output

    return new_output(prefix, suffix)


def _dimensions_for(aspect: str | None, info: dict) -> tuple[int, int]:
    from .media import aspect_dimensions

    return aspect_dimensions(aspect, int(info.get("width") or 0), int(info.get("height") or 0))
