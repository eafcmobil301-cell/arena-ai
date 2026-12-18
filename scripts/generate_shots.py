#!/usr/bin/env python3
"""Generate real Text-to-Video clips via free public Hugging Face ZeroGPU Spaces.

No paid APIs or paid credits are ever used. Uses HF_TOKEN from environment only
if already configured (never printed, logged, or saved).
"""

from __future__ import annotations

import argparse
import inspect
import json
import os
import re
import shutil
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from common import (
    CLIPS_DIR,
    SHOTLIST_PATH,
    check_clip_has_motion,
    ensure_dirs,
    load_json,
    redact_secrets,
    save_json,
    sha256_file,
    utc_now_iso,
)

# Ordered list of free public ZeroGPU Text-to-Video Spaces (no paid API fallback!)
DEFAULT_SPACES: list[dict[str, Any]] = [
    {"id": "Lightricks/ltx-video-distilled", "preferred_api": "/text_to_video", "kind": "ltx_v1"},
    {"id": "Lightricks/ltx-2-distilled", "preferred_api": None, "kind": "generic_t2v"},
    {"id": "Lightricks/LTX-2-3", "preferred_api": None, "kind": "generic_t2v"},
    {"id": "zai-org/CogVideoX-2B-Space", "preferred_api": None, "kind": "generic_t2v"},
    {"id": "Wan-AI/Wan2.1", "preferred_api": "/t2v_generation_async", "kind": "generic_t2v"},
]

QUOTA_PATTERNS = [
    re.compile(r"exceeded\s+your\s+(free\s+)?gpu\s+quota", re.IGNORECASE),
    re.compile(r"zerogpu\s+quota", re.IGNORECASE),
    re.compile(r"free\s+hugging\s*face\s+gpu\s+quota", re.IGNORECASE),
    re.compile(r"no\s+gpu\s+quota\s+left", re.IGNORECASE),
    re.compile(r"quota\s+exceeded", re.IGNORECASE),
    re.compile(r"try\s+again\s+in\s+\d+:\d+", re.IGNORECASE),
    re.compile(r"rate\s*limit", re.IGNORECASE),
    re.compile(r"sign\s+in\s+to\s+hugging\s*face\s+for\s+more", re.IGNORECASE),
]

RESET_TIME_RE = re.compile(r"try\s+again\s+in\s+(\d+):(\d{2})(?::(\d{2}))?", re.IGNORECASE)


def is_quota_error(message: str) -> bool:
    return any(p.search(message or "") for p in QUOTA_PATTERNS)


def parse_quota_reset_utc(message: str) -> tuple[str | None, str | None]:
    """Return (human_hint, next_resume_after_utc_iso) parsed from ZeroGPU error text."""
    m = RESET_TIME_RE.search(message or "")
    if m:
        hours = int(m.group(1))
        minutes = int(m.group(2))
        seconds = int(m.group(3) or 0)
        hint = f"try again in {hours:02d}:{minutes:02d}:{seconds:02d}"
        resume_dt = datetime.now(timezone.utc) + timedelta(hours=hours, minutes=minutes + 5, seconds=seconds)
        return hint, resume_dt.replace(microsecond=0).isoformat()
    if is_quota_error(message):
        resume_dt = datetime.now(timezone.utc) + timedelta(hours=12)
        return "ZeroGPU daily quota exhausted (typically resets within 24h)", resume_dt.replace(microsecond=0).isoformat()
    return None, None


def probe_space_status(space_id: str, timeout: float = 12.0) -> dict[str, Any]:
    """Check whether a Hugging Face Space is RUNNING via the public Spaces REST API."""
    if space_id.startswith("http://") or space_id.startswith("https://"):
        return {"id": space_id, "stage": "CUSTOM_URL", "hardware": "custom", "reachable": True}
    url = f"https://huggingface.co/api/spaces/{space_id}"
    req = urllib.request.Request(url, headers={"User-Agent": "vangar-shahnameh-pipeline/1.0"})
    hf_token = os.environ.get("HF_TOKEN", "").strip()
    if hf_token:
        req.add_header("Authorization", f"Bearer {hf_token}")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        rt = data.get("runtime") or {}
        stage = str(rt.get("stage") or "UNKNOWN")
        hw = rt.get("hardware") or {}
        hw_current = hw.get("current") if isinstance(hw, dict) else str(hw)
        return {"id": space_id, "stage": stage, "hardware": hw_current, "reachable": stage == "RUNNING"}
    except urllib.error.HTTPError as exc:
        return {"id": space_id, "stage": f"HTTP_{exc.code}", "hardware": None, "reachable": False}
    except Exception as exc:
        return {"id": space_id, "stage": "ERROR", "hardware": None, "reachable": False, "error": redact_secrets(str(exc))}


def make_gradio_client(space_id: str, hf_token: str | None):
    """Instantiate gradio_client.Client compatible with both v1 (hf_token) and v2 (token)."""
    from gradio_client import Client

    sig = inspect.signature(Client.__init__).parameters
    kwargs: dict[str, Any] = {}
    if hf_token:
        if "token" in sig:
            kwargs["token"] = hf_token
        elif "hf_token" in sig:
            kwargs["hf_token"] = hf_token
    if "verbose" in sig:
        kwargs["verbose"] = False
    return Client(space_id, **kwargs)


def extract_video_path(result: Any) -> Path | None:
    """Extract local video filepath returned by heterogeneous Gradio video endpoints."""
    if isinstance(result, str) and result.lower().endswith((".mp4", ".webm", ".mov", ".mkv")) and Path(result).exists():
        return Path(result)
    if isinstance(result, dict):
        for key in ("video", "path", "name", "value"):
            if key in result:
                found = extract_video_path(result[key])
                if found:
                    return found
        for val in result.values():
            found = extract_video_path(val)
            if found:
                return found
    if isinstance(result, (list, tuple)):
        for item in result:
            found = extract_video_path(item)
            if found:
                return found
    return None


def _coerce_value(param: dict[str, Any], desired: Any) -> Any:
    """Coerce a desired value gently to match a Gradio parameter schema."""
    p_type = str((param.get("type") or param.get("python_type") or {}).get("type", "") if isinstance(param.get("type"), dict) else param.get("type", "")).lower()
    if desired is None:
        return None
    if "bool" in p_type:
        return bool(desired)
    if "int" in p_type:
        return int(round(float(desired)))
    if "float" in p_type or "number" in p_type:
        return float(desired)
    if "str" in p_type:
        return str(desired)
    return desired


def _default_from_param(param: dict[str, Any]) -> Any:
    if "parameter_default" in param and param["parameter_default"] is not None:
        return param["parameter_default"]
    py_t = ""
    pt_obj = param.get("python_type") or {}
    if isinstance(pt_obj, dict):
        py_t = str(pt_obj.get("type") or "").lower()
    if "bool" in py_t:
        return False
    if "int" in py_t:
        return 0
    if "float" in py_t:
        return 0.0
    if "str" in py_t:
        return ""
    return None


def build_dynamic_t2v_call(client: Any, space_cfg: dict[str, Any], shot: dict[str, Any], fast_mode: bool) -> tuple[str, dict[str, Any] | list[Any], bool]:
    """Inspect a Space's live Gradio API schema and build a safe Text-to-Video call.

    Returns (api_name, payload, use_kwargs).
    """
    api_info = client.view_api(all_endpoints=False, print_info=False, return_format="dict")
    named = api_info.get("named_endpoints") or {}
    if not named:
        raise RuntimeError(f"Space {space_cfg['id']} exposed no named API endpoints")

    preferred = space_cfg.get("preferred_api")
    chosen_api: str | None = None
    if preferred and preferred in named:
        chosen_api = preferred
    else:
        # Rank endpoints preferring text-to-video names and avoiding i2v/v2v-only endpoints
        candidates: list[tuple[int, str]] = []
        for name, ep in named.items():
            nl = name.lower()
            score = 0
            if any(k in nl for k in ("text_to_video", "t2v", "txt2vid", "generate_video")):
                score += 50
            elif "generate" in nl:
                score += 20
            if any(bad in nl for bad in ("image_to_video", "i2v", "video_to_video", "v2v", "enhance", "upscale", "extend", "upload", "select")):
                score -= 60
            params = ep.get("parameters") or []
            p_names = " ".join(str(p.get("parameter_name") or p.get("label") or "").lower() for p in params)
            if "prompt" in p_names:
                score += 15
            returns = json.dumps(ep.get("returns") or []).lower()
            if "video" in returns:
                score += 20
            candidates.append((score, name))
        candidates.sort(reverse=True)
        if not candidates or candidates[0][0] < 10:
            raise RuntimeError(f"No compatible text-to-video endpoint found on {space_cfg['id']} (available: {list(named.keys())[:10]})")
        chosen_api = candidates[0][1]

    ep_params = (named[chosen_api].get("parameters") or [])
    prompt = shot["prompt"]
    neg = shot["negative_prompt"]
    width = int(shot.get("width_request", 768))
    height = int(shot.get("height_request", 448))
    duration = float(shot.get("gen_duration_sec", 5.0))
    seed = int(shot.get("seed", 100101))
    improve_texture = not fast_mode

    # Special verified fast-path for Lightricks/ltx-video-distilled /text_to_video
    if space_cfg.get("kind") == "ltx_v1" and chosen_api == "/text_to_video":
        p_names = [str(p.get("parameter_name") or "").lower() for p in ep_params]
        if len(ep_params) == 13 and "duration_ui" in p_names:
            return (
                chosen_api,
                [
                    prompt,
                    neg,
                    None,
                    None,
                    height,
                    width,
                    "text-to-video",
                    duration,
                    9,
                    seed,
                    False,
                    3.2,
                    improve_texture,
                ],
                False,
            )

    # Generic schema-driven mapping (works for LTX-2, LTX-2.3, CogVideoX, Wan, custom Colab Gradio apps)
    args: list[Any] = []
    for idx, param in enumerate(ep_params):
        pname = str(param.get("parameter_name") or "").lower()
        label = str(param.get("label") or "").lower()
        ident = f"{pname} {label}"
        py_desc = str((param.get("python_type") or {}).get("description") or "").lower()
        default = _default_from_param(param)

        if "negative" in ident:
            args.append(neg)
        elif "prompt" in ident and "image" not in ident and "audio" not in ident:
            args.append(prompt)
        elif "mode" in ident:
            if "text" in py_desc or "text-to-video" in str(default).lower():
                args.append("text-to-video")
            else:
                args.append(default if default is not None else "text-to-video")
        elif "height" in ident:
            args.append(_coerce_value(param, height))
        elif "width" in ident:
            args.append(_coerce_value(param, width))
        elif "duration" in ident or "length" in ident:
            args.append(_coerce_value(param, duration))
        elif "num_frames" in ident or "frames" in ident:
            if "use" in ident:
                args.append(_coerce_value(param, 9))
            else:
                args.append(_coerce_value(param, max(25, int(round(duration * 16)) // 8 * 8 + 1)))
        elif "randomize" in ident and "seed" in ident:
            args.append(False)
        elif "seed" in ident:
            args.append(_coerce_value(param, seed))
        elif "guidance" in ident or "cfg" in ident:
            args.append(_coerce_value(param, default if default not in (None, 0, 0.0) else 3.5))
        elif "improve_texture" in ident or "multiscale" in ident:
            args.append(improve_texture)
        elif "input_image" in ident or "input_video" in ident or "image_prompt" in ident:
            args.append(None)
        elif idx == 0 and not ident.strip():
            args.append(prompt)
        else:
            args.append(default)

    return chosen_api, args, False


def build_space_list() -> list[dict[str, Any]]:
    override = os.environ.get("VANGAR_HF_SPACE", "").strip()
    override_api = os.environ.get("VANGAR_HF_API_NAME", "").strip() or None
    if override:
        return [{"id": override, "preferred_api": override_api, "kind": "custom"}] + DEFAULT_SPACES
    return list(DEFAULT_SPACES)


def generate_missing_shots(
    max_new_shots: int | None = None,
    dry_run: bool = False,
) -> dict[str, Any]:
    ensure_dirs()
    shotlist = load_json(SHOTLIST_PATH)
    if not shotlist:
        raise FileNotFoundError(f"Shotlist not found: {SHOTLIST_PATH}")

    hf_token = os.environ.get("HF_TOKEN", "").strip() or None
    fast_mode = os.environ.get("VANGAR_FAST_MODE", "0").strip().lower() in ("1", "true", "yes")
    auth_mode = "hf_token_free_tier" if hf_token else "anonymous"
    print(f"[generate_shots] Auth mode: {auth_mode} (HF_TOKEN configured: {bool(hf_token)})")
    print(f"[generate_shots] Fast mode: {fast_mode}")

    # Verify already-succeeded clips on disk and never regenerate valid ones
    verified_existing = 0
    for shot in shotlist["shots"]:
        clip_rel = shot.get("clip_file")
        if shot.get("status") == "succeeded" and clip_rel:
            clip_path = Path(clip_rel)
            if not clip_path.is_absolute():
                clip_path = SHOTLIST_PATH.parent.parent / clip_rel
            if clip_path.exists() and clip_path.stat().st_size > 0:
                if not shot.get("clip_sha256") or sha256_file(clip_path) == shot["clip_sha256"]:
                    verified_existing += 1
                    continue
            # Clip file missing or checksum mismatch -> mark pending for re-fetch
            print(f"[generate_shots] Previously succeeded clip missing/corrupt for {shot['id']}; scheduling retry.")
            shot["status"] = "pending"
            shot["last_error"] = "clip_file_missing_or_checksum_mismatch"

    pending = [s for s in shotlist["shots"] if s.get("status") != "succeeded"]
    print(f"[generate_shots] Already succeeded & verified: {verified_existing}/{len(shotlist['shots'])}, pending: {len(pending)}")
    if not pending:
        shotlist["blocked_reason"] = None
        shotlist["quota_reset_hint"] = None
        shotlist["next_resume_after_utc"] = None
        shotlist["last_run_utc"] = utc_now_iso()
        save_json(SHOTLIST_PATH, shotlist)
        return {
            "auth_mode": auth_mode,
            "generated_this_run": 0,
            "verified_existing": verified_existing,
            "pending_count": 0,
            "blocked_reason": None,
            "quota_reset_hint": None,
            "space_probes": [],
        }

    # Live-probe Spaces first (read-only metadata calls, zero GPU cost)
    candidates = build_space_list()
    space_probes: list[dict[str, Any]] = []
    live_spaces: list[dict[str, Any]] = []
    for cfg in candidates:
        st = probe_space_status(cfg["id"])
        space_probes.append(st)
        print(f"[generate_shots] Space probe {cfg['id']}: stage={st['stage']} hardware={st.get('hardware')}")
        if st.get("reachable"):
            live_spaces.append(cfg)

    if dry_run:
        return {
            "auth_mode": auth_mode,
            "generated_this_run": 0,
            "verified_existing": verified_existing,
            "pending_count": len(pending),
            "blocked_reason": "dry_run",
            "quota_reset_hint": None,
            "space_probes": space_probes,
        }

    if not live_spaces:
        reason = "No free public Hugging Face Text-to-Video Spaces are currently RUNNING (all probes non-RUNNING or unreachable)."
        shotlist["blocked_reason"] = reason
        shotlist["auto_attempts"] = int(shotlist.get("auto_attempts", 0)) + 1
        shotlist["last_run_utc"] = utc_now_iso()
        shotlist["next_resume_after_utc"] = (datetime.now(timezone.utc) + timedelta(hours=6)).replace(microsecond=0).isoformat()
        save_json(SHOTLIST_PATH, shotlist)
        return {
            "auth_mode": auth_mode,
            "generated_this_run": 0,
            "verified_existing": verified_existing,
            "pending_count": len(pending),
            "blocked_reason": reason,
            "quota_reset_hint": None,
            "space_probes": space_probes,
        }

    generated_this_run = 0
    quota_hit = False
    blocked_reason: str | None = None
    quota_reset_hint: str | None = None
    next_resume_after_utc: str | None = None
    client_cache: dict[str, Any] = {}

    shotlist["auto_attempts"] = int(shotlist.get("auto_attempts", 0)) + 1
    shotlist["last_run_utc"] = utc_now_iso()

    for shot in pending:
        if max_new_shots is not None and generated_this_run >= max_new_shots:
            print(f"[generate_shots] Reached max_new_shots={max_new_shots} limit for this run.")
            break
        if quota_hit:
            break

        shot["attempts"] = int(shot.get("attempts", 0)) + 1
        shot_ok = False
        last_err = ""

        for space_cfg in live_spaces:
            sid = space_cfg["id"]
            try:
                if sid not in client_cache:
                    print(f"[generate_shots] Connecting to Space {sid} ...")
                    client_cache[sid] = make_gradio_client(sid, hf_token)
                client = client_cache[sid]
                api_name, payload, use_kw = build_dynamic_t2v_call(client, space_cfg, shot, fast_mode=fast_mode)
                print(f"[generate_shots] Generating {shot['id']} ({shot['gen_duration_sec']}s, seed={shot['seed']}) via {sid}{api_name} ...")
                t0 = time.monotonic()
                if use_kw and isinstance(payload, dict):
                    res = client.predict(api_name=api_name, **payload)
                else:
                    res = client.predict(*payload, api_name=api_name)
                elapsed = round(time.monotonic() - t0, 1)

                src_video = extract_video_path(res)
                if not src_video:
                    raise RuntimeError(f"Endpoint {sid}{api_name} completed in {elapsed}s but returned no video file path")

                dest = CLIPS_DIR / f"{shot['id']}.mp4"
                shutil.copy2(src_video, dest)
                motion = check_clip_has_motion(dest, min_mean_diff=0.8)
                if not motion["ok"]:
                    dest.unlink(missing_ok=True)
                    raise RuntimeError(f"Clip rejected by motion/validity check: {motion['reason']} (diff={motion.get('mean_diff')})")

                media = motion["media"]
                shot["status"] = "succeeded"
                shot["provider_space"] = sid
                shot["provider_api"] = api_name
                shot["clip_file"] = f"output/clips/{shot['id']}.mp4"
                shot["clip_sha256"] = sha256_file(dest)
                shot["actual_duration_sec"] = media["duration"]
                shot["actual_width"] = media["width"]
                shot["actual_height"] = media["height"]
                shot["motion_mean_diff"] = motion["mean_diff"]
                shot["last_error"] = None
                shot["updated_at_utc"] = utc_now_iso()
                generated_this_run += 1
                shot_ok = True
                print(
                    f"[generate_shots] SUCCESS {shot['id']} via {sid} in {elapsed}s "
                    f"({media['width']}x{media['height']}, {media['duration']}s, motion={motion['mean_diff']})"
                )
                save_json(SHOTLIST_PATH, shotlist)
                break
            except Exception as exc:
                msg = redact_secrets(str(exc))
                last_err = f"{sid}: {msg}"
                print(f"[generate_shots] FAILED {shot['id']} on {sid}: {msg[:400]}")
                if is_quota_error(msg):
                    quota_hit = True
                    quota_reset_hint, next_resume_after_utc = parse_quota_reset_utc(msg)
                    blocked_reason = (
                        f"ZeroGPU quota exhausted ({auth_mode}): {msg[:300]}"
                    )
                    shot["status"] = "blocked_quota"
                    shot["last_error"] = msg[:500]
                    shot["updated_at_utc"] = utc_now_iso()
                    save_json(SHOTLIST_PATH, shotlist)
                    # Fail fast! ZeroGPU quota is shared across Spaces per account/IP.
                    break
                # Continue to next live Space fallback only on non-quota errors

        if not shot_ok and not quota_hit:
            shot["status"] = "failed"
            shot["last_error"] = last_err[:500]
            shot["updated_at_utc"] = utc_now_iso()
            save_json(SHOTLIST_PATH, shotlist)

    remaining = [s["id"] for s in shotlist["shots"] if s.get("status") != "succeeded"]
    if not remaining:
        shotlist["blocked_reason"] = None
        shotlist["quota_reset_hint"] = None
        shotlist["next_resume_after_utc"] = None
    elif quota_hit:
        shotlist["blocked_reason"] = blocked_reason
        shotlist["quota_reset_hint"] = quota_reset_hint
        shotlist["next_resume_after_utc"] = next_resume_after_utc
    else:
        blocked_reason = f"{len(remaining)} shot(s) still incomplete after attempting available free Spaces."
        shotlist["blocked_reason"] = blocked_reason
        shotlist["next_resume_after_utc"] = (datetime.now(timezone.utc) + timedelta(hours=6)).replace(microsecond=0).isoformat()

    save_json(SHOTLIST_PATH, shotlist)
    return {
        "auth_mode": auth_mode,
        "generated_this_run": generated_this_run,
        "verified_existing": verified_existing,
        "pending_count": len(remaining),
        "blocked_reason": blocked_reason,
        "quota_reset_hint": quota_reset_hint,
        "next_resume_after_utc": shotlist.get("next_resume_after_utc"),
        "space_probes": space_probes,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--max-shots", type=int, default=None, help="Cap new clips generated in this run")
    parser.add_argument("--dry-run", action="store_true", help="Only probe live Spaces without generating")
    args = parser.parse_args()
    summary = generate_missing_shots(max_new_shots=args.max_shots, dry_run=args.dry_run)
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
