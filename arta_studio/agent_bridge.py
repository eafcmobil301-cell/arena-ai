"""Local request bridge between ARTA's chat and the connected Arena agent.

The bridge is intentionally explicit: a heartbeat marks the agent online,
requests are claimed before they are answered, and every response is tied to
the original request.  When the agent goes away, ARTA can fall back to its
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
    ) -> dict:
        request_id = uuid.uuid4().hex[:16]
        item = {
            "id": request_id,
            "message": message[:4000],
            "file_id": file_id,
            "subtitle_file_id": subtitle_file_id,
            "status": "pending",
            "created_at": utc_now(),
            "claimed_at": None,
            "answered_at": None,
            "response": None,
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