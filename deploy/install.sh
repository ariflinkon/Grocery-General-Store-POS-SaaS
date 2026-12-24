#!/bin/sh
# Installs or updates the live app on geckox.net/grocery, the way the other GeckoX products are installed. Run it from the app
# folder, which sits beside public_html:   sh deploy/install.sh
# It touches only this folder and public_html/grocery.
set -eu
PHP=${PHP:-/opt/alt/php84/usr/bin/php}
COMPOSER_BIN=${COMPOSER_BIN:-/usr/local/bin/composer}
NODE=${NODE:-/opt/alt/alt-nodejs24/root/usr/bin}
APP=$(cd "$(dirname "$0")/.." && pwd)
WEB=$(dirname "$APP")/public_html/grocery
cd "$APP"

[ -f .env ] || { echo 'No .env yet. See docs/setup-bn.md.'; exit 1; }
if [ -e "$WEB" ] && [ ! -f "$WEB/.mudi-pos" ]; then
    echo "$WEB belongs to something else. Stopping."; exit 1
fi

$PHP "$COMPOSER_BIN" install --no-dev --no-interaction --prefer-dist --optimize-autoloader --no-progress
# The server allows few threads. The types were checked on GitHub. Built beside the running screens and put in place at the end.
rm -rf public/app.new
(cd client && PATH="$NODE:$PATH" npm ci --no-audit --no-fund && PATH="$NODE:$PATH" GOMAXPROCS=2 RAYON_NUM_THREADS=2 TOKIO_WORKER_THREADS=2 UV_THREADPOOL_SIZE=2 POS_OUT=../public/app.new npx vite build)

$PHP artisan down --retry=30 || true
trap '$PHP artisan up' EXIT
$PHP artisan migrate --seed --force
for part in clear-compiled event:clear config:clear route:clear view:clear; do $PHP artisan "$part" -q; done
$PHP artisan config:cache
$PHP artisan route:cache
$PHP artisan view:cache

# Old files stay for a while, for pages that are still open.
mkdir -p public/app public/uploads public/brand
cp -R public/app.new/. public/app/
rm -rf public/app.new
find public/app/assets -type f -mtime +30 -exec sh -c 'for f; do grep -qF "$(basename "$f")" public/app/sw.js public/app/admin.html || rm -f "$f"; done' _ {} +

mkdir -p "$WEB"
touch "$WEB/.mudi-pos"
cp deploy/public/index.php deploy/public/.htaccess "$WEB/"
for part in app brand fonts uploads; do ln -sfn "../../grocery-app/public/$part" "$WEB/$part"; done
chmod 600 .env
echo "Installed $(git rev-parse --short HEAD)"
