#!/usr/bin/env bash
# Installs a systemd user timer that runs `npm run db:backup` (the hosted database) once a day,
# catching up after the laptop was off or asleep, and shows a desktop notification if it fails.
#
#   scripts/install-backup-timer.sh            install or update it, and start the timer
#   scripts/install-backup-timer.sh remove     stop it and remove the units
#
# If the backup needs the database password, put SUPABASE_DB_PASSWORD=... in
# ~/.config/household-tracker/backup.env (created here, readable only by you).
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
UNITS="$HOME/.config/systemd/user"
ENV_FILE="$HOME/.config/household-tracker/backup.env"
NAME=household-tracker-backup

if [[ "${1:-}" == remove ]]; then
  systemctl --user disable --now "$NAME.timer" 2>/dev/null || true
  rm -f "$UNITS/$NAME.service" "$UNITS/$NAME.timer" "$UNITS/$NAME-failed.service"
  systemctl --user daemon-reload
  echo "Removed the backup timer. Backups already made are kept."
  exit 0
fi

mkdir -p "$UNITS" "$(dirname "$ENV_FILE")"
if [[ ! -f "$ENV_FILE" ]]; then
  (umask 077 && printf '%s\n' \
    '# Settings for the daily Household Tracker backup (scripts/install-backup-timer.sh).' \
    '# Uncomment and fill in if `npm run db:backup` asks for the database password:' \
    '# SUPABASE_DB_PASSWORD=' > "$ENV_FILE")
fi

cat > "$UNITS/$NAME.service" <<EOF
[Unit]
Description=Back up the Household Tracker database
OnFailure=$NAME-failed.service
StartLimitIntervalSec=2h
StartLimitBurst=4

[Service]
Type=oneshot
WorkingDirectory=$REPO
EnvironmentFile=-$ENV_FILE
Environment=PATH=$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin
# The laptop may have just woken up without a network yet: try again a few times.
Restart=on-failure
RestartSec=10min
ExecStart=$REPO/scripts/backup-db.sh
EOF

cat > "$UNITS/$NAME-failed.service" <<EOF
[Unit]
Description=Tell the user the Household Tracker backup failed

[Service]
Type=oneshot
ExecStart=/usr/bin/notify-send -u critical "Household Tracker backup failed" "See: journalctl --user -u $NAME"
EOF

cat > "$UNITS/$NAME.timer" <<EOF
[Unit]
Description=Back up the Household Tracker database daily

[Timer]
OnCalendar=*-*-* 12:00
# Runs at the next chance if the laptop was off or asleep at noon.
Persistent=true
RandomizedDelaySec=15min

[Install]
WantedBy=timers.target
EOF

systemctl --user daemon-reload
systemctl --user enable --now "$NAME.timer"
echo "Installed. Next run:"
systemctl --user list-timers "$NAME.timer" --no-pager | sed -n 2p
