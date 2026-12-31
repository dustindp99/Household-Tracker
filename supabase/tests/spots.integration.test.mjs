// Spots inside a category, as real signed-in users against local Supabase (`npm run db:start`).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { signedInClient } from './helpers.mjs';

async function ok(request) {
  const { data, error } = await request;
  assert.equal(error, null);
  return data;
}

async function householdWithSpot() {
  const owner = await signedInClient();
  const editor = await signedInClient();
  const householdId = await ok(
    owner.client.rpc('create_household', { household_name: 'Home', member_display_name: 'Olive' }),
  );
  const invite = await ok(
    owner.client.rpc('create_invite', { target_household: householdId, invite_role: 'editor' }),
  );
  await ok(editor.client.rpc('join_household', { invite_code: invite.code, member_display_name: 'Ben' }));
  const add = (table, row) =>
    ok(editor.client.from(table).insert({ household_id: householdId, ...row }).select().single());
  const kitchen = await add('categories', { name: 'Kitchen' });
  const bathroom = await add('categories', { name: 'Bathroom' });
  const fridge = await add('spots', { category_id: kitchen.id, name: 'Fridge' });
  const eggs = await add('items', {
    category_id: kitchen.id,
    spot_id: fridge.id,
    name: 'Eggs',
    tracking_type: 'counter',
    quantity: 6,
  });
  return { owner, editor, householdId, kitchen, bathroom, fridge, eggs };
}

test('app version 1.0.0 can rename and move an item that is in a spot', async () => {
  const { editor, kitchen, bathroom, fridge, eggs } = await householdWithSpot();
  // Exactly what 1.0.0 sends when an item is saved: always the category, never a spot.
  const saveFrom100 = (changes) =>
    ok(editor.client.from('items').update({ low_threshold: 2, ...changes }).eq('id', eggs.id).select('id'));
  const place = () =>
    ok(editor.client.from('items').select('name, category_id, spot_id').eq('id', eggs.id).single());

  assert.equal((await saveFrom100({ name: 'Large eggs', category_id: kitchen.id })).length, 1);
  assert.deepEqual(await place(), { name: 'Large eggs', category_id: kitchen.id, spot_id: fridge.id });

  assert.equal((await saveFrom100({ name: 'Large eggs', category_id: bathroom.id })).length, 1);
  assert.deepEqual(await place(), { name: 'Large eggs', category_id: bathroom.id, spot_id: null });
});

test('members hear about changes to spots', async (t) => {
  const { owner, editor, householdId, fridge } = await householdWithSpot();
  t.after(async () => {
    await owner.client.removeAllChannels();
    owner.client.realtime.disconnect();
  });
  const messages = [];
  await owner.client.realtime.setAuth();
  const channel = owner.client.channel(`household:${householdId}`, { config: { private: true } });
  channel.on('broadcast', { event: '*' }, (message) => messages.push(message));
  const status = await new Promise((resolve) => channel.subscribe((s) => s !== 'CLOSED' && resolve(s)));
  assert.equal(status, 'SUBSCRIBED');

  await ok(editor.client.from('spots').update({ name: 'Big fridge' }).eq('id', fridge.id));
  // Up to 10 seconds: Realtime can be slow while the other test files run alongside.
  for (let i = 0; i < 100 && messages.length === 0; i++) await new Promise((resolve) => setTimeout(resolve, 100));

  assert.equal(messages.length, 1);
  assert.equal(messages[0].event, 'UPDATE');
  assert.deepEqual(messages[0].payload, { table: 'spots', id: fridge.id });
});
