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
for site in "$ROOT"/apps/*/; do
  site="${site%/}"
  [ -d "$site/lib/chit" ] || continue
  echo "== shared copies: ${site#$ROOT/}"
  if ! diff -rq -x LICENSE "$ROOT/packages/chit/src" "$site/lib/chit" || ! diff -rq "$ROOT/design" "$site/design" || ! diff -rq "$ROOT/demo" "$site/demo"; then
    echo "out of date: run scripts/sync-shared.sh"; exit 1
  fi
done
shopt -s nullglob globstar
tests=("$ROOT"/packages/*/test/**/*.test.mjs "$ROOT"/apps/*/test/**/*.test.mjs)
if [ ${#tests[@]} -gt 0 ]; then node --test --test-concurrency=1 "${tests[@]}"; else echo "== no tests yet"; fi
