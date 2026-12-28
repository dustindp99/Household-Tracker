// Grocery list import, as a real signed-in editor against local Supabase (`npm run db:start`).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { signedInClient } from './helpers.mjs';

test('an import restocks items, adds new ones and remembers hand-picked lines', async () => {
  const { client } = await signedInClient();
  const { data: householdId } = await client.rpc('create_household', {
    household_name: 'Home',
    member_display_name: 'Olive',
  });
  const { data: category } = await client
    .from('categories')
    .insert({ household_id: householdId, name: 'Kitchen' })
    .select()
    .single();
  const { data: milk } = await client
    .from('items')
    .insert({ household_id: householdId, category_id: category.id, name: 'Milk', tracking_type: 'counter', quantity: 0 })
    .select()
    .single();

  const { data, error } = await client.rpc('apply_import', {
    target_household: householdId,
    lines: [
      { item_id: milk.id, quantity: 2, alias: '2% milk gal' },
      { new_item: { category_id: category.id, name: 'Limes', tracking_type: 'counter' }, quantity: 4, alias: null },
    ],
  });
  assert.equal(error, null);
  assert.equal(data, 2);

  const { data: items } = await client.from('items').select('name, quantity').order('name');
  assert.deepEqual(items, [
    { name: 'Limes', quantity: 4 },
    { name: 'Milk', quantity: 2 },
  ]);
  const { data: aliases } = await client.from('item_aliases').select('alias, item_id');
  assert.deepEqual(aliases, [{ alias: '2% milk gal', item_id: milk.id }]);
});
