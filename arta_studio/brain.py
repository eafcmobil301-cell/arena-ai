"""Optional LLM brain for research queries and creative direction.

The deterministic planner remains the safety boundary.  The model can suggest
subject wording, search queries, scene copy and visual direction, but it cannot
run shell commands, call arbitrary tools, or select a local file.
"""

from __future__ import annotations

import json
import os
import re
import urllib.request
from typing import Any


def _provider() -> dict | None:
    forced = str(os.environ.get("ARTA_LLM_PROVIDER") or "").strip().lower()
    openrouter = os.environ.get("OPENROUTER_API_KEY")
    openai = os.environ.get("OPENAI_API_KEY")
    gemini = os.environ.get("GEMINI_API_KEY")
    custom_base = str(os.environ.get("ARTA_LLM_BASE_URL") or "").strip()
    custom_key = os.environ.get("ARTA_LLM_API_KEY") or ""
    if forced == "openrouter" and not openrouter:
        return None
    if forced == "openai" and not openai:
        return None
    if forced == "gemini" and not gemini:
        return None
    if forced == "custom" and not custom_base:
        return None
    if (forced in {"", "openrouter"} and openrouter):
        return {
            "provider": "openrouter",
            "base_url": "https://openrouter.ai/api/v1",
            "key": openrouter,
            "model": os.environ.get("ARTA_LLM_MODEL") or "openai/gpt-4o-mini",
        }
    if (forced in {"", "openai"} and openai):
        return {
            "provider": "openai",
            "base_url": os.environ.get("OPENAI_BASE_URL") or "https://api.openai.com/v1",
            "key": openai,
            "model": os.environ.get("ARTA_LLM_MODEL") or "gpt-4o-mini",
        }
    if (forced in {"", "gemini"} and gemini):
        return {
            "provider": "gemini",
            "key": gemini,
            "model": os.environ.get("ARTA_LLM_MODEL") or "gemini-2.0-flash",
        }
    if (forced in {"", "custom"} and custom_base):
        return {
            "provider": "custom",
            "base_url": custom_base.rstrip("/"),
            "key": custom_key,
            "model": os.environ.get("ARTA_LLM_MODEL") or "gpt-4o-mini",
        }
    # GitHub Models was retired on 2026-07-30.  Do not report a repository
    # token as a working brain; use a current hosted or self-hosted endpoint.
    return None


def brain_status() -> dict:
    try:
        from .agent_bridge import bridge

        mode = str(os.environ.get("ARTA_BRIDGE_MODE", "off")).strip().lower()
        if mode in {"1", "on", "true", "yes", "force", "auto"} and bridge.is_online():
            return {
                "configured": True,
                "provider": "arena-agent-bridge",
                "model": "Arena Agent · live request bridge",
                "key_exposed": False,
            }
    except Exception:
        pass
    provider = _provider()
    if not provider:
        return {
            "configured": False,
            "provider": "local-deterministic",
            "note": "برای مغز مولّد، OPENROUTER_API_KEY یا OPENAI_API_KEY یا GEMINI_API_KEY یا ARTA_LLM_BASE_URL را تنظیم کن.",
        }
    return {
        "configured": True,
        "provider": provider["provider"],
        "model": provider["model"],
        "key_exposed": False,
    }


def _extract_json(text: str) -> dict:
    text = text.strip()
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.I | re.S).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", text, re.S)
        if not match:
            raise ValueError("پاسخ مغز JSON معتبر نبود")
        return json.loads(match.group(0))


def _chat(provider: dict, system: str, user: str, *, timeout: int = 22) -> str:
    body = json.dumps(
        {
            "model": provider["model"],
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            "temperature": 0.35,
            "max_tokens": 1600,
            "response_format": {"type": "json_object"},
        },
        ensure_ascii=False,
    ).encode("utf-8")
    if provider["provider"] == "gemini":
        url = (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            + urllib.parse.quote(str(provider["model"]), safe="")
            + ":generateContent?key="
            + urllib.parse.quote(str(provider["key"]), safe="")
        )
        request = urllib.request.Request(
            url,
            data=json.dumps(
                {
                    "systemInstruction": {"parts": [{"text": system}]},
                    "contents": [{"role": "user", "parts": [{"text": user}]}],
                    "generationConfig": {
                        "temperature": 0.35,
                        "maxOutputTokens": 1800,
                        "responseMimeType": "application/json",
                    },
                },
                ensure_ascii=False,
            ).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
    else:
        request = urllib.request.Request(
            str(provider["base_url"]).rstrip("/") + "/chat/completions",
            data=body,
            headers={
                "Content-Type": "application/json",
                "Accept": "application/json",
                **({"Authorization": f"Bearer {provider['key']}"} if provider.get("key") else {}),
            },
            method="POST",
        )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        payload = json.loads(response.read(1_500_000).decode("utf-8", errors="replace"))
    if provider["provider"] == "gemini":
        candidates = payload.get("candidates") or []
        parts = (((candidates[0] if candidates else {}).get("content") or {}).get("parts") or [])
        return "".join(str(part.get("text") or "") for part in parts)
    choices = payload.get("choices") or []
    return str(((choices[0] if choices else {}).get("message") or {}).get("content") or "")


def _clean(value: Any, limit: int) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()[:limit]


def creative_direction(prompt: str, *, language_hint: str = "fa") -> dict | None:
    """Ask the configured brain for a validated creative brief.

    Failure is non-fatal: Simorgh falls back to its deterministic director and
    exposes the provider failure in the job log rather than fabricating success.
    """
    provider = _provider()
    if not provider:
        return None
    system = (
        "You are Simorgh's research and creative director. Return one JSON object only. "
        "Understand Persian and English. Do not invent facts. Use concise factual "
        "scene copy, English visual search queries for stock media, and a distinct "
        "visual direction for the subject. Never request code execution."
    )
    user = (
        "Create a plan for this video request.\n"
        f"Request: {prompt[:1800]}\n"
        "JSON schema: {\"subject\": string, \"title\": string, "
        "\"aspect\": \"16:9\"|\"9:16\"|\"1:1\"|\"4:5\", "
        "\"art_direction\": string, \"music_mood\": \"energy\"|\"calm\"|\"epic\"|\"ambient\", "
        "\"visual_queries\": [English stock-media search phrases], "
        "\"scenes\": [{\"title\": string, \"text\": string, \"visual_query\": string, \"duration\": number}]}. "
        "Use 4 to 7 scenes, durations 2.2 to 5.5 seconds. If the subject is an app "
        "or how-to, describe real steps without claiming to have tested them."
    )
    try:
        raw = _chat(provider, system, user)
        payload = _extract_json(raw)
    except Exception as exc:
        return {"provider": provider["provider"], "model": provider["model"], "error": type(exc).__name__}
    subject = _clean(payload.get("subject"), 100)
    title = _clean(payload.get("title"), 90) or subject
    aspect = str(payload.get("aspect") or "16:9")
    if aspect not in {"16:9", "9:16", "1:1", "4:5"}:
        aspect = "16:9"
    mood = str(payload.get("music_mood") or "calm")
    if mood not in {"energy", "calm", "epic", "ambient"}:
        mood = "calm"
    queries = [
        _clean(value, 160)
        for value in (payload.get("visual_queries") or [])[:6]
        if _clean(value, 160)
    ]
    scenes = []
    for item in (payload.get("scenes") or [])[:7]:
        if not isinstance(item, dict):
            continue
        scene_title = _clean(item.get("title"), 90)
        scene_text = _clean(item.get("text"), 260)
        if not scene_title or not scene_text:
            continue
        try:
            duration = max(2.0, min(6.0, float(item.get("duration") or 3.2)))
        except (TypeError, ValueError):
            duration = 3.2
        scenes.append(
            {
                "title": scene_title,
                "text": scene_text,
                "visual_query": _clean(item.get("visual_query"), 160),
                "duration": duration,
            }
        )
    return {
        "provider": provider["provider"],
        "model": provider["model"],
        "subject": subject,
        "title": title,
        "aspect": aspect,
        "art_direction": _clean(payload.get("art_direction"), 220),
        "music_mood": mood,
        "visual_queries": queries,
        "scenes": scenes,
    }