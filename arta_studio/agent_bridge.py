"""Local request bridge between Simorgh's chat and the connected Arena agent.

The bridge is intentionally explicit: a heartbeat marks the agent online,
requests are claimed before they are answered, and every response is tied to
the original request.  When the agent goes away, Simorgh can fall back to its
normal local planner instead of leaving the user waiting.
"""

from __future__ import annotations

import hmac
import json
import secrets
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path

from .config import DATA_DIR


def utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


class AgentBridge:
    def __init__(self) -> None:
        self.directory = DATA_DIR / "bridge"
        self.directory.mkdir(parents=True, exist_ok=True)
        self.path = self.directory / "state.json"
        self.token_path = self.directory / "agent-key"
        self.lock = threading.RLock()
        if not self.path.exists():
            self._write({"last_heartbeat": None, "requests": {}})
        if not self.token_path.exists():
            self.token_path.write_text(secrets.token_urlsafe(32), encoding="utf-8")
            self.token_path.chmod(0o600)

    def _read(self) -> dict:
        try:
            payload = json.loads(self.path.read_text(encoding="utf-8"))
            if not isinstance(payload.get("requests"), dict):
                payload["requests"] = {}
            return payload
        except (OSError, json.JSONDecodeError):
            return {"last_heartbeat": None, "requests": {}}

    def _write(self, payload: dict) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temp = self.path.with_suffix(".tmp")
        temp.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        temp.replace(self.path)

    def valid_key(self, candidate: str | None) -> bool:
        try:
            expected = self.token_path.read_text(encoding="utf-8").strip()
        except OSError:
            return False
        return bool(candidate and expected) and hmac.compare_digest(str(candidate), expected)

    def heartbeat(self) -> dict:
        with self.lock:
            payload = self._read()
            payload["last_heartbeat"] = utc_now()
            self._write(payload)
            return {"online": True, "at": payload["last_heartbeat"]}

    def is_online(self, ttl_seconds: int = 20) -> bool:
        with self.lock:
            stamp = self._read().get("last_heartbeat")
        if not stamp:
            return False
        try:
            then = datetime.fromisoformat(str(stamp))
            if then.tzinfo is None:
                then = then.replace(tzinfo=timezone.utc)
            return (datetime.now(timezone.utc) - then).total_seconds() <= ttl_seconds
        except (TypeError, ValueError):
            return False

    def create(
        self,
        message: str,
        *,
        file_id: str | None = None,
        subtitle_file_id: str | None = None,
        display_mode: str = "technical",
    ) -> dict:
        request_id = uuid.uuid4().hex[:16]
        clean = display_mode == "clean"
        item = {
            "id": request_id,
            "message": message[:4000],
            "file_id": file_id,
            "subtitle_file_id": subtitle_file_id,
            "display_mode": "clean" if clean else "technical",
            "status": "pending",
            "created_at": utc_now(),
            "claimed_at": None,
            "answered_at": None,
            "response": None,
            "execution_contract": (
                "Use real tools only. Report each actual high-level stage to "
                f"/api/agent-bridge/requests/{request_id}/progress with "
                "activity={id,type,status,title,message}; reuse the same activity id "
                "for running/completed updates. Do not report source code, shell "
                "commands, local paths, or raw terminal output in user-facing "
                "activities. Keep the final answer short and user-facing; do not "
                "include code or implementation details unless the user explicitly "
                "asked for code. Never invent thinking, progress, sources, files, "
                "or results. Deliver final files in result.primary/result.artifacts."
                if clean else
                "Use real tools only. Report each actual operation to "
                f"/api/agent-bridge/requests/{request_id}/progress with "
                "activity={id,type,status,title,message,code|command,query,url,path,output}. "
                "Reuse the same activity id for running/completed updates. "
                "Never invent thinking, progress, sources, files, or results."
            ),
        }
        with self.lock:
            payload = self._read()
            payload["requests"][request_id] = item
            # Keep the queue small and never persist stale work forever.
            requests = payload["requests"]
            if len(requests) > 120:
                for old_id in sorted(requests, key=lambda key: requests[key].get("created_at", ""))[:-120]:
                    requests.pop(old_id, None)
            self._write(payload)
        return item

    def inbox(self) -> list[dict]:
        with self.lock:
            requests = list(self._read().get("requests", {}).values())
        pending = [item for item in requests if item.get("status") == "pending"]
        pending.sort(key=lambda item: item.get("created_at", ""))
        return pending

    def get(self, request_id: str) -> dict | None:
        with self.lock:
            item = self._read().get("requests", {}).get(request_id)
        return item

    def claim(self, request_id: str) -> dict:
        with self.lock:
            payload = self._read()
            item = payload["requests"].get(request_id)
            if not item:
                raise KeyError(request_id)
            if item.get("status") == "pending":
                item["status"] = "claimed"
                item["claimed_at"] = utc_now()
                self._write(payload)
            return item

    def respond(self, request_id: str, answer: str, result: dict | None = None) -> dict:
        answer = str(answer or "").strip()
        if not answer:
            raise ValueError("پاسخ نمی‌تواند خالی باشد")
        with self.lock:
            payload = self._read()
            item = payload["requests"].get(request_id)
            if not item:
                raise KeyError(request_id)
            item["status"] = "completed"
            item["answered_at"] = utc_now()
            item["response"] = {"answer": answer[:30000], "result": result or {}}
            self._write(payload)
            return item

    def record_progress(self, request_id: str, payload: dict) -> dict:
        """Store real operation updates sent by the connected Agent.

        Activities are merged by id so an operation can transition from
        running to completed without appearing twice.
        """
        with self.lock:
            state = self._read()
            item = state["requests"].get(request_id)
            if not item:
                raise KeyError(request_id)
            incoming = []
            raw = payload.get("activities")
            if isinstance(raw, list):
                incoming.extend(raw)
            activity = payload.get("activity")
            if isinstance(activity, dict):
                incoming.append(activity)
            elif isinstance(activity, str):
                incoming.append({"type": activity})
            if not incoming and any(payload.get(key) for key in ("code", "command", "query", "url", "path", "output")):
                incoming.append(payload)
            activities = item.get("activities") if isinstance(item.get("activities"), list) else []
            positions = {
                str(entry.get("id")): index
                for index, entry in enumerate(activities)
                if isinstance(entry, dict) and entry.get("id")
            }
            for candidate in incoming:
                if not isinstance(candidate, dict):
                    continue
                activity_id = str(candidate.get("id") or "").strip()
                if not activity_id:
                    activity_id = uuid.uuid4().hex[:16]
                record = {
                    "id": activity_id,
                    "at": utc_now(),
                    **{key: value for key, value in candidate.items() if key != "id"},
                }
                if activity_id in positions:
                    index = positions[activity_id]
                    activities[index] = {**activities[index], **record}
                else:
                    positions[activity_id] = len(activities)
                    activities.append(record)
            item["activities"] = activities[-120:]
            if isinstance(payload.get("progress"), (int, float)):
                item["progress"] = max(0.0, min(0.99, float(payload["progress"])))
            message = str(payload.get("message") or "").strip()
            if not message and incoming:
                latest = incoming[-1]
                message = str(latest.get("message") or latest.get("title") or "").strip()
            if message:
                item["progress_message"] = message[:500]
            stage = str(payload.get("stage") or "").strip()
            if stage:
                item["progress_stage"] = stage[:40]
            item["progress_updated_at"] = utc_now()
            state["requests"][request_id] = item
            self._write(state)
            return item

    def status(self) -> dict:
        with self.lock:
            payload = self._read()
            requests = list(payload.get("requests", {}).values())
        return {
            "online": self.is_online(),
            "last_heartbeat": payload.get("last_heartbeat"),
            "pending": sum(1 for item in requests if item.get("status") == "pending"),
            "claimed": sum(1 for item in requests if item.get("status") == "claimed"),
            "completed": sum(1 for item in requests if item.get("status") == "completed"),
        }


bridge = AgentBridge()