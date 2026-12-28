"""Background jobs and artifact registry for Simorgh Studio."""

from __future__ import annotations

import hashlib
import json
import shutil
import subprocess
import threading
import time
import uuid
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from zipfile import ZIP_DEFLATED, ZipFile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from .clean_view import clean_job
from .config import DATA_DIR, JOB_DIR, JOB_WORKERS, MUSIC_DIR, OUTPUT_DIR, REPO_DIR, TMP_DIR, ensure_data_dirs
from .director import create_directed_video
from .image_studio import (
    _seed_for,
    generate_logo,
    generate_poster,
    remove_image_background,
    upscale_image,
)
from .media import (
    MediaError,
    activity_sink,
    analyze_audio,
    color_grade_video,
    cues_from_text,
    edit_video,
    export_gif,
    extract_audio,
    freeze_end_video,
    image_to_video,
    make_thumbnail,
    mix_audio,
    parse_srt,
    probe_media,
    remove_silence,
    repair_audio,
    reverse_video,
    watermark_video,
    write_ass,
    write_srt,
)
from .music_synth import generate_music, seed_music_library
from .research import research_video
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
        self.executor = ThreadPoolExecutor(max_workers=JOB_WORKERS, thread_name_prefix="simorgh-job")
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

    @staticmethod
    def _activity_type(message: str) -> str:
        text = message.lower()
        if any(word in text for word in ("جست‌وجو", "جستجو", "search", "گوگل")):
            return "search"
        if any(word in text for word in ("بررسی منابع", "مشاهده", "خواندن", "منبع")):
            return "view"
        if "ffmpeg" in text or "کد" in text or "python" in text:
            return "code"
        if any(word in text for word in ("تصویر", "لوگو", "پوستر", "کاور")):
            return "image"
        if any(word in text for word in ("ویدیو", "رندر", "صحنه", "موشن")):
            return "video"
        if any(word in text for word in ("صدا", "موسیقی", "آهنگ", "میکس")):
            return "audio"
        if any(word in text for word in ("فایل", "zip", "خروجی")):
            return "file"
        return "tool"

    def activity(
        self,
        job_id: str,
        *,
        type: str = "",
        title: str = "",
        message: str = "",
        status: str = "running",
        activity_id: str | None = None,
        **fields: Any,
    ) -> str | None:
        """Record a real operation performed by the server.

        The browser renders this stream verbatim.  Callers must only pass work
        that is actually happening (or has happened), never a simulated step.
        """
        with self.lock:
            job = self.get(job_id)
            if not job:
                return None
            activity_id = activity_id or uuid.uuid4().hex[:16]
            activities = job.setdefault("activities", [])
            existing = next((item for item in activities if item.get("id") == activity_id), None)
            now = utc_now()
            record = existing or {
                "id": activity_id,
                "type": type or "tool",
                "title": clean_text(title or message or "عملیات واقعی")[:180],
                "started_at": now,
            }
            if type:
                record["type"] = type if type in {"code", "search", "view", "image", "video", "audio", "file", "tool", "upload"} else "tool"
            record["title"] = clean_text(title or record.get("title") or message or "عملیات واقعی")[:180]
            if message:
                record["message"] = clean_text(message)[:700]
            record["status"] = status if status in {"running", "completed", "failed", "pending"} else "running"
            for key, limit in (("code", 16000), ("command", 4000), ("query", 600), ("url", 1200), ("path", 1200), ("output", 4000), ("tool", 120), ("action", 80)):
                value = str(fields.get(key) or "").strip()
                if value:
                    record[key] = value[:limit]
            if status == "completed":
                record["completed_at"] = now
            if existing is None:
                activities.append(record)
            job["activities"] = activities[-100:]
            self._save(job)
            return activity_id

    @staticmethod
    def _merge_activity_lists(*sources: Any) -> list[dict]:
        merged: list[dict] = []
        positions: dict[str, int] = {}
        for source in sources:
            if not isinstance(source, list):
                continue
            for entry in source:
                if not isinstance(entry, dict):
                    continue
                activity_id = str(entry.get("id") or uuid.uuid4().hex[:16])
                if activity_id in positions:
                    index = positions[activity_id]
                    merged[index] = {**merged[index], **entry}
                else:
                    positions[activity_id] = len(merged)
                    merged.append(dict(entry))
        return merged[-120:]

    def _sync_external_activities(self, job_id: str, request: dict) -> None:
        for item in request.get("activities") or []:
            if not isinstance(item, dict):
                continue
            fields = {
                key: item.get(key)
                for key in ("code", "command", "query", "url", "path", "output", "tool", "action")
                if item.get(key)
            }
            self.activity(
                job_id,
                activity_id=str(item.get("id") or uuid.uuid4().hex[:16]),
                type=str(item.get("type") or "tool"),
                title=str(item.get("title") or ""),
                message=str(item.get("message") or ""),
                status=str(item.get("status") or "running"),
                **fields,
            )

    def finish_activities(self, job_id: str, status: str) -> None:
        with self.lock:
            job = self.get(job_id)
            if not job:
                return
            now = utc_now()
            for activity in job.get("activities", []):
                if activity.get("status") == "running":
                    activity["status"] = status
                    activity["completed_at"] = now
            self._save(job)

    def _status_callback(self, job_id: str) -> Callable[[str], None]:
        current = {"id": None}

        def status(message: str) -> None:
            self.log(job_id, message)
            if current["id"]:
                self.activity(job_id, activity_id=current["id"], status="completed")
            kind = self._activity_type(message)
            current["id"] = self.activity(
                job_id,
                type=kind,
                title=message,
                message=message,
                status="running",
            )

        return status

    def submit(
        self,
        kind: str,
        title: str,
        worker: Callable[[str], dict],
        payload: dict | None = None,
        *,
        display_mode: str = "technical",
    ) -> dict:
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
            "display_mode": display_mode if display_mode in {"clean", "technical"} else "technical",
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
                with activity_sink(lambda **fields: self.activity(job_id, **fields)):
                    result = worker(job_id)
                self.finish_activities(job_id, "completed")
                job = self.get(job_id) or {}
                if isinstance(result, dict):
                    result = {
                        **result,
                        "activities": self._merge_activity_lists(
                            result.get("activities"),
                            job.get("activities", []),
                        ),
                    }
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
                self.finish_activities(job_id, "failed")
                self.update(job_id, status="failed", message="اجرا ناموفق بود", error=message[:5000])
                self.log(job_id, f"خطا: {message[:500]}")

        self.executor.submit(run)
        return self.public(job)

    @staticmethod
    def public(job: dict) -> dict:
        visible = clean_job(job) if job.get("display_mode") == "clean" else dict(job)
        return {key: value for key, value in visible.items() if key != "payload"}

    def _progress(self, job_id: str, start: float, end: float) -> Callable[[float, str], None]:
        activity_id = uuid.uuid4().hex[:16]
        started = False

        def callback(value: float, message: str) -> None:
            nonlocal started
            value = min(1.0, max(0.0, value))
            self.update(
                job_id,
                progress=round(start + (end - start) * value, 4),
                message=message,
            )
            self.log(job_id, message)
            kind = self._activity_type(message)
            self.activity(
                job_id,
                activity_id=activity_id,
                type=kind,
                title=message,
                message=message,
                status="completed" if value >= 1 else "running",
            )
            started = True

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
                output = new_output_path("simorgh-edit", ".mp4")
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
                output = new_output_path("simorgh-image-video", ".mp4")
                shutil.copyfile(current, output)
                video_artifact = registry.add(output, name=output.name, kind="video", source="agent")
                artifacts.append(video_artifact)

            if plan.get("silence") and not options:
                output = new_output_path("simorgh-silence", ".mp4")
                shutil.copyfile(current, output)
                video_artifact = registry.add(output, name=output.name, kind="video", source="agent")
                artifacts.append(video_artifact)

            if plan.get("audio_only"):
                output = new_output_path("simorgh-audio", ".mp3")
                self.log(job_id, "ابزار audio.extract: ساخت MP3")
                extract_audio(current, output, progress=self._progress(job_id, 0.82, 0.91))
                artifacts.append(registry.add(output, name=output.name, kind="audio", source="agent"))

            if plan.get("gif"):
                output = new_output_path("simorgh-gif", ".gif")
                self.log(job_id, "ابزار video.gif: ساخت پالت و GIF")
                export_gif(current, output, progress=self._progress(job_id, 0.84, 0.94))
                artifacts.append(registry.add(output, name=output.name, kind="image", source="agent"))

            if plan.get("thumbnail"):
                output = new_output_path("simorgh-cover", ".jpg")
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

    def run_color_grade(self, file_id: str, preset: str) -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            registry: FileRegistry = self.registry  # type: ignore[attr-defined]
            source = registry.get(file_id)
            if not source or source["kind"] != "video":
                raise MediaError("Color Grade به ویدیو نیاز دارد.")
            output = new_output_path("simorgh-grade", ".mp4")
            self.log(job_id, f"ابزار video.grade: اعمال رنگ‌بندی {preset}")
            result = color_grade_video(
                Path(source["path"]), output, preset=preset, progress=self._progress(job_id, 0.08, 0.95)
            )
            video = registry.add(output, name=output.name, kind="video", source="video-grade")
            return {
                "primary": video,
                "artifacts": [video],
                "summary": f"رنگ‌بندی {preset} روی ویدیو اعمال شد",
                "media": result.get("media"),
            }

        return worker

    def run_video_effect(self, file_id: str, effect: str, seconds: float = 2.0) -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            registry: FileRegistry = self.registry  # type: ignore[attr-defined]
            source = registry.get(file_id)
            if not source or source["kind"] != "video":
                raise MediaError("این افکت به ویدیو نیاز دارد.")
            output = new_output_path(f"simorgh-{effect}", ".mp4")
            if effect == "reverse":
                self.log(job_id, "ابزار video.reverse: معکوس‌کردن تصویر و صدا")
                result = reverse_video(
                    Path(source["path"]), output, progress=self._progress(job_id, 0.08, 0.95)
                )
                summary = "ویدیو معکوس شد"
            else:
                self.log(job_id, "ابزار video.freeze: ثابت‌کردن فریم پایانی")
                result = freeze_end_video(
                    Path(source["path"]), output, seconds=seconds,
                    progress=self._progress(job_id, 0.08, 0.95),
                )
                summary = f"فریم پایانی {seconds:g} ثانیه ثابت شد"
            video = registry.add(output, name=output.name, kind="video", source=f"video-{effect}")
            return {
                "primary": video,
                "artifacts": [video],
                "summary": summary,
                "media": result.get("media"),
            }

        return worker

    def run_audio_repair(self, file_id: str, mode: str) -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            registry: FileRegistry = self.registry  # type: ignore[attr-defined]
            source = registry.get(file_id)
            if not source:
                raise MediaError("فایل صوتی/ویدیویی پیدا نشد.")
            output = new_output_path("simorgh-clean-audio", ".mp4" if source["kind"] == "video" else ".m4a")
            self.log(job_id, f"ابزار audio.{mode}: پردازش و بهبود سیگنال صدا")
            result = repair_audio(
                Path(source["path"]), output, mode=mode, progress=self._progress(job_id, 0.08, 0.95)
            )
            kind = "video" if source["kind"] == "video" else "audio"
            artifact = registry.add(output, name=output.name, kind=kind, source=f"audio-{mode}")
            return {
                "primary": artifact,
                "artifacts": [artifact],
                "summary": "نویز صدا کاهش یافت" if mode == "denoise" else "بلندی صدا نرمالایز شد",
                "media": result.get("media"),
            }

        return worker

    def run_watermark(
        self,
        file_id: str,
        watermark_id: str,
        position: str = "bottom-right",
        opacity: float = 0.78,
    ) -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            registry: FileRegistry = self.registry  # type: ignore[attr-defined]
            source = registry.get(file_id)
            watermark = registry.get(watermark_id)
            if not source or source["kind"] != "video":
                raise MediaError("واترمارک به ویدیو نیاز دارد.")
            if not watermark or watermark["kind"] != "image":
                raise MediaError("تصویر واترمارک پیدا نشد.")
            output = new_output_path("simorgh-watermark", ".mp4")
            self.log(job_id, "ابزار video.watermark: درج نشان روی ویدیو")
            result = watermark_video(
                Path(source["path"]), Path(watermark["path"]), output,
                position=position, opacity=opacity, progress=self._progress(job_id, 0.08, 0.95),
            )
            video = registry.add(output, name=output.name, kind="video", source="watermark")
            return {
                "primary": video,
                "artifacts": [video],
                "summary": "واترمارک روی ویدیو قرار گرفت",
                "media": result.get("media"),
            }

        return worker

    def run_image_cutout(self, file_id: str, tolerance: int = 42) -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            registry: FileRegistry = self.registry  # type: ignore[attr-defined]
            source = registry.get(file_id)
            if not source or source["kind"] != "image":
                raise MediaError("حذف پس‌زمینه به تصویر نیاز دارد.")
            output = new_output_path("simorgh-cutout", ".png")
            self.log(job_id, "ابزار image.cutout: حذف پس‌زمینهٔ یکدست و ساخت PNG شفاف")
            result = remove_image_background(Path(source["path"]), output, tolerance=tolerance)
            image = registry.add(output, name=output.name, kind="image", source="image-cutout")
            return {
                "primary": image,
                "artifacts": [image],
                "summary": f"پس‌زمینه حذف شد؛ {result['removed_percent']}٪ تصویر شفاف است",
                "cutout": result,
            }

        return worker

    def run_image_upscale(self, file_id: str, scale: int = 2) -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            registry: FileRegistry = self.registry  # type: ignore[attr-defined]
            source = registry.get(file_id)
            if not source or source["kind"] != "image":
                raise MediaError("آپ‌اسکیل به تصویر نیاز دارد.")
            output = new_output_path("simorgh-upscaled", ".png")
            self.log(job_id, f"ابزار image.upscale: بزرگ‌نمایی {scale}× با Lanczos")
            result = upscale_image(Path(source["path"]), output, scale=scale)
            image = registry.add(output, name=output.name, kind="image", source="image-upscale")
            return {
                "primary": image,
                "artifacts": [image],
                "summary": f"تصویر به {result['width']}×{result['height']} رسید",
                "upscale": result,
            }

        return worker

    def run_srt_export(self, text: str, duration: float) -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            registry: FileRegistry = self.registry  # type: ignore[attr-defined]
            cues = cues_from_text(text, max(1.0, min(duration, 600)))
            if not cues:
                raise MediaError("برای ساخت SRT متن معتبر لازم است.")
            output = new_output_path("simorgh-subtitles", ".srt")
            self.log(job_id, f"ابزار caption.srt: زمان‌بندی {len(cues)} زیرنویس")
            write_srt(output, cues)
            subtitle = registry.add(output, name=output.name, kind="subtitle", source="caption-srt")
            return {
                "primary": subtitle,
                "artifacts": [subtitle],
                "summary": f"فایل SRT با {len(cues)} زیرنویس ساخته شد",
                "cues": [{"start": cue.start, "end": cue.end, "text": cue.text} for cue in cues],
            }

        return worker

    def run_brand_kit(self, request: dict) -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            registry: FileRegistry = self.registry  # type: ignore[attr-defined]
            name = str(request.get("name") or "Simorgh")[:60]
            slogan = str(request.get("slogan") or "")[:90]
            palette = str(request.get("palette") or "violet")
            symbol = str(request.get("symbol") or "spark")
            prefix = f"simorgh-brand-{uuid.uuid4().hex[:8]}"
            self.log(job_id, "ابزار brand.kit: طراحی هم‌زمان لوگو، پوستر و اینترو")
            logo_result = generate_logo(
                OUTPUT_DIR, name=name, slogan=slogan, palette=palette, symbol=symbol, prefix=prefix
            )
            artifacts = [
                registry.add(Path(logo_result["preview"]), name=f"{prefix}-preview.jpg", kind="image", source="brand-kit"),
                registry.add(Path(logo_result["lockup_png"]), name=f"{prefix}-lockup.png", kind="image", source="brand-kit"),
                registry.add(Path(logo_result["mark_png"]), name=f"{prefix}-mark.png", kind="image", source="brand-kit"),
                registry.add(Path(logo_result["svg"]), name=f"{prefix}.svg", kind="image", source="brand-kit"),
            ]
            poster_path = new_output_path(f"{prefix}-poster", ".png")
            generate_poster(
                poster_path,
                prompt=f"{name} {slogan}",
                aspect="4:5",
                palette=palette,
                style="geometric",
            )
            artifacts.append(registry.add(poster_path, name=poster_path.name, kind="image", source="brand-kit"))
            intro_path = new_output_path(f"{prefix}-intro", ".mp4")
            self.log(job_id, "ابزار google.search: پژوهش هویت برند برای اینترو")
            research = research_video(
                f"معرفی برند {name} {slogan}",
                subject=name,
                headline=name,
                status=self._status_callback(job_id),
                max_images=2,
            )
            research["motion_mode"] = True
            research["subtitle"] = slogan
            intro = create_directed_video(
                intro_path,
                prompt=f"معرفی برند {name}",
                headline=name,
                subtitle=slogan,
                subject=name,
                aspect="16:9",
                total_duration=6,
                sound=True,
                research=research,
                seed=int(hashlib.sha256(name.encode("utf-8")).hexdigest()[:8], 16),
                progress=self._progress(job_id, 0.55, 0.95),
            )
            video = registry.add(intro_path, name=intro_path.name, kind="video", source="brand-kit")
            artifacts.append(video)
            return {
                "primary": video,
                "artifacts": artifacts,
                "brand": {"name": name, "slogan": slogan, "palette": palette, "symbol": symbol},
                "summary": f"کیت برند «{name}» شامل لوگو، پوستر و اینترو ساخته شد",
                "media": intro.get("media"),
            }

        return worker

    def run_social_pack(self, file_id: str) -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            registry: FileRegistry = self.registry  # type: ignore[attr-defined]
            source = registry.get(file_id)
            if not source or source["kind"] not in {"video", "image"}:
                raise MediaError("خروجی شبکه‌های اجتماعی به ویدیو یا تصویر نیاز دارد.")
            artifacts = []
            for index, aspect in enumerate(("16:9", "9:16", "1:1", "4:5")):
                self.log(job_id, f"ابزار social.pack: ساخت نسخهٔ {aspect}")
                output = new_output_path(f"simorgh-social-{aspect.replace(':', 'x')}", ".mp4")
                if source["kind"] == "image":
                    temp = TMP_DIR / f"{job_id}-social-{index}.mp4"
                    image_to_video(Path(source["path"]), temp, duration=5, aspect=aspect)
                    edit_video(temp, output, {"aspect": aspect})
                else:
                    edit_video(Path(source["path"]), output, {"aspect": aspect})
                artifacts.append(registry.add(output, name=output.name, kind="video", source="social-pack"))
            return {
                "primary": artifacts[1] if len(artifacts) > 1 else artifacts[0],
                "artifacts": artifacts,
                "summary": "چهار نسخهٔ 16:9، 9:16، 1:1 و 4:5 ساخته شد",
            }

        return worker

    def run_project_bundle(self, file_ids: list[str]) -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            registry: FileRegistry = self.registry  # type: ignore[attr-defined]
            records = []
            for file_id in file_ids[:30]:
                record = registry.get(file_id)
                if record:
                    records.append(record)
            if not records:
                raise MediaError("برای بسته‌بندی، فایلی پیدا نشد.")
            output = new_output_path("simorgh-project", ".zip")
            manifest = {
                "created_at": utc_now(),
                "files": [
                    {key: value for key, value in registry.public(record).items() if key != "media"}
                    for record in records
                ],
            }
            with ZipFile(output, "w", compression=ZIP_DEFLATED) as archive:
                archive.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
                for record in records:
                    path = Path(record["path"])
                    archive.write(path, arcname=f"media/{path.name}")
            bundle = registry.add(output, name=output.name, kind="archive", source="project-bundle")
            return {
                "primary": bundle,
                "artifacts": [bundle],
                "summary": f"بستهٔ ZIP شامل {len(records)} فایل ساخته شد",
                "manifest": manifest,
            }

        return worker

    def run_agent_workflow(
        self,
        tasks: list[dict],
        file_id: str | None = None,
        subtitle_file_id: str | None = None,
    ) -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            sections: list[dict] = []
            all_artifacts: list[dict] = []
            research_context = ""
            current_file_id = file_id
            for index, task in enumerate(tasks):
                intent = task.get("intent")
                self.log(job_id, f"مرحلهٔ {index + 1} از {len(tasks)}: {intent}")
                result: dict = {}
                if intent == "media_search":
                    media_request = task.get("media") or {}
                    result = self.run_media_search(
                        str(media_request.get("query") or ""),
                        str(media_request.get("type") or "image"),
                    )(job_id)
                    sections.append({"kind": "media", "title": "رسانه‌های مرتبط", **result})
                elif intent == "web_search":
                    result = self.run_search(str((task.get("search") or {}).get("query") or ""), "web")(job_id)
                    titles = [str(item.get("title") or "") for item in result.get("results", [])[:4]]
                    snippets = [str(item.get("snippet") or "") for item in result.get("results", [])[:3]]
                    research_context = " | ".join([*titles, *snippets])[:1600]
                    sections.append({"kind": "search", "title": "جست‌وجو", **result})
                elif intent == "music_search":
                    result = self.run_search(str((task.get("music") or {}).get("query") or ""), "music")(job_id)
                    sections.append({"kind": "search", "title": "جست‌وجوی موسیقی", **result})
                elif intent == "logo_generate":
                    result = self.run_logo_generation(dict(task.get("logo") or {}))(job_id)
                    sections.append({"kind": "logo", "title": "طراحی لوگو", **result})
                elif intent == "image_generate":
                    result = self.run_image_generation(dict(task.get("image") or {}))(job_id)
                    sections.append({"kind": "image", "title": "تولید تصویر", **result})
                elif intent == "direct_video":
                    options = dict(task.get("director") or {})
                    if (options.get("music") or {}).get("use_attached") and file_id:
                        options["music_file_id"] = file_id
                    result = self.run_directed_video(options)(job_id)
                    sections.append({"kind": "director", "title": "ساخت ویدیو", **result})
                elif intent == "create_motion":
                    result = self.run_motion(dict(task.get("motion") or {}))(job_id)
                    sections.append({"kind": "motion", "title": "موشن‌گرافیک", **result})
                elif intent == "edit_media":
                    if not current_file_id:
                        raise MediaError("برای بخش ویرایش، فایل ورودی لازم است.")
                    result = self.run_media_plan(current_file_id, task, subtitle_file_id)(job_id)
                    sections.append({"kind": "edit", "title": "ویرایش ویدیو", **result})
                elif intent == "music_generate":
                    music = task.get("music") or {}
                    result = self.run_music_generation(
                        str(music.get("mood") or "energy"),
                        float(music.get("duration") or 30),
                    )(job_id)
                    sections.append({"kind": "music", "title": "ساخت موسیقی", **result})
                elif intent == "music_add":
                    music = task.get("music") or {}
                    if not current_file_id:
                        video = next(
                            (item for section in reversed(sections) for item in section.get("artifacts", []) if item.get("kind") == "video"),
                            None,
                        )
                        current_file_id = video.get("id") if video else None
                    if not current_file_id:
                        raise MediaError("برای افزودن موسیقی، ویدیویی پیدا نشد.")
                    result = self.run_music_add(current_file_id, str(music.get("query") or ""))(job_id)
                    sections.append({"kind": "music", "title": "میکس موسیقی", **result})
                elif intent == "listen_audio":
                    if not current_file_id:
                        raise MediaError("برای گوش‌دادن، یک فایل صوتی یا ویدیویی لازم است.")
                    result = self.run_audio_analysis(current_file_id)(job_id)
                    sections.append({"kind": "listen", "title": "تحلیل صدا", **result})
                elif intent == "github_import":
                    result = self.run_github_import(str(task.get("url") or ""))(job_id)
                    sections.append({"kind": "github", "title": "بررسی GitHub", **result})
                else:
                    raise MediaError(f"ابزار '{intent}' برای اجرای خودکار شناخته نشده است.")

                section_artifacts = result.get("artifacts") or []
                for artifact in section_artifacts:
                    if not any(item.get("id") == artifact.get("id") for item in all_artifacts):
                        all_artifacts.append(artifact)
                primary = result.get("primary")
                if primary and primary.get("kind") == "video":
                    current_file_id = primary.get("id")
            if not sections:
                raise MediaError("هیچ کاری برای اجرا پیدا نشد.")
            primary = next(
                (section.get("primary") for section in reversed(sections) if (section.get("primary") or {}).get("kind") == "video"),
                None,
            )
            primary = primary or next(
                (section.get("primary") for section in reversed(sections) if section.get("primary")),
                all_artifacts[0] if all_artifacts else None,
            )
            return {
                "primary": primary,
                "artifacts": all_artifacts,
                "sections": sections,
                "summary": f"{len(sections)} بخش انجام شد و {len(all_artifacts)} خروجی ساخته شد",
            }

        return worker

    def run_motion(self, motion: dict) -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            registry: FileRegistry = self.registry  # type: ignore[attr-defined]
            output = new_output_path("simorgh-motion", ".mp4")
            title = str(motion.get("title") or "سیمرغ")[:120]
            subtitle = str(motion.get("subtitle") or "")[:180]
            aspect = str(motion.get("aspect") or "16:9")
            duration = float(motion.get("duration") or 4)
            sound = bool(motion.get("sound", True))
            self.log(job_id, "ابزار google.search: تلاش برای جست‌وجوی موضوع و منابع بصری پیش از طراحی")
            research = research_video(
                f"موشن گرافیک {title} {subtitle}",
                subject=title,
                headline=title,
                status=self._status_callback(job_id),
                max_images=3,
            )
            research["motion_mode"] = True
            research["subtitle"] = subtitle
            self.log(
                job_id,
                f"ابزار motion.render: طراحی تایپوگرافی و حرکت اختصاصی با "
                f"{len(research.get('facts') or [])} یافته و {len(research.get('images') or [])} تصویر مرجع",
            )
            direction_key = f"motion|{title}|{subtitle}|{aspect}"
            seed = int(hashlib.sha256(direction_key.encode("utf-8")).hexdigest()[:8], 16)
            result = create_directed_video(
                output,
                prompt=f"موشن گرافیک {title}",
                headline=title,
                subtitle=subtitle,
                subject=title,
                aspect=aspect,
                total_duration=duration,
                sound=sound,
                research=research,
                seed=seed,
                progress=self._progress(job_id, 0.10, 0.95),
            )
            video = registry.add(output, name=output.name, kind="video", source="motion")
            artifacts = [video]
            poster_path = Path(result["poster"])
            if poster_path.exists():
                artifacts.append(registry.add(poster_path, name=poster_path.name, kind="image", source="motion"))
            return {
                "primary": video,
                "artifacts": artifacts,
                "research": {
                    **{key: value for key, value in research.items() if key not in {"images", "headline"}},
                    "images": [
                        {
                            **{key: value for key, value in item.items() if key not in {"path", "source_url"}},
                            "source_url": item.get("source_url") or item.get("page_url"),
                        }
                        for item in research.get("images") or []
                    ],
                },
                "summary": (
                    f"موشن اختصاصی {result['duration']:g} ثانیه‌ای با تایپوگرافی متحرک"
                    + (f"؛ سبک {result.get('visual_system')}" if result.get("visual_system") else "")
                ),
            }

        worker.registry = self.registry  # type: ignore[attr-defined]
        return worker

    def run_directed_video(self, request: dict) -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            registry: FileRegistry = self.registry  # type: ignore[attr-defined]
            output = new_output_path("simorgh-directed", ".mp4")
            prompt = str(request.get("prompt") or "")
            self.log(job_id, "ابزار google.search: جست‌وجوی Google برای موضوع، منابع متنی، تصویر و ویدیو")
            research = research_video(
                prompt,
                subject=request.get("subject"),
                headline=request.get("headline"),
                status=self._status_callback(job_id),
            )
            self.log(
                job_id,
                f"ابزار research.assets: {len(research.get('facts') or [])} یافته و "
                f"{len(research.get('images') or [])} تصویر و {len(research.get('reference_videos') or [])} ویدیوی مرجع "
                f"از {research.get('provider') or 'منابع'}"
                + (
                    ""
                    if research.get("google_configured") or research.get("google_direct_results")
                    else "؛ Google مستقیم در دسترس نبود"
                ),
            )
            for fact in (research.get("facts") or [])[:2]:
                self.log(job_id, f"یافته: {fact}")
            direction_key = f"{request.get('subject') or ''}|{prompt}|{request.get('headline') or ''}"
            direction_seed = int(hashlib.sha256(direction_key.encode("utf-8")).hexdigest()[:8], 16)
            music_request = dict(request.get("music") or {})
            music_source = None
            music_source_label = None
            music_file_id = request.get("music_file_id")
            if music_file_id:
                source_record = registry.get(str(music_file_id))
                if source_record and source_record.get("kind") in {"audio", "video"}:
                    music_source = str(source_record["path"])
                    music_source_label = source_record.get("name")
            if not music_source and music_request.get("query"):
                self.log(job_id, "ابزار music.search: جست‌وجوی منبع موسیقی و بازهٔ درخواستی")
                music_search = search_music(
                    str(music_request.get("query") or ""),
                    self._music_catalog(),
                    registry.records("audio"),
                )
                chosen = next(
                    (item for item in music_search.get("results", []) if item.get("path") and Path(item["path"]).is_file()),
                    None,
                )
                if chosen:
                    music_source = str(chosen["path"])
                    music_source_label = str(chosen.get("title") or chosen.get("name") or "")
                else:
                    remote = next(
                        (item for item in music_search.get("results", []) if item.get("audio_url")),
                        None,
                    )
                    if remote:
                        try:
                            candidate = TMP_DIR / f"{job_id}-music-source.mp3"
                            music_source = str(download_audio(remote["audio_url"], candidate))
                            music_source_label = str(remote.get("title") or "online music")
                        except Exception:
                            music_source = None
                if music_source:
                    self.log(
                        job_id,
                        f"منبع موسیقی انتخاب شد: {music_source_label or 'Simorgh library'}"
                        + (
                            f"؛ بازهٔ {music_request.get('start')} تا {music_request.get('end')} ثانیه"
                            if music_request.get("excerpt")
                            else ""
                        ),
                    )
            directed = {
                **request,
                "research": research,
                "seed": direction_seed,
                "music_source": music_source,
                "music_start": music_request.get("start"),
                "music_end": music_request.get("end"),
                "music_query": music_request.get("query") or prompt,
            }
            directed.pop("music", None)
            directed.pop("music_file_id", None)
            self.log(job_id, "ابزار director.storyboard: طراحی روایت، ترکیب‌بندی و ریتم اختصاصی بر اساس یافته‌ها")
            result = create_directed_video(
                output,
                progress=self._progress(job_id, 0.10, 0.95),
                **directed,
            )
            video = registry.add(output, name=output.name, kind="video", source="director")
            artifacts = [video]
            poster_path = Path(result["poster"])
            if poster_path.exists():
                artifacts.append(registry.add(poster_path, name=poster_path.name, kind="image", source="director"))
            public_images = []
            for item in research.get("images") or []:
                public_image = {
                    key: value
                    for key, value in item.items()
                    if key not in {"path", "source_url"}
                }
                image_path = Path(str(item.get("path") or ""))
                if image_path.is_file():
                    record = registry.add(
                        image_path,
                        name=image_path.name,
                        kind="image",
                        source=str(item.get("source") or "research-reference"),
                    )
                    public_image["url"] = record["url"]
                    public_image["file_id"] = record["id"]
                public_image["source_url"] = item.get("source_url") or item.get("page_url")
                public_images.append(public_image)
            public_reference_videos = []
            stock_video_artifacts = []
            for item in research.get("reference_videos") or []:
                public_video = {key: value for key, value in item.items() if key != "local_path"}
                local_path = Path(str(item.get("local_path") or ""))
                if local_path.is_file():
                    record = registry.add(
                        local_path,
                        name=local_path.name,
                        kind="video",
                        source=str(item.get("source") or "stock-video"),
                    )
                    public_video["url"] = record["url"]
                    public_video["file_id"] = record["id"]
                    public_video["download_url"] = record["url"]
                    stock_video_artifacts.append(record)
                public_reference_videos.append(public_video)
            if stock_video_artifacts:
                artifacts.extend(stock_video_artifacts)
            public_research = {
                **{key: value for key, value in research.items() if key not in {"images", "headline", "video_assets", "reference_videos"}},
                "images": public_images,
                "reference_videos": public_reference_videos,
            }
            return {
                "primary": video,
                "artifacts": artifacts,
                "storyboard": result["scenes"],
                "scene_count": result["scene_count"],
                "visual_system": result.get("visual_system"),
                "design_id": result.get("design_id"),
                "art_direction": (result["scenes"][0].get("visual_system") if result.get("scenes") else None),
                "research": public_research,
                "music": result.get("music"),
                "summary": (
                    f"ویدیوی {result['scene_count']} صحنه‌ای، {result['duration']:g} ثانیه"
                    + (f" با سبک {result.get('visual_system')}" if result.get("visual_system") else "")
                    + f"؛ {len(research.get('facts') or [])} یافته و {len(research.get('images') or [])} تصویر مرجع"
                    + (
                        f"؛ موسیقی از {result['music'].get('source')}"
                        if (result.get("music") or {}).get("source")
                        else ""
                    )
                ),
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

    def run_agent_bridge(
        self,
        message: str,
        file_id: str | None = None,
        subtitle_file_id: str | None = None,
        display_mode: str = "technical",
    ) -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            from .agent_bridge import bridge

            request = bridge.create(
                message,
                file_id=file_id,
                subtitle_file_id=subtitle_file_id,
                display_mode=display_mode,
            )
            self.activity(
                job_id,
                type="upload",
                title="ثبت درخواست در Agent Bridge",
                message="دستور برای اجرای واقعی به Agent متصل تحویل شد.",
                status="completed",
            )
            self.update(
                job_id,
                progress=0.08,
                message="درخواست به Agent متصل رسید؛ در حال خواندن و پاسخ…",
            )
            self.log(job_id, f"پل Agent: درخواست {request['id']} برای Agent ارسال شد")
            deadline = time.monotonic() + 1800.0
            last_progress = ""
            while time.monotonic() < deadline:
                current = bridge.get(request["id"])
                if current:
                    self._sync_external_activities(job_id, current)
                    progress_message = str(current.get("progress_message") or "").strip()
                    if progress_message and progress_message != last_progress:
                        last_progress = progress_message
                        changes = {"message": progress_message}
                        if isinstance(current.get("progress"), (int, float)):
                            changes["progress"] = max(0.02, min(0.99, float(current["progress"])))
                        self.update(job_id, **changes)
                        self.log(job_id, progress_message)
                if current and current.get("status") == "completed":
                    self._sync_external_activities(job_id, current)
                    response = current.get("response") or {}
                    answer = str(response.get("answer") or "").strip()
                    extra = response.get("result") or {}
                    self.log(job_id, "پاسخ Agent دریافت شد و به همان گفت‌وگو برگشت")
                    return {
                        **extra,
                        "answer": answer,
                        "summary": str(extra.get("summary") or "").strip(),
                        "activities": self._merge_activity_lists(
                            extra.get("activities"),
                            current.get("activities"),
                        ),
                        "bridge": {
                            "request_id": request["id"],
                            "agent": "سیمرغ · Agent متصل",
                            "status": "answered",
                        },
                    }
                time.sleep(0.45)
            raise MediaError("Agent در این بازه پاسخ نداد. اتصال Agent را بررسی کن و دوباره تلاش کن.")

        return worker

    def run_media_search(self, query: str, media_type: str = "image") -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            from .stock_media import provider_status, search_stock_media

            query_text = clean_text(query)[:180]
            requested = media_type if media_type in {"image", "video", "all"} else "image"
            activity_id = uuid.uuid4().hex[:16]
            self.activity(
                job_id,
                activity_id=activity_id,
                type="search",
                title="جست‌وجوی رسانه",
                message=f"جست‌وجوی {requested} برای «{query_text}»",
                query=query_text,
                status="running",
            )
            self.log(job_id, f"ابزار media.search: جست‌وجوی {requested} برای «{query_text}»")
            payloads = []
            if requested in {"image", "all"}:
                payloads.append(search_stock_media(query_text, "image", 10))
            if requested in {"video", "all"}:
                payloads.append(search_stock_media(query_text, "video", 8))
            results = []
            seen = set()
            for payload in payloads:
                for item in payload.get("results") or []:
                    key = str(item.get("download_url") or item.get("url") or item.get("id"))
                    if key in seen:
                        continue
                    seen.add(key)
                    results.append(item)
            errors = [error for payload in payloads for error in (payload.get("errors") or [])]
            providers = [str(payload.get("provider") or "") for payload in payloads if payload.get("provider")]
            status = provider_status()
            summary = (
                f"ابزار media.search: {len(results)} نتیجهٔ مرتبط"
                + (f" از {', '.join(dict.fromkeys(providers))}" if providers else "؛ نتیجهٔ مرتبطی پیدا نشد")
                + (f"؛ خطا: {', '.join(errors[:2])}" if errors else "")
            )
            self.log(job_id, summary)
            self.activity(
                job_id,
                activity_id=activity_id,
                status="completed" if not errors else "failed",
                output=summary,
            )
            return {
                "results": results,
                "media_type": requested,
                "query": query_text,
                "provider": ", ".join(dict.fromkeys(providers)) or "none",
                "providers": providers,
                "errors": errors,
                "status": status,
                "summary": (
                    f"{len(results)} نتیجهٔ مرتبط {('تصویر و ویدیو' if requested == 'all' else 'ویدیو' if requested == 'video' else 'تصویر')} "
                    f"برای «{query_text}»"
                    if results
                    else f"نتیجهٔ مرتبطی برای «{query_text}» پیدا نشد؛ هیچ تصویر پیش‌فرضی جایگزین نشد."
                ),
            }

        return worker

    def run_media_download(
        self,
        url: str,
        media_type: str = "image",
        title: str = "",
    ) -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            from .stock_media import download_remote_media, resolve_download

            registry: FileRegistry = self.registry  # type: ignore[attr-defined]
            kind = "video" if media_type == "video" else "image"
            activity_id = uuid.uuid4().hex[:16]
            self.activity(
                job_id,
                activity_id=activity_id,
                type="view",
                title="دریافت رسانه از منبع",
                message=f"دریافت {kind} از منبع انتخاب‌شده",
                url=url,
                status="running",
            )
            self.log(job_id, f"ابزار media.download: دریافت {kind} از منبع انتخاب‌شده")
            try:
                resolved = resolve_download({"url": url, "download_url": url, "needs_resolution": False})
                path = download_remote_media(
                    str(resolved.get("download_url") or resolved.get("url") or url),
                    media_type=kind,
                )
            except Exception as exc:
                self.activity(job_id, activity_id=activity_id, status="failed", output=str(exc)[:1200])
                raise
            name = Path(title or path.name).name
            suffix = path.suffix.lower()
            if suffix and not name.lower().endswith(suffix):
                name = f"{name}{suffix}"
            record = registry.add(path, name=name[:160], kind=kind, source="media-download")
            self.activity(
                job_id,
                activity_id=activity_id,
                status="completed",
                path=record["name"],
                output=f"{record['size_bytes']} بایت دریافت و بررسی شد.",
            )
            self.log(job_id, f"دانلود کامل شد: {record['name']} ({record['size_bytes']} بایت)")
            return {
                "primary": record,
                "artifacts": [record],
                "summary": f"رسانه دانلود شد: {record['name']}",
                "source_url": url,
            }

        return worker

    def run_search(self, query: str, search_type: str = "web") -> Callable[[str], dict]:
        def worker(job_id: str) -> dict:
            query_text = clean_text(query)[:300]
            activity_id = uuid.uuid4().hex[:16]
            self.activity(
                job_id,
                activity_id=activity_id,
                type="search",
                title="جست‌وجوی وب" if search_type != "music" else "جست‌وجوی موسیقی",
                message=f"جست‌وجوی «{query_text}»",
                query=query_text,
                status="running",
            )
            self.log(job_id, f"ابزار search.{search_type}: {query}")
            try:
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
            except Exception as exc:
                self.activity(job_id, activity_id=activity_id, status="failed", output=str(exc)[:1200])
                raise
            count = len(result.get("results", []))
            result["summary"] = f"{count} نتیجه از {result.get('provider', 'local')} پیدا شد"
            self.activity(
                job_id,
                activity_id=activity_id,
                status="completed",
                output=result["summary"],
            )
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
                chosen = {**generated, "source": "Simorgh Original", "license": "original-generated"}
                self.log(job_id, f"موسیقی اورجینال {chosen.get('title')} با حال‌وهوای {mood} ساخته شد")
            output = new_output_path("simorgh-scored", ".mp4")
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
            if chosen and chosen.get("source") == "Simorgh Original" and music_path.exists() and music_path.parent == TMP_DIR:
                artifacts.append(registry.add(music_path, name=music_path.name, kind="audio", source="music"))
            return {
                "primary": video,
                "artifacts": artifacts,
                "music": {key: value for key, value in (chosen or {}).items() if key != "path"},
                "search_results": search.get("results", [])[:5],
                "summary": f"موسیقی «{(chosen or {}).get('title', 'Simorgh')}» به ویدیو اضافه شد",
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
            output = new_output_path("simorgh-scored", ".mp4")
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
            waveform_path = new_output_path("simorgh-waveform", ".png")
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
            prompt = str(request.get("prompt") or "Simorgh")
            count = max(1, min(3, int(request.get("count") or 2)))
            artifacts = []
            for index in range(count):
                output = new_output_path("simorgh-image", ".png")
                activity_id = uuid.uuid4().hex[:16]
                self.activity(
                    job_id,
                    activity_id=activity_id,
                    type="image",
                    title="رندر تصویر",
                    message=f"واریانت {index + 1} از {count}",
                    path=output.name,
                    status="running",
                )
                self.log(job_id, f"ابزار image.generate: واریانت {index + 1} از {count}")
                try:
                    generate_poster(
                        output,
                        prompt=prompt,
                        aspect=str(request.get("aspect") or "16:9"),
                        palette=str(request.get("palette") or "violet"),
                        style=str(request.get("style") or "neon"),
                        seed=_seed_for(prompt) + index * 7919,
                    )
                except Exception as exc:
                    self.activity(job_id, activity_id=activity_id, status="failed", output=str(exc)[:1200])
                    raise
                artifact = registry.add(output, name=output.name, kind="image", source="image-gen")
                self.activity(
                    job_id,
                    activity_id=activity_id,
                    status="completed",
                    path=artifact["name"],
                    output=f"تصویر {artifact.get('media', {}).get('width', 0)}×{artifact.get('media', {}).get('height', 0)} ساخته شد.",
                )
                artifacts.append(artifact)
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
            prefix = f"simorgh-logo-{uuid.uuid4().hex[:8]}"
            activity_id = uuid.uuid4().hex[:16]
            self.activity(
                job_id,
                activity_id=activity_id,
                type="image",
                title="طراحی لوگو",
                message="طراحی نشان، SVG و قفل‌بندی لوگو",
                status="running",
            )
            self.log(job_id, "ابزار logo.generate: طراحی نشان، SVG و قفل‌بندی لوگو")
            try:
                result = generate_logo(
                    OUTPUT_DIR,
                    name=str(request.get("name") or "Simorgh"),
                    slogan=str(request.get("slogan") or ""),
                    palette=str(request.get("palette") or "violet"),
                    symbol=str(request.get("symbol") or "spark"),
                    prefix=prefix,
                )
            except Exception as exc:
                self.activity(job_id, activity_id=activity_id, status="failed", output=str(exc)[:1200])
                raise
            self.activity(
                job_id,
                activity_id=activity_id,
                status="completed",
                output="فایل‌های SVG و PNG لوگو ساخته شدند.",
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
            output = MUSIC_DIR / f"simorgh-{mood}-{uuid.uuid4().hex[:6]}.wav"
            activity_id = uuid.uuid4().hex[:16]
            self.activity(
                job_id,
                activity_id=activity_id,
                type="audio",
                title="ساخت موسیقی اورجینال",
                message=f"حال‌وهوا: {mood} · مدت: {duration:g} ثانیه",
                path=output.name,
                status="running",
            )
            self.log(job_id, f"ابزار music.generate: ساخت موسیقی اورجینال {mood}")
            try:
                metadata = generate_music(output, mood=mood, duration=duration)
            except Exception as exc:
                self.activity(job_id, activity_id=activity_id, status="failed", output=str(exc)[:1200])
                raise
            audio = registry.add(output, name=output.name, kind="audio", source="music")
            self.activity(
                job_id,
                activity_id=activity_id,
                status="completed",
                path=audio["name"],
                output=f"فایل صوتی {audio['size_bytes']} بایتی ساخته شد.",
            )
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
            clone_command = ["git", "clone", "--depth", "1", "--filter=blob:limit=2m", "--", url, str(destination)]
            activity_id = uuid.uuid4().hex[:16]
            self.activity(
                job_id,
                activity_id=activity_id,
                type="code",
                title="دریافت مخزن GitHub",
                message="دستور git clone روی سرور اجرا می‌شود؛ هیچ کدی از مخزن اجرا نمی‌شود.",
                command=" ".join(clone_command),
                status="running",
            )
            self.log(job_id, "ابزار github.import: git clone --depth 1 (بدون اجرا)")
            try:
                result = subprocess.run(
                    clone_command,
                    capture_output=True,
                    text=True,
                    timeout=180,
                    check=False,
                )
            except subprocess.TimeoutExpired as exc:
                self.activity(
                    job_id,
                    activity_id=activity_id,
                    status="failed",
                    output="مهلت ۱۸۰ ثانیهٔ git clone تمام شد.",
                )
                raise MediaError("دریافت مخزن بیش از ۱۸۰ ثانیه طول کشید.") from exc
            if result.returncode != 0:
                self.activity(
                    job_id,
                    activity_id=activity_id,
                    status="failed",
                    output=(result.stderr or result.stdout)[-3000:],
                )
                raise MediaError("دریافت مخزن ناموفق بود:\n" + (result.stderr or result.stdout)[-1800:])
            self.activity(
                job_id,
                activity_id=activity_id,
                status="completed",
                output=(result.stderr or result.stdout)[-2000:] or "git clone با کد خروج ۰ تمام شد.",
            )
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
