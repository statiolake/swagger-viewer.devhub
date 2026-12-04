#!/bin/sh
# Bundles the extension's parts (dist/) with esbuild and the one runtime
# dependency (yaml), the versions package.json names. `@devhub/api` and its `std` modules stay
# external (the host provides them at run time), so the bundle needs neither
# that package nor a token: the build runs in a scratch copy with only esbuild
# and yaml installed. `tsc` and the tests, which need the real @devhub/api, run
# locally (pnpm install; README.md).
set -eu
cd "$(dirname "$0")/.."
esbuild=$(sed -n 's/.*"esbuild": *"\([^"]*\)".*/\1/p' package.json)
test -n "$esbuild" || { echo "devhub-bundle: no esbuild in package.json" >&2; exit 1; }
yaml=$(sed -n 's/.*"yaml": *"\([^"]*\)".*/\1/p' package.json)
test -n "$yaml" || { echo "devhub-bundle: no yaml in package.json" >&2; exit 1; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp -R build.mjs src "$work/"
(cd "$work" && npm install --no-save --no-package-lock --silent "esbuild@$esbuild" "yaml@$yaml" && node build.mjs)
rm -rf dist
cp -R "$work/dist" dist
