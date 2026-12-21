#!/usr/bin/env bash
# Copy the shared files into each site, since a static site can only serve files under
# its own folder: the chit library (packages/chit/src -> lib/chit) and the Checkpoint
# design (design -> design). check.sh fails when a copy is out of date.
set -euo pipefail
cd "$(dirname "$0")/.."
for site in apps/creator apps/brand apps/agency; do
  [ -d "$site" ] || continue
  rm -rf "$site/lib/chit" "$site/design"
  mkdir -p "$site/lib/chit"
  cp packages/chit/src/*.js "$site/lib/chit/"
  cp LICENSE "$site/lib/chit/LICENSE"
  cp -R design "$site/design"
  rm -rf "$site/demo" && cp -R demo "$site/demo"
done
echo "shared files copied"
