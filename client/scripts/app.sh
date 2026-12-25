#!/usr/bin/env bash
# The screens for the phone apps, put into android/ and ios/.   POS_URL=https://pos.example.com npm run app
set -euo pipefail
cd "$(dirname "$0")/.."
: "${POS_URL:?Set POS_URL to the address of the site, for example https://pos.example.com}"
case "$POS_URL" in https://*) ;; *) echo "POS_URL must begin with https://"; exit 1 ;; esac
# Name, colours and icon as Branding has them. BRAND=no keeps the ones in the repository, for a site that does not answer.
[ "${BRAND:-yes}" = no ] || node scripts/brand.mjs "$POS_URL"
# Push works on a phone only when the Firebase file of the owner is in its project.
push=""
[ -f android/app/google-services.json ] && push="$push android"
[ -f ios/App/App/GoogleService-Info.plist ] && push="$push ios"
VITE_API_URL="${POS_URL%/}/api/v1/" VITE_PUSH="$push" POS_OUT=dist-app npm run build
npx cap sync "$@"
