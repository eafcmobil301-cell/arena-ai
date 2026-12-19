#!/usr/bin/env bash
# Rebuilds the game-dev toolchain in this sandbox.
# Safe to re-run: it only installs what is missing.
#
# Why this script exists: the container has no GPU and GitHub *release binaries*
# are blocked (only api.github.com / codeload.github.com / npm / PyPI are open),
# so Godot/Unreal/Blender cannot be fetched here. What we CAN install is the
# browser-GPU stack, which renders on the visitor's own machine.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LAB="$ROOT/games/engine-lab"

echo "▸ node $(node -v 2>/dev/null || echo MISSING) · npm $(npm -v 2>/dev/null || echo MISSING)"
command -v node >/dev/null || { echo "✗ node is required"; exit 1; }

echo "▸ installing engine stack (three, babylon, playcanvas, phaser, rapier, vite)…"
cd "$LAB"
if [ ! -d node_modules ]; then
  npm install --no-audit --no-fund
else
  npm install --no-audit --no-fund --prefer-offline
fi

echo "▸ verifying…"
node -e '
const need = ["three","babylonjs","playcanvas","phaser","@dimforge/rapier3d-compat","vite"];
let ok = true;
for (const n of need) {
  try {
    const v = require("./node_modules/" + n + "/package.json").version;
    console.log("  ✓", n.padEnd(32), v);
  } catch { ok = false; console.log("  ✗", n, "MISSING"); }
}
process.exit(ok ? 0 : 1);
'

echo "▸ building a production bundle as a smoke test…"
npx vite build >/dev/null
echo "▸ done. run:  cd games/engine-lab && npm run dev   →  http://localhost:5180"
