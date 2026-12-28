"""User-facing activity sanitizers for the clean "100% Arena" experience.

The Agent may still perform real technical work on its own machine.  Those
implementation details are useful in an advanced audit view, but they should
not turn a creative delivery into a wall of shell commands and source code.
"""

from __future__ import annotations

from copy import deepcopy
from typing import Any


_ACTIVITY_KEYS = (
    "id",
    "type",
    "title",
    "message",
    "status",
    "at",
    "started_at",
    "completed_at",
)

# These fields are useful in the advanced view, but they are implementation
# details rather than a deliverable.  They are removed recursively from a
# clean result instead of merely being hidden with CSS.
_TECHNICAL_KEYS = frozenset({
    "code",
    "command",
    "command_line",
    "cwd",
    "logs",
    "output",
    "path",
    "shell",
    "stderr",
    "stdout",
    "traceback",
})


def clean_activity(activity: Any) -> dict:
    """Keep only the human meaning of one real activity."""
    if not isinstance(activity, dict):
        return {}
    return {key: deepcopy(activity[key]) for key in _ACTIVITY_KEYS if key in activity}


def clean_activities(activities: Any) -> list[dict]:
    if not isinstance(activities, list):
        return []
    return [cleaned for item in activities if (cleaned := clean_activity(item))]


def clean_result(result: Any) -> Any:
    """Recursively remove implementation-only fields from a result payload."""
    if isinstance(result, list):
        return [clean_result(item) for item in result]
    if not isinstance(result, dict):
        return result
    cleaned: dict[str, Any] = {}
    for key, value in result.items():
        if key == "activities":
            cleaned[key] = clean_activities(value)
        elif key in _TECHNICAL_KEYS:
            continue
        else:
            cleaned[key] = clean_result(value)
    return cleaned


def clean_job(job: dict) -> dict:
    """Return a copy of a Job suitable for the normal, non-technical UI."""
    cleaned = deepcopy(job)
    # Raw execution logs and tracebacks remain in the stored job for server
    # diagnostics, but they are never part of the normal user payload.
    cleaned["logs"] = []
    if cleaned.get("error"):
        cleaned["error"] = "انجام کار با خطا متوقف شد؛ دوباره تلاش کن."
    if cleaned.get("activities"):
        cleaned["activities"] = clean_activities(cleaned.get("activities"))
    if cleaned.get("result"):
        cleaned["result"] = clean_result(cleaned.get("result"))
    if cleaned.get("preview"):
        cleaned["preview"] = clean_result(cleaned.get("preview"))
    return cleaned
