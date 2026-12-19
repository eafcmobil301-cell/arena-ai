#!/usr/bin/env python3
"""V2 audio: fresh natural (non-epic) Persian narration + ducked score.

- Uses fa-IR-FaridNeural with FLAT pitch (no +/-14Hz shifts) and gentle rates.
- Retries edge-tts until every cue succeeds (cached mp3s are reused).
- Regenerates the internal score with sidechain-style ducking under the new voice.
"""

from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path

# v2 voice direction: natural, conversational, Iranian Persian — pitch NEVER shifted.
V2_PROFILES: dict[str, dict[str, str]] = {
    "narrator": {"voice": "fa-IR-FaridNeural", "rate": "-4%", "pitch": "+0Hz"},
    "keyumars": {"voice": "fa-IR-FaridNeural", "rate": "-10%", "pitch": "+0Hz"},
    "siyamak": {"voice": "fa-IR-FaridNeural", "rate": "+2%", "pitch": "+0Hz"},
    "hushang": {"voice": "fa-IR-FaridNeural", "rate": "-6%", "pitch": "+0Hz"},
}

MAX_ATTEMPTS = 3


def main() -> int:
    import generate_audio as ga
    from build_score import SCORE_WAV, synthesize_score
    from generate_audio import VOICE_TRACK_WAV

    ga.VOICE_PROFILES.clear()
    ga.VOICE_PROFILES.update(V2_PROFILES)

    last: dict = {}
    for attempt in range(1, MAX_ATTEMPTS + 1):
        last = asyncio.run(ga.generate_all_cues())
        print(
            f"[v2-audio] attempt {attempt}: status={last.get('status')} "
            f"{last.get('succeeded_count')}/{last.get('total_cues')}",
            flush=True,
        )
        if last.get("status") == "complete":
            break

    if last.get("status") != "complete":
        print("[v2-audio] FAIL: narration incomplete after retries", file=sys.stderr)
        return 1

    score_path = synthesize_score(
        duration_sec=88.0,
        out_wav=SCORE_WAV,
        voice_wav=Path(VOICE_TRACK_WAV),
    )
    print(f"[v2-audio] score written: {score_path}", flush=True)

    report = {
        "status": "ok",
        "voice_profiles": V2_PROFILES,
        "narration": {k: v for k, v in last.items() if k != "narration_errors"},
        "voice_track": str(VOICE_TRACK_WAV),
        "score": str(score_path),
        "srt": "output/VANGAR_Shahnameh_E01.srt",
    }
    out = Path("output/v2_audio_report.json")
    out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
