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

test('spots stay one level deep when two members make changes at the same moment', async () => {
  const { owner, editor, householdId, kitchen } = await householdWithSpot();
  const spots = () => editor.client.from('spots');
  const row = { household_id: householdId, category_id: kitchen.id };
  const putInside = (member, id, parentId) =>
    member.client.from('spots').update({ parent_id: parentId }).eq('id', id).select('id').single();

  for (let round = 0; round < 5; round++) {
    const [a, b] = await ok(
      spots().insert([{ ...row, name: `A${round}` }, { ...row, name: `B${round}` }]).select(),
    );
    // One puts a new spot in A while the other puts A in B. Either is fine, but not both.
    const results = await Promise.all([
      owner.client.from('spots').insert({ ...row, name: 'Inner', parent_id: a.id }).select().single(),
      putInside(editor, a.id, b.id),
    ]);
    assert.deepEqual(results.map(({ error }) => error?.code).filter(Boolean), ['23503']);

    // Each puts one spot inside the other.
    const [c, d] = await ok(
      spots().insert([{ ...row, name: `C${round}` }, { ...row, name: `D${round}` }]).select(),
    );
    await Promise.all([putInside(owner, c.id, d.id), putInside(editor, d.id, c.id)]);
    const nested = await ok(spots().select('id').in('id', [c.id, d.id]).not('parent_id', 'is', null));
    assert.ok(nested.length <= 1, 'two spots ended up inside each other');
  }
});

test('deleting a spot moves its contents up, or changes nothing and says which name is taken', async () => {
  const { editor, householdId, kitchen, fridge, eggs } = await householdWithSpot();
  const add = (name, parentId) =>
    ok(
      editor.client
        .from('spots')
        .insert({ household_id: householdId, category_id: kitchen.id, name, parent_id: parentId })
        .select()
        .single(),
    );
  const drawer = await add('Drawer', fridge.id);
  const otherDrawer = await add('Drawer', null);
  const deleteFridge = () => editor.client.from('spots').delete().eq('id', fridge.id).select('id');
  const places = async () => ({
    eggs: (await ok(editor.client.from('items').select('spot_id').eq('id', eggs.id).single())).spot_id,
    drawer: (await ok(editor.client.from('spots').select('parent_id').eq('id', drawer.id).single())).parent_id,
  });

  // The app shows the name in "details".
  const { error } = await deleteFridge();
  assert.equal(error.message, 'spot_name_taken');
  assert.equal(error.details, 'Drawer');
  assert.deepEqual(await places(), { eggs: fridge.id, drawer: fridge.id });

  await ok(editor.client.from('spots').update({ name: 'Cutlery' }).eq('id', otherDrawer.id));
  assert.equal((await ok(deleteFridge())).length, 1);
  assert.deepEqual(await places(), { eggs: null, drawer: null });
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
