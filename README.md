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

On a physical phone, `127.0.0.1` points at the phone itself. In `.env.local`, replace it with this computer's LAN IP address, and restart Expo.

Local Supabase doesn't send real email. Read sign-in codes at http://127.0.0.1:54324.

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

Phones can't receive notifications yet. That needs a development build of the app and push credentials, which come later as their own step.

Don't put tests in `src/app`: Expo Router treats every file there as a screen.
