#!/usr/bin/env python3
"""Load the dedicated GitHub Agent token from protected cPanel data."""
import base64
import json
import os
import urllib.parse
import urllib.request
from pathlib import Path

HOST = os.environ.get("ARTA_CPANEL_HOST", "765433128.cloudylink.com")
USER = os.environ.get("ARTA_CPANEL_USER", "unsite")
PASSWORD = os.environ["ARTA_CPANEL_PASS"]
DATA_DIR = os.environ.get("ARTA_DATA_DIR", "/home/unsite/arta-studio-data-3b4707a6")
query = urllib.parse.urlencode({"dir": DATA_DIR, "file": "github-agent-token"})
req = urllib.request.Request(
    f"https://{HOST}:2083/execute/Fileman/get_file_content?{query}",
    headers={"Authorization": "Basic " + base64.b64encode(f"{USER}:{PASSWORD}".encode()).decode()},
)
with urllib.request.urlopen(req, timeout=60) as response:
    payload = json.loads(response.read().decode())
token = str((payload.get("data") or {}).get("content") or "").strip()
if payload.get("status") != 1 or len(token) < 32:
    raise SystemExit("GitHub Agent token is not provisioned")
path = Path("/tmp/github-agent-token")
path.write_text(token, encoding="utf-8")
path.chmod(0o600)
print("GitHub Agent token loaded")
