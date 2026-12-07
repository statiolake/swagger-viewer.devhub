#!/bin/sh
# Builds the extension (node build.mjs: dist/ui.js and page/swagger-ui/) with
# esbuild and the runtime dependencies (yaml, swagger-ui-dist), the versions
# package.json names. `@devhub/api` and its `std` modules stay external (the
# host provides them at run time), so the bundle needs neither that package
# nor a token: the build runs in a scratch copy with only those installed.
# `tsc` and the tests, which need the real @devhub/api, run locally (pnpm
# install; README.md).
set -eu
cd "$(dirname "$0")/.."
version() {
  v=$(sed -n "s/.*\"$1\": *\"\([^\"]*\)\".*/\1/p" package.json)
  test -n "$v" || { echo "devhub-bundle: no $1 in package.json" >&2; exit 1; }
  echo "$v"
}
esbuild=$(version esbuild)
yaml=$(version yaml)
swagger=$(version swagger-ui-dist)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp -R build.mjs src "$work/"
mkdir "$work/page"
(cd "$work" && npm install --no-save --no-package-lock --silent "esbuild@$esbuild" "yaml@$yaml" "swagger-ui-dist@$swagger" && node build.mjs)
rm -rf dist page/swagger-ui
cp -R "$work/dist" dist
cp -R "$work/page/swagger-ui" page/swagger-ui
