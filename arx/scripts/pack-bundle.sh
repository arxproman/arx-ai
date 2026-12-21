#!/bin/sh
# Packs the built app as arx-bundle.tar.gz, which runs anywhere with: PORT=38773 HOSTNAME=127.0.0.1 node server.js
set -eu
cd "$(dirname "$0")/.."
out=${1:-dist/arx-bundle.tar.gz}
npm ci
npm run build
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
cp -R .next/standalone/. "$stage"
cp -R .next/static "$stage/.next/static"
cp -R public LICENSE "$stage"
# Images are served unoptimized, so the native image library is not needed.
rm -rf "$stage/node_modules/@img" "$stage/node_modules/sharp" "$stage/node_modules/typescript"
root=$(pwd)
grep -rlF "$root" "$stage" | while read -r file; do sed -i.bak "s#$root#.#g" "$file" && rm "$file.bak"; done
mkdir -p "$(dirname "$out")"
COPYFILE_DISABLE=1 tar -czf "$out" -C "$stage" .
shasum -a 256 "$out" | cut -d" " -f1 | tee "$out.sha256"
