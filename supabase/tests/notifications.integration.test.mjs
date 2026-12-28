// Notifications end to end, against local Supabase with Edge Functions served
// (`npm run functions:serve`). A fake Expo push server stands in for real phones.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';

import { callFunction, signedInClient } from './helpers.mjs';

// Must match EXPO_PUSH_URL in supabase/functions/.env.test.
const FAKE_EXPO_PORT = 54399;
const received = [];
let server;

before(async () => {
  server = http.createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      const messages = JSON.parse(body);
      received.push(...messages);
      response.setHeader('Content-Type', 'application/json');
      response.end(
        JSON.stringify({
          data: messages.map((message) =>
            message.to.includes('uninstalled')
              ? { status: 'error', details: { error: 'DeviceNotRegistered' } }
              : { status: 'ok', id: 'ticket' },
          ),
        }),
      );
    });
  });
  // All interfaces, because the Edge Function reaches it from inside Docker.
  await new Promise((resolve) => server.listen(FAKE_EXPO_PORT, '0.0.0.0', resolve));
});

after(() => server.close());

async function rpc(client, name, args) {
  const { data, error } = await client.rpc(name, args);
  assert.equal(error, null);
  return data;
}

function uniqueToken(label) {
  return `ExponentPushToken[${label}-${Math.random().toString(36).slice(2)}]`;
}

// Polls, because the scheduled job may claim and send the change before this test's own call does.
// Gives up after `tries` rounds of 250 ms; checks that expect nothing use fewer.
async function messagesTo(token, { count = 1, tries = 40 } = {}) {
  for (let i = 0; i < tries; i++) {
    const found = received.filter((message) => message.to === token);
    if (found.length >= count) return found;
    await callFunction('send-notifications');
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return received.filter((message) => message.to === token);
}

async function householdWithMilk() {
  const owner = await signedInClient();
  const editor = await signedInClient();
  const householdId = await rpc(owner.client, 'create_household', {
    household_name: 'Home',
    member_display_name: 'Olive',
  });
  const invite = await rpc(owner.client, 'create_invite', {
    target_household: householdId,
    invite_role: 'editor',
  });
  await rpc(editor.client, 'join_household', { invite_code: invite.code, member_display_name: 'Ben' });
  const { data: category } = await owner.client
    .from('categories')
    .insert({ household_id: householdId, name: 'Kitchen' })
    .select()
    .single();
  const { data: milk } = await owner.client
    .from('items')
    .insert({ household_id: householdId, category_id: category.id, name: 'Milk', tracking_type: 'counter', quantity: 2 })
    .select()
    .single();
  const { data: members } = await owner.client.from('members').select('id, user_id');
  const memberOf = (person) => members.find((member) => member.user_id === person.user.id).id;
  return { owner, editor, householdId, milk, memberOf };
}

test('a follower hears when another member uses the last one', async () => {
  const { owner, editor, householdId, milk, memberOf } = await householdWithMilk();
  const ownerPhone = uniqueToken('owner');
  const editorPhone = uniqueToken('editor');
  await rpc(owner.client, 'register_push_token', { push_token: ownerPhone });
  await rpc(editor.client, 'register_push_token', { push_token: editorPhone });
  await owner.client.from('item_notifications').insert({ member_id: memberOf(owner), item_id: milk.id });
  await editor.client.from('item_notifications').insert({ member_id: memberOf(editor), item_id: milk.id });

  await rpc(editor.client, 'adjust_quantity', { target_item: milk.id, delta: -2 });

  const [message] = await messagesTo(ownerPhone);
  assert.ok(message, 'the owner was notified');
  assert.equal(message.title, 'Home');
  assert.equal(message.body, 'Milk ran out.');
  assert.deepEqual(message.data, { householdId, screen: 'grocery' });
  assert.deepEqual(await messagesTo(editorPhone, { tries: 8 }), [], 'the member who made the change was not');
});

test('forgets phones that no longer have the app', async () => {
  const { owner, editor, milk, memberOf } = await householdWithMilk();
  const gonePhone = uniqueToken('uninstalled');
  await rpc(owner.client, 'register_push_token', { push_token: gonePhone });
  await owner.client.from('item_notifications').insert({ member_id: memberOf(owner), item_id: milk.id });

  await rpc(editor.client, 'adjust_quantity', { target_item: milk.id, delta: -2 });
  assert.equal((await messagesTo(gonePhone)).length, 1);

  // Milk runs out again: the forgotten phone must not be sent anything this time.
  await rpc(editor.client, 'adjust_quantity', { target_item: milk.id, delta: 2 });
  await rpc(editor.client, 'adjust_quantity', { target_item: milk.id, delta: -2 });
  assert.equal((await messagesTo(gonePhone, { count: 2, tries: 8 })).length, 1);
});

test('only the service role can run it', async () => {
  const { owner } = await householdWithMilk();
  const { data } = await owner.client.auth.getSession();
  const response = await callFunction('send-notifications', data.session.access_token);
  assert.equal(response.status, 403);
});
