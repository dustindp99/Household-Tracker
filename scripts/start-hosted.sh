#!/usr/bin/env bash
# Starts Expo against the hosted Supabase project (values from .env.production) instead of the
# local one, e.g. to test real sign-in emails. Run plain `npm start -- --clear` to switch back.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ ! -f .env.production ]]; then
  echo "Missing .env.production (the hosted project's URL and publishable key)." >&2
  exit 1
fi
set -a
# shellcheck disable=SC1091
source .env.production
set +a
export EXPO_PUBLIC_HOSTED_SUPABASE_URL="$EXPO_PUBLIC_SUPABASE_URL"
export EXPO_PUBLIC_HOSTED_SUPABASE_PUBLISHABLE_KEY="$EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY"
echo "Using the hosted Supabase project: $EXPO_PUBLIC_HOSTED_SUPABASE_URL"
# --clear so code bundled for the local project isn't reused.
exec npx expo start --clear "$@"
