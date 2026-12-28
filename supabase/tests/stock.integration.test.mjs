// Stock changes and live sync, as real signed-in users against local Supabase (`npm run db:start`).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { signedInClient } from './helpers.mjs';

async function rpc(client, name, args) {
  const { data, error } = await client.rpc(name, args);
  assert.equal(error, null);
  return data;
}

async function householdWithEggs() {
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
  const { data: eggs } = await owner.client
    .from('items')
    .insert({ household_id: householdId, category_id: category.id, name: 'Eggs', tracking_type: 'counter', quantity: 0 })
    .select()
    .single();
  return { owner, editor, householdId, eggs };
}

// Resolves with the messages received on a household's channel, once it has joined or failed to.
// Disconnects when the test ends, pass or fail: an open socket would keep the test run from exiting.
async function listen(t, client, householdId, { isPrivate = true } = {}) {
  t.after(async () => {
    await client.removeAllChannels();
    client.realtime.disconnect();
  });
  const messages = [];
  await client.realtime.setAuth();
  const channel = client.channel(`household:${householdId}`, { config: { private: isPrivate } });
  channel.on('broadcast', { event: '*' }, (message) => messages.push(message));
  const status = await new Promise((resolve) => channel.subscribe((s) => s !== 'CLOSED' && resolve(s)));
  return { channel, status, messages };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('simultaneous taps from two members all count', async () => {
  const { owner, editor, eggs } = await householdWithEggs();
  await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      rpc(i % 2 ? owner.client : editor.client, 'adjust_quantity', { target_item: eggs.id, delta: 1 }),
    ),
  );
  const { data } = await owner.client.from('items').select('quantity').eq('id', eggs.id).single();
  assert.equal(data.quantity, 10);
});

test('members hear about changes, without the item data in the message', async (t) => {
  const { owner, editor, householdId, eggs } = await householdWithEggs();
  const member = await listen(t, editor.client, householdId);
  assert.equal(member.status, 'SUBSCRIBED');

  await rpc(owner.client, 'adjust_quantity', { target_item: eggs.id, delta: 3 });
  // Up to 10 seconds: Realtime can be slow while the other test files run alongside.
  for (let i = 0; i < 100 && member.messages.length === 0; i++) await wait(100);

  assert.equal(member.messages.length, 1);
  assert.equal(member.messages[0].event, 'UPDATE');
  assert.deepEqual(member.messages[0].payload, { table: 'items', id: eggs.id });
});

test('outsiders cannot listen in, on a private or public channel', async (t) => {
  const { owner, householdId, eggs } = await householdWithEggs();
  const outsider = await signedInClient();
  const asPrivate = await listen(t, outsider.client, householdId);
  assert.notEqual(asPrivate.status, 'SUBSCRIBED');
  // Same topic, so the private attempt has to go first or the client reuses its channel.
  await outsider.client.removeChannel(asPrivate.channel);
  const asPublic = await listen(t, outsider.client, householdId, { isPrivate: false });

  await rpc(owner.client, 'adjust_quantity', { target_item: eggs.id, delta: 1 });
  await wait(2000);

  assert.deepEqual(asPrivate.messages, []);
  assert.deepEqual(asPublic.messages, []);
});
