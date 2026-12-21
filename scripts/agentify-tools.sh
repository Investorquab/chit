#!/usr/bin/env bash
# Fetches the challenge repo's agentify tools and conformance checker, pinned to the
# commit this project was built against, into .cache/agentic-web (git-ignored).
set -euo pipefail
PIN="59efd72"
DIR="$(cd "$(dirname "$0")/.." && pwd)/.cache/agentic-web"
if [ -d "$DIR/.git" ] && [ "$(git -C "$DIR" rev-parse --short=7 HEAD)" = "$PIN" ]; then exit 0; fi
rm -rf "$DIR"; mkdir -p "$(dirname "$DIR")"
git clone --quiet --filter=blob:none https://github.com/cognizant-ai-labs/agentic-web "$DIR"
git -C "$DIR" checkout --quiet "$PIN"
