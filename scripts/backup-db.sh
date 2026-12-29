#!/usr/bin/env bash
# Backs up the hosted Supabase database: its schema and all data, including sign-in accounts,
# into a dated folder outside the repo. Keeps the newest $KEEP backups and deletes older ones.
#
#   npm run db:backup                     back up the hosted (linked) project
#   BACKUP_TARGET=local npm run db:backup back up the local database instead, e.g. to try it
#
# BACKUP_DIR defaults to ~/Backups/household-tracker; KEEP defaults to 30.
# Restoring is described in the README ("Database backups").
set -euo pipefail
cd "$(dirname "$0")/.."

BACKUP_DIR="${BACKUP_DIR:-$HOME/Backups/household-tracker}"
KEEP="${KEEP:-30}"
case "${BACKUP_TARGET:-hosted}" in
  hosted) TARGET=(--linked) ;;
  local) TARGET=(--local) ;;
  *) echo "BACKUP_TARGET must be hosted or local." >&2; exit 1 ;;
esac

# Live sign-in sessions and tokens could be used to act as someone, and are useless after a
# restore (people just sign in again), so they stay out of backups, as does the auth log.
EXCLUDE=auth.sessions,auth.refresh_tokens,auth.one_time_tokens,auth.flow_state,auth.mfa_amr_claims,auth.mfa_challenges,auth.audit_log_entries

# Accounts and emails are personal data: only this user can read the backups.
umask 077
STAMP="$(date +%Y-%m-%d_%H%M%S)"
OUT="$BACKUP_DIR/${BACKUP_TARGET:-hosted}_$STAMP"
mkdir -p "$OUT"
trap 'echo "Backup failed; removing $OUT" >&2; rm -rf "$OUT"' ERR

npx supabase db dump "${TARGET[@]}" -f "$OUT/schema.sql"
npx supabase db dump "${TARGET[@]}" --data-only --use-copy -x "$EXCLUDE" -f "$OUT/data.sql"
# An empty or tiny data file means something went wrong, even if the dump said it worked.
grep -q 'COPY "public"."households"' "$OUT/data.sql" || { echo "The data dump has no households table." >&2; false; }
gzip "$OUT/schema.sql" "$OUT/data.sql"
trap - ERR

echo "Backed up to $OUT ($(du -sh "$OUT" | cut -f1))"

# Only folders this script made are ever deleted.
mapfile -t old < <(ls -1d "$BACKUP_DIR/${BACKUP_TARGET:-hosted}"_* 2>/dev/null | sort | head -n "-$KEEP")
for dir in "${old[@]}"; do
  rm -rf "$dir"
  echo "Removed old backup $dir"
done
