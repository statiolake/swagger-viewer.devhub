#!/bin/sh
# Packs the extension into FILE (default: devhub-extension.tgz): its
# manifest, its built ui part (dist/, from the esbuild-only bundle,
# scripts/devhub-bundle.sh: no @devhub/api, no token) and its frame's files
# (page/, Swagger UI in page/swagger-ui/). DevHub pins the release's asset by
# its sha256.
set -eu
cd "$(dirname "$0")/.."
file=$(cd "$(dirname "${1:-devhub-extension.tgz}")" && pwd)/$(basename "${1:-devhub-extension.tgz}")
test -f manifest.json || { echo "devhub-extension: no manifest.json" >&2; exit 1; }
scripts/devhub-bundle.sh
for built in dist/ui.js page/index.html page/app.js page/swagger-ui/swagger-ui-bundle.js page/swagger-ui/swagger-ui.css; do
  test -f "$built" || { echo "devhub-extension: $built was not built" >&2; exit 1; }
done
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
cp manifest.json LICENSE "$stage/"
cp -R dist "$stage/dist"
cp -R page "$stage/page"
# A reproducible archive: fixed order, owner and times.
tar --sort=name --owner=0 --group=0 --numeric-owner --mtime=@0 -C "$stage" -cf - . | gzip -n > "$file"
echo "$file"
