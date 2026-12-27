#!/bin/sh
# Prints the base64 ZIP to deploy as the Neon Function "app". Run after pushing a commit that holds the new dist/index.mjs.
set -e
cd "$(dirname "$0")"
sha=$(sha256sum dist/index.mjs | cut -d' ' -f1)
commit=$(git log -1 --format=%H -- dist/index.mjs)
tmp=$(mktemp -d)
sed "s/@SHA@/$sha/; s/@COMMIT@/$commit/" loader.template.mjs > "$tmp/index.mjs"
(cd "$tmp" && zip -9 -X -q f.zip index.mjs && base64 -w0 f.zip)
echo
echo "$tmp/index.mjs" >&2
