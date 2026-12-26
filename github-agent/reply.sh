#!/usr/bin/env bash
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
if [[ -f "$HERE/scripts/simorgh_agent_reply.py" ]]; then
  SCRIPTS="$HERE/scripts"
else
  SCRIPTS="$ROOT/scripts"
fi
exec python3 "$SCRIPTS/simorgh_agent_reply.py" "$@"
