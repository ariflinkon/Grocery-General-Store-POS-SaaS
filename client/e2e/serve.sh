#!/usr/bin/env bash
# A server for the browser tests, with its own database. Nothing of the normal .env database is touched.
set -e
PORT="${E2E_PORT:-8123}"
cd "$(dirname "$0")/../.."
export CACHE_LIMITER=array APP_URL=http://127.0.0.1:$PORT APP_ENV=testing CACHE_STORE=file CACHE_PREFIX="e2e-$$-" MAIL_MAILER=array PHP_CLI_SERVER_WORKERS=4 LOG_CHANNEL=stderr
if [ -n "$E2E_MYSQL" ]; then            # E2E_MYSQL=name of an EMPTY-able MySQL database: every table in it is dropped
    export DB_CONNECTION=mysql DB_DATABASE="$E2E_MYSQL"
    php artisan migrate:fresh --seed --force --quiet
else        # Below PHP 8.4 SQLite gives up at once when two devices write together, so "two devices" may fail here. MySQL does not.
    export DB_CONNECTION=sqlite DB_DATABASE="${TMPDIR:-/tmp}/pos-e2e-$PORT.sqlite" DB_BUSY_TIMEOUT=8000 DB_JOURNAL_MODE=wal DB_TRANSACTION_MODE=IMMEDIATE
    rm -f "$DB_DATABASE"*; touch "$DB_DATABASE"
    php artisan migrate --seed --force --quiet
fi
php artisan pos:demo --password=e2e-password
php artisan tinker --execute='App\Models\Admin::create(["email" => "admin@demo.example", "name" => "Admin", "password" => "e2e-password", "active" => true]);'
cd public && exec php -S 127.0.0.1:$PORT ../vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php > "${TMPDIR:-/tmp}/pos-e2e-$PORT.log" 2>&1
