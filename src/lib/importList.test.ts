import type { Item } from './items';
import { importPayload, matchLine, parseLine, parseList, parseQuantity, reviewLines } from './importList';

jest.mock('./supabase', () => ({ supabase: {} }));

describe('parseLine', () => {
  it.each([
    ['milk', 'milk', 1],
    ['2 milk', 'milk', 2],
    ['2x milk', 'milk', 2],
    ['2 x Milk', 'Milk', 2],
    ['milk x2', 'milk', 2],
    ['milk x 2', 'milk', 2],
    ['eggs (12)', 'eggs', 12],
    ['Paper towels 3', 'Paper towels', 3],
    ['- 2 limes', 'limes', 2],
    ['* bread', 'bread', 1],
    ['• Tea', 'Tea', 1],
    ['- [x] butter', 'butter', 1],
    ['[ ] jam', 'jam', 1],
    ['1. 6 apples', 'apples', 6],
    ['3) rice', 'rice', 1],
    ['2 lb chicken', 'chicken', 1],
    ['1.5kg of rice', 'rice', 1],
    ['chicken breast 2 lbs', 'chicken breast', 1],
    ['2% milk', '2% milk', 1],
    ['7up', '7up', 1],
    ['Vitamin B12', 'Vitamin B12', 1],
    ['  coffee ,  ', 'coffee', 1],
    ['5000 napkins', 'napkins', 1000],
    ['0 tomatoes', 'tomatoes', 1],
  ])('%p -> %p x %p', (text, name, quantity) => {
    expect(parseLine(text)).toEqual({ text: text.trim(), name, quantity });
  });

  it.each(['', '   ', '-', '* ', '---', '[x]'])('skips %p', (text) => {
    expect(parseLine(text)).toBeNull();
  });
});

it('parses a pasted list, line by line', () => {
  expect(parseList('Milk\r\n\n- 2 eggs\n').map((line) => [line.name, line.quantity])).toEqual([
    ['Milk', 1],
    ['eggs', 2],
  ]);
});

const item = (id: string, name: string, category_id = 'kitchen', tracking_type = 'counter') =>
  ({ id, name, category_id, tracking_type }) as Item;
const items = [
  item('milk', 'Milk'),
  item('eggs', 'Eggs'),
  item('berries', 'Berries'),
  item('dishes', 'Dish brushes'),
  item('soap-k', 'Soap'),
  item('soap-b', 'Soap', 'bathroom'),
];

describe('matchLine', () => {
  it('matches names whatever the case and spacing', () => {
    expect(matchLine('  MILK ', items, [])).toEqual({ itemId: 'milk', how: 'name' });
  });

  it('matches singular and plural', () => {
    expect(matchLine('egg', items, [])).toEqual({ itemId: 'eggs', how: 'name' });
    expect(matchLine('berry', items, [])).toEqual({ itemId: 'berries', how: 'name' });
    expect(matchLine('dish brush', items, [])).toEqual({ itemId: 'dishes', how: 'name' });
  });

  it('matches remembered lines', () => {
    expect(matchLine('2% Milk  Gal', items, [{ alias: '2% milk gal', item_id: 'milk' }])).toEqual({
      itemId: 'milk',
      how: 'alias',
    });
  });

  it('ignores aliases for items that are gone', () => {
    expect(matchLine('oat drink', items, [{ alias: 'oat drink', item_id: 'deleted' }])).toBeNull();
  });

  it('leaves a name shared by two categories for the member to pick', () => {
    expect(matchLine('soap', items, [])).toBeNull();
  });

  it('does not guess at partial matches', () => {
    expect(matchLine('milk chocolate', items, [])).toBeNull();
  });
});

it('builds review lines, skipping unmatched ones by default', () => {
  const lines = reviewLines('2 milk\ndragon fruit', items, []);
  expect(lines.map((line) => [line.name, line.quantity, line.choice])).toEqual([
    ['milk', '2', { kind: 'item', itemId: 'milk', picked: false }],
    ['dragon fruit', '1', { kind: 'skip' }],
  ]);
});

it.each([
  ['1', 1],
  [' 12 ', 12],
  ['1000', 1000],
  ['0', null],
  ['1001', null],
  ['1.5', null],
  ['', null],
])('parseQuantity(%p) is %p', (text, expected) => {
  expect(parseQuantity(text)).toBe(expected);
});

describe('importPayload', () => {
  const line = (name: string, choice: object, quantity = '1') =>
    ({ key: name, text: name, name, quantity, choice }) as never;

  it('sends matched, picked and new lines, and leaves out skipped ones', () => {
    expect(
      importPayload(
        [
          line('milk', { kind: 'item', itemId: 'milk', picked: false }, '2'),
          line('2% milk gal', { kind: 'item', itemId: 'milk', picked: true }),
          line('Eggs', { kind: 'item', itemId: 'eggs', picked: true }),
          line('dragon fruit', { kind: 'skip' }),
          line('lime', { kind: 'new', name: 'Limes ', categoryId: 'kitchen', trackingType: 'counter' }, '4'),
          line('Foil', { kind: 'new', name: 'foil', categoryId: 'kitchen', trackingType: 'yes_no' }),
        ],
        items,
      ),
    ).toEqual([
      { item_id: 'milk', quantity: 2, alias: null },
      { item_id: 'milk', quantity: 1, alias: '2% milk gal' },
      { item_id: 'eggs', quantity: 1, alias: null },
      {
        new_item: { category_id: 'kitchen', name: 'Limes', tracking_type: 'counter' },
        quantity: 4,
        alias: 'lime',
      },
      {
        new_item: { category_id: 'kitchen', name: 'foil', tracking_type: 'yes_no' },
        quantity: 1,
        alias: null,
      },
    ]);
  });
});
