#!/usr/bin/env bash
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
export SIMORGH_AGENT_ID="${SIMORGH_AGENT_ID:-arena-github-agent-01}"
if [[ -f "$HERE/scripts/simorgh_agent_monitor.py" ]]; then
  SCRIPTS="$HERE/scripts"
else
  SCRIPTS="$ROOT/scripts"
fi
exec python3 "$SCRIPTS/simorgh_agent_monitor.py" --agent-id "$SIMORGH_AGENT_ID" --interval "${SIMORGH_MONITOR_INTERVAL:-5}" "$@"
