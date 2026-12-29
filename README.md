# Household Tracker

A shared inventory app for iOS and Android, built with Expo and Supabase.

## Setup

You need Node 24 (see `.nvmrc`) and Docker.

```sh
npm install
npm run db:start               # starts local Supabase in Docker
cp .env.example .env.local     # then add the publishable key from `npx supabase status`
npm start                      # scan the QR code with Expo Go
```

On a physical phone, `127.0.0.1` points at the phone itself. Either:

- **Same Wi-Fi:** in `.env.local`, replace `127.0.0.1` with this computer's LAN IP address.
- **USB (Android):** keep `127.0.0.1` and run `npm run usb`, which forwards the phone's ports 8081 (Expo) and 54321 (Supabase) to this computer. Run it again after reconnecting the phone.

Restart Expo with `npx expo start -c` after changing `.env.local`, because the address is built into the app.

Local Supabase doesn't send real email. Read sign-in codes at http://127.0.0.1:54324.

To try the hosted project instead, for example to test real sign-in emails, run `npm run start:hosted`. It uses the values in `.env.production`. Setting them in the terminal doesn't work, because in development Expo lets `.env.local` override them. Switch back with `npx expo start -c`.

Run `npm run db:stop` when you're done. Your local data is kept.

## Checks

```sh
npm run typecheck
npm test                       # unit and component tests
npm run test:functions         # Edge Function logic
npm run test:integration       # real flows, always against local Supabase (needs db:start and functions:serve)
npx supabase test db           # database permission tests (needs db:start)
```

`npm run functions:serve` runs the Edge Functions locally until you stop it. It sends push messages to a fake Expo server that the integration tests start, never to real phones.

To apply new database migrations without losing local data, run `npx supabase migration up --local`.

## Notifications

When an item someone follows becomes low or out, the database queues a notification. Every 30 seconds a scheduled job calls the `send-notifications` Edge Function, but only if something is queued or a daily summary is due. The function sends through Expo Push.

The job reads the function's address and the service role key from Vault. Until both are set it does nothing, so set them once in each environment, in the SQL editor:

```sql
-- Local: the address is inside Docker. The key is SERVICE_ROLE_KEY from `npx supabase status`.
select vault.create_secret('http://kong:8000', 'project_url');
select vault.create_secret('<service role key>', 'service_role_key');

-- Hosted: deploy the function first with `npx supabase functions deploy send-notifications`.
select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
select vault.create_secret('<service role key from the dashboard>', 'service_role_key');
```

Pushes go through Expo's push service, which delivers to Android through Firebase. That needs the Expo project ID (in `app.json`), the project's `google-services.json` from Firebase (kept out of git), and the Firebase service-account key uploaded to Expo (`npx eas-cli credentials -p android`, then Google Service Account, then FCM V1).

## Database backups

`npm run db:backup` saves the hosted database into `~/Backups/household-tracker/hosted_<date>/`: `schema.sql.gz` (tables, functions, policies) and `data.sql.gz` (every row, including sign-in accounts). It keeps the newest 30 backups. The files hold everyone's email addresses, so only you can read them; keep any copy you make elsewhere (e.g. a cloud drive) private too. Sign-in sessions are left out, so after a restore everyone signs in again. The Vault secrets aren't included either.

It uses the linked project (`npx supabase link`) and may ask for the database password (Project Settings → Database). `BACKUP_TARGET=local` backs up the local database instead.

`npm run db:backup:schedule` installs a systemd user timer that backs up daily around noon, or at the next chance if the laptop was off. It retries a few times and shows a desktop notification if it still fails. For the timer, the password goes in `~/.config/household-tracker/backup.env` as `SUPABASE_DB_PASSWORD=...`. Check on it with `systemctl --user list-timers` and `journalctl --user -u household-tracker-backup`; `scripts/install-backup-timer.sh remove` uninstalls it.

To restore into a new Supabase project (or the same one, emptied):

1. Link it (`npx supabase link --project-ref <ref>`) and run `npx supabase db push`, which creates the tables and the scheduled job from the migrations.
2. Load the data, with triggers off so nothing is re-sent. `psql` comes with `postgresql-client`; the connection string is under Connect in the dashboard.
   ```sh
   (echo 'set session_replication_role = replica;'; zcat data.sql.gz) | psql "<connection string>"
   ```
3. Set up the rest again as described under Notifications: the Vault secrets, `npx supabase functions deploy send-notifications`, and in the dashboard, custom SMTP and the email template.

`schema.sql.gz` is a record of the exact schema at backup time, for when the migrations and the hosted database might differ.

## Invite website

Invite links (`https://household.dustshop.dev/join/<code>`) are served by the static site in `site/`, on Cloudflare Workers (`wrangler.jsonc`).

```sh
npm run site:dev      # preview at http://localhost:8787, e.g. /join/K7M2QXAB
npx wrangler login    # once per computer
npm run site:deploy   # publish
```

`site/.well-known/assetlinks.json` lets Android open invite links straight in the app (App Links). It must list the SHA-256 fingerprint of every key that signs a build you install: the release key and the shared debug key (and, if the app moves to Google Play, Play's app signing key). Android checks it when the app is installed; to check again later, run `adb shell pm verify-app-links --re-verify com.householdtracker.app`.

## Development build (Android)

Expo Go can't receive push notifications, so the app also runs as a development build: our own app, with Expo Go's live reload. It's built on this computer, not in Expo's cloud.

One-time setup: Java 17 in `~/.local/jdk/` and the Android SDK command-line tools in `~/Android/Sdk/` (or set `JAVA_HOME` and `ANDROID_HOME`), plus `google-services.json` in the project folder.

```sh
npm run android:build      # regenerates android/ from app.json, then compiles (first time: GBs of downloads)
npm run android:install    # installs it on the USB phone and forwards the ports
npx expo start             # then open "Household Tracker" on the phone, not Expo Go
```

Rebuild after adding a package with native code, or changing `app.json` (icons, splash, plugins). JavaScript changes just reload. `android/` is generated and not in git.

On networks with broken IPv6, Node commands that time out (`npx eas-cli`, `npx expo install`) work with `NODE_OPTIONS=--dns-result-order=ipv4first` in front. The build script sets this, and retries stalled downloads.

## Release build (Android)

Release builds are what other people install, from the site's download page. They talk to the hosted Supabase project (from `.env.production`) and are signed with the release key.

The release key lives outside the repo, in `~/.android-release/household-tracker/` (`release.jks` and `signing.properties`, which holds its password). **Back up both files together**, e.g. in a password manager. Without them, existing installs can't be updated and everyone has to reinstall. Its SHA-256 fingerprint is in `site/.well-known/assetlinks.json`.

To make a release:

1. Raise `expo.version` (shown to people, e.g. `1.0.1`) and `expo.android.versionCode` (a whole number that must go up every time) in `app.json`.
2. `npm run android:release` builds `dist/household-tracker-<version>-<versionCode>.apk`, for 64- and 32-bit phones.
3. Commit and push, then `npm run release:publish`. It makes the GitHub release `v<version>` with the APK as `household-tracker.apk`, which is where the site's download button points.

A release build and a development build are signed with different keys, so a phone can't have both: uninstall one before installing the other (`adb uninstall com.householdtracker.app`). Installing a newer release over an older one keeps the sign-in.

## Testing push notifications

With the development build installed and local Supabase running:

1. Run `npm run functions:serve:live` (not `functions:serve`, which sends to the integration tests' fake server).
2. In the app, open a household's Notifications screen and switch something on. Allow notifications when asked.
3. `npm run push:list` shows the phone's push token. `npm run push:test` sends it a test notification straight through Expo, which checks Firebase and Expo on their own.
4. For a real one, someone else has to make the change, since you're never notified about your own. Open the web version at http://localhost:8081, sign in with another email, join the household with an invite code, and make a followed item low or out. The phone should get a notification within about 30 seconds, and tapping it opens the grocery list.

Both scripts only look at local Supabase, and skip the accounts the integration tests create.

Don't put tests in `src/app`: Expo Router treats every file there as a screen.
