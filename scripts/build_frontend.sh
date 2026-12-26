#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
ESBUILD_VERSION=0.25.0
for name in simorgh studio admin; do
  npx --yes "esbuild@${ESBUILD_VERSION}" "arta_public/static/${name}.js" --target=es2017 --format=iife --outfile="arta_public/static/${name}.js" --allow-overwrite --log-level=warning
done
echo FRONTEND_ES2017_READY
