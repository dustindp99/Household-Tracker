import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  changeMessages,
  chunk,
  deadTokens,
  describeChanges,
  describeSummary,
  listNames,
  summaryMessages,
} from './messages.ts';

const tokens = new Map([
  ['olive', ['ExponentPushToken[olive-phone]', 'ExponentPushToken[olive-tablet]']],
  ['ben', ['ExponentPushToken[ben-phone]']],
]);

test('lists names in plain English, up to three', () => {
  assert.equal(listNames(['Milk']), 'Milk');
  assert.equal(listNames(['Milk', 'Eggs']), 'Milk and Eggs');
  assert.equal(listNames(['Milk', 'Eggs', 'Bread']), 'Milk, Eggs and Bread');
  assert.equal(listNames(['Milk', 'Eggs', 'Bread', 'Jam', 'Tea']), 'Milk, Eggs, Bread and 2 more');
});

test('describes what changed, out before low', () => {
  assert.equal(describeChanges(['Milk'], []), 'Milk ran out.');
  assert.equal(describeChanges([], ['Eggs']), 'Eggs is running low.');
  assert.equal(describeChanges(['Milk'], ['Eggs', 'Butter']), 'Milk ran out. Eggs and Butter are running low.');
});

test('describes a summary', () => {
  assert.equal(describeSummary(['Milk'], ['Eggs']), 'Out: Milk. Low: Eggs.');
  assert.equal(describeSummary([], ['Eggs', 'Tea']), 'Low: Eggs and Tea.');
});

test('combines changes into one notification per person per household, on every phone', () => {
  const messages = changeMessages(
    [
      { user_id: 'olive', household_id: 'h1', household_name: 'Home', item_name: 'Milk', status: 'out' },
      { user_id: 'olive', household_id: 'h1', household_name: 'Home', item_name: 'Eggs', status: 'low' },
      { user_id: 'olive', household_id: 'h2', household_name: 'Cabin', item_name: 'Wood', status: 'low' },
      { user_id: 'ben', household_id: 'h1', household_name: 'Home', item_name: 'Milk', status: 'out' },
      { user_id: 'nobody', household_id: 'h1', household_name: 'Home', item_name: 'Milk', status: 'out' },
    ],
    tokens,
  );
  assert.deepEqual(
    messages.map((m) => [m.to, m.title, m.body]),
    [
      ['ExponentPushToken[olive-phone]', 'Home', 'Milk ran out. Eggs is running low.'],
      ['ExponentPushToken[olive-tablet]', 'Home', 'Milk ran out. Eggs is running low.'],
      ['ExponentPushToken[olive-phone]', 'Cabin', 'Wood is running low.'],
      ['ExponentPushToken[olive-tablet]', 'Cabin', 'Wood is running low.'],
      ['ExponentPushToken[ben-phone]', 'Home', 'Milk ran out.'],
    ],
  );
  assert.deepEqual(messages[0].data, { householdId: 'h1', screen: 'grocery' });
});

test('builds summaries', () => {
  const [message] = summaryMessages(
    [{ user_id: 'ben', household_id: 'h1', household_name: 'Home', out_items: ['Milk'], low_items: [] }],
    tokens,
  );
  assert.equal(message.title, "Home: today's list");
  assert.equal(message.body, 'Out: Milk.');
});

test('sends at most 100 messages per request', () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.equal(chunk(Array.from({ length: 250 })).length, 3);
});

test('finds tokens for phones that are gone', () => {
  const messages = changeMessages(
    [{ user_id: 'olive', household_id: 'h1', household_name: 'Home', item_name: 'Milk', status: 'out' }],
    tokens,
  );
  const tickets = [
    { status: 'error', details: { error: 'DeviceNotRegistered' } },
    { status: 'ok' },
  ] as const;
  assert.deepEqual(deadTokens(messages, [...tickets]), ['ExponentPushToken[olive-phone]']);
});
