#!/usr/bin/env bash
# Makes release/mudi-pos.zip: the committed code, vendor/ and the built screens. The server then needs neither Node nor Composer.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
out="$root/release"
rm -rf "$out" && mkdir -p "$out/app"
git -C "$root" archive HEAD | tar -x -C "$out/app"
cd "$out/app"
(cd client && npm ci --no-audit --no-fund && npm run build)
composer install --no-dev --optimize-autoloader --prefer-dist --no-interaction --no-progress
rm -rf client tests scripts .github phpunit.xml
(cd "$out/app" && zip -qr "$out/mudi-pos.zip" .)
rm -rf "$out/app"
echo "Ready: $out/mudi-pos.zip"
