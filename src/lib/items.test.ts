import {
  canEditItems,
  countStatuses,
  formatItemCount,
  formatStock,
  groceryList,
  type Item,
  itemStatus,
  nestSpots,
  parseCount,
  type Spot,
} from './items';

jest.mock('./supabase', () => ({ supabase: {} }));

describe('canEditItems', () => {
  it.each([
    ['owner', true],
    ['editor', true],
    ['viewer', false],
    [undefined, false],
  ] as const)('%s: %s', (role, expected) => {
    expect(canEditItems(role)).toBe(expected);
  });
});

describe('parseCount', () => {
  it.each([
    ['0', 0],
    [' 12 ', 12],
  ])('accepts %p', (text, expected) => {
    expect(parseCount(text)).toBe(expected);
  });

  it.each(['', '-1', '1.5', 'six'])('rejects %p', (text) => {
    expect(parseCount(text)).toBeNull();
  });
});

describe('formatStock', () => {
  it('shows a counter as its quantity, including zero', () => {
    expect(formatStock({ tracking_type: 'counter', quantity: 0, in_stock: null })).toBe('0');
  });

  it('shows a yes/no item as Yes or No', () => {
    expect(formatStock({ tracking_type: 'yes_no', quantity: null, in_stock: true })).toBe('Yes');
    expect(formatStock({ tracking_type: 'yes_no', quantity: null, in_stock: false })).toBe('No');
  });
});

describe('itemStatus', () => {
  const counter = (quantity: number, low_threshold: number | null = null, marked_low = false) =>
    ({ tracking_type: 'counter', quantity, in_stock: null, low_threshold, marked_low }) as const;
  const yesNo = (in_stock: boolean, marked_low = false) =>
    ({ tracking_type: 'yes_no', quantity: null, in_stock, low_threshold: null, marked_low }) as const;

  it.each([
    ['a counter at 0', counter(0), 'out'],
    ['a counter at 0 that is also marked low', counter(0, 2, true), 'out'],
    ['a counter at its threshold', counter(2, 2), 'low'],
    ['a counter below its threshold', counter(1, 2), 'low'],
    ['a counter above its threshold', counter(3, 2), 'ok'],
    ['a counter with no threshold', counter(1), 'ok'],
    ['a counter marked low', counter(10, null, true), 'low'],
    ['a yes/no set to no', yesNo(false), 'out'],
    ['a yes/no set to yes', yesNo(true), 'ok'],
    ['a yes/no marked low', yesNo(true, true), 'low'],
  ])('%s is %s', (_, item, expected) => {
    expect(itemStatus(item)).toBe(expected);
  });
});

describe('groceryList', () => {
  const item = (id: string, category_id: string, quantity: number, extra: Partial<Item> = {}) =>
    ({
      id,
      category_id,
      name: id,
      tracking_type: 'counter',
      quantity,
      in_stock: null,
      low_threshold: 2,
      marked_low: false,
      ...extra,
    }) as Item;
  const kitchen = { id: 'kitchen', name: 'Kitchen' } as never;
  const bathroom = { id: 'bathroom', name: 'Bathroom' } as never;

  it('groups out and low items by category, out first, and skips the rest', () => {
    const list = groceryList(
      [kitchen, bathroom],
      [
        item('Butter', 'kitchen', 1),
        item('Milk', 'kitchen', 0),
        item('Eggs', 'kitchen', 6),
        item('Apples', 'kitchen', 1),
        item('Soap', 'bathroom', 9),
      ],
    );
    expect(list.map((s) => [s.category.id, s.items.map((i) => i.name)])).toEqual([
      ['kitchen', ['Milk', 'Apples', 'Butter']],
    ]);
  });

  it('includes items marked low by hand', () => {
    const list = groceryList([bathroom], [item('Soap', 'bathroom', 9, { marked_low: true })]);
    expect(list[0].items.map((i) => i.name)).toEqual(['Soap']);
  });
});

describe('countStatuses', () => {
  it('counts how many items are out, low and fine', () => {
    const items = [0, 0, 1, 5].map(
      (quantity) => ({ tracking_type: 'counter', quantity, low_threshold: 1, marked_low: false }) as Item,
    );
    expect(countStatuses(items)).toEqual({ out: 2, low: 1, ok: 1 });
    expect(countStatuses([])).toEqual({ out: 0, low: 0, ok: 0 });
  });
});

describe('nestSpots', () => {
  const spot = (id: string, parent_id?: string | null) => ({ id, parent_id }) as Spot;

  it('puts inner spots under their outer one, in the order given', () => {
    const [fridge, fruit, pantry, vegetables] = [spot('f', null), spot('1', 'f'), spot('p', null), spot('2', 'f')];
    expect(nestSpots([fruit, fridge, pantry, vegetables])).toEqual([
      { spot: fridge, innerSpots: [fruit, vegetables] },
      { spot: pantry, innerSpots: [] },
    ]);
  });

  it('keeps an inner spot whose outer one is missing, and spots saved before inner ones existed', () => {
    const [orphan, old] = [spot('1', 'gone'), spot('2')];
    expect(nestSpots([orphan, old])).toEqual([
      { spot: orphan, innerSpots: [] },
      { spot: old, innerSpots: [] },
    ]);
  });
});

describe('formatItemCount', () => {
  it.each([
    [0, '0 items'],
    [1, '1 item'],
    [8, '8 items'],
  ])('%s: %s', (count, expected) => {
    expect(formatItemCount(count)).toBe(expected);
  });
});
