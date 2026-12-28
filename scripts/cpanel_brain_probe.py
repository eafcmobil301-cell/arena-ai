#!/usr/bin/env python3
"""Probe real LLM providers from the production cPanel network."""
import hashlib, hmac, json, os, time, urllib.request
from pathlib import Path
from real_worker_e2e import agent_key
BASE=os.environ.get('SIMORGH_BASE','https://unlimited313.site/arta-studio').rstrip('/')
key=agent_key()
token=hmac.new(key.encode(),str(int(time.time()//30)).encode(),hashlib.sha256).hexdigest()
with urllib.request.urlopen(BASE+'/worker-tick.php?token='+token+'&probe=candidates',timeout=70) as r:
    report=json.loads(r.read().decode())
Path(os.environ.get('BRAIN_PROBE_REPORT','/tmp/cpanel-brain-probe.json')).write_text(json.dumps(report,ensure_ascii=False,indent=2))
print(json.dumps(report,ensure_ascii=False,indent=2))
