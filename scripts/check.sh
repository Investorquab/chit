#!/usr/bin/env bash
# One check before every commit: every site's network builds cleanly and its
# published files are up to date, then every test suite passes.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
bash "$ROOT/scripts/agentify-tools.sh"
BUILD="$ROOT/.cache/agentic-web/skills/agentify-website/scripts/build_network.mjs"
for hocon in "$ROOT"/apps/*/*.hocon; do
  app="$(dirname "$hocon")"
  echo "== network check: ${app#$ROOT/}"
  node "$BUILD" "$hocon" --manifest "$app/agent-manifest.json" --check
done
shopt -s nullglob globstar
tests=("$ROOT"/packages/*/test/**/*.test.mjs "$ROOT"/apps/*/test/**/*.test.mjs)
if [ ${#tests[@]} -gt 0 ]; then node --test "${tests[@]}"; else echo "== no tests yet"; fi
