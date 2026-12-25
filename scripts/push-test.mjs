// Lists the phones registered for push in the LOCAL database, and can send them a test
// notification through Expo's real push service.
//
//   node scripts/push-test.mjs                 list registered phones
//   node scripts/push-test.mjs send            send a test notification to every one
//   node scripts/push-test.mjs send <email>    only to that person's phones
//
// Needs `npm run db:start`. Always uses local Supabase, whatever .env.local points at.
import { execFileSync } from 'node:child_process';

import { createClient } from '@supabase/supabase-js';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
// Accounts the integration tests create, with made-up tokens. Never shown or sent to.
const TEST_ACCOUNT = /^test-.*@example\.com$/;

const local = JSON.parse(
  execFileSync('npx', ['supabase', 'status', '-o', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }),
);
const admin = createClient(local.API_URL, local.SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function registeredPhones() {
  const { data: tokens, error } = await admin.from('push_tokens').select('token, user_id, updated_at');
  if (error) throw error;
  const { data: users, error: usersError } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (usersError) throw usersError;
  const emails = new Map(users.users.map((user) => [user.id, user.email]));
  return tokens
    .map((row) => ({ ...row, email: emails.get(row.user_id) ?? '(unknown user)' }))
    .filter((phone) => !TEST_ACCOUNT.test(phone.email));
}

const [command, onlyEmail] = process.argv.slice(2);
let phones = await registeredPhones();
if (onlyEmail) phones = phones.filter((phone) => phone.email === onlyEmail.toLowerCase());

if (phones.length === 0) {
  console.log(
    onlyEmail
      ? `No phones registered for ${onlyEmail}.`
      : 'No phones registered. Open the development build, sign in, and switch on a notification.',
  );
  process.exit(0);
}

for (const phone of phones) {
  console.log(`${phone.email}  ${phone.token}  (registered ${phone.updated_at})`);
}

if (command === 'send') {
  const response = await fetch(EXPO_PUSH_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(
      phones.map((phone) => ({
        to: phone.token,
        title: 'Household Tracker',
        body: 'Test notification: push is working.',
        sound: 'default',
      })),
    ),
  });
  const result = await response.json();
  if (!response.ok) {
    console.error(`Expo answered ${response.status}:`, JSON.stringify(result));
    process.exit(1);
  }
  result.data.forEach((ticket, index) => {
    const outcome = ticket.status === 'ok' ? 'sent' : `failed: ${ticket.message}`;
    console.log(`${phones[index].email}: ${outcome}`);
  });
}
