#!/usr/bin/env python3
"""Encrypt an assistant answer and send it to the ARTA relay issue."""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from agent_relay_crypto import encrypt_payload  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--issue", type=int, required=True)
    parser.add_argument("--request-id", required=True)
    parser.add_argument("--answer", default="")
    parser.add_argument("--answer-file", type=Path)
    parser.add_argument("--result-json", default="")
    parser.add_argument("--stop", action="store_true")
    parser.add_argument("--repo", default="eafcmobil301-cell/arena-ai")
    parser.add_argument("--agent-key-file", type=Path,
                        default=ROOT / "arta_studio/data/public-bridge/agent-key")
    args = parser.parse_args()
    answer = args.answer_file.read_text(encoding="utf-8") if args.answer_file else args.answer
    if not answer.strip():
        raise SystemExit("Answer is empty")
    result = json.loads(args.result_json) if args.result_json else {}
    agent_key = args.agent_key_file.read_text(encoding="utf-8").strip()
    body = encrypt_payload({
        "request_id": args.request_id,
        "answer": answer,
        "result": result,
        "stop": bool(args.stop),
    }, agent_key)
    subprocess.run(
        ["gh", "issue", "comment", str(args.issue), "--repo", args.repo, "--body", body],
        check=True,
    )
    print(f"ENCRYPTED_ANSWER_SENT issue={args.issue} request={args.request_id}")


if __name__ == "__main__":
    main()
