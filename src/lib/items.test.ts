import {
  canEditItems,
  countStatuses,
  createSpot,
  formatItemCount,
  formatStock,
  formatToBuy,
  groceryList,
  type Item,
  itemStatus,
  nestSpots,
  parseCount,
  type Spot,
  stockLevel,
  updateSpot,
} from './items';

// The real client with a stand-in for the network, so tests can check exactly what's sent.
const mockFetch = jest.fn();
jest.mock('./supabase', () => ({
  supabase: jest.requireActual('@supabase/supabase-js').createClient('http://localhost', 'key', {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: (...request: unknown[]) => mockFetch(...request) },
  }),
}));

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

describe('stockLevel', () => {
  const counter = { tracking_type: 'counter', in_stock: null, low_threshold: 1, marked_low: false } as const;
  const ok = { ...counter, quantity: 5 };
  const low = { ...counter, quantity: 1 };
  const out = { ...counter, quantity: 0 };

  it.each([
    ['no items', [], 'half-full'],
    ['one item that is fine', [ok], 'full'],
    ['several items that are fine', [ok, ok, ok], 'full'],
    ['one item that is low', [low], 'empty'],
    ['one of two low', [ok, low], 'empty'],
    ['one of three out', [ok, ok, out], 'half-full'],
    ['just under half low or out', [ok, ok, ok, low, out], 'half-full'],
    ['exactly half low or out', [ok, ok, low, out], 'empty'],
    ['just over half low or out', [ok, ok, low, low, out], 'empty'],
    ['everything out', [out, out], 'empty'],
  ] as const)('%s', (_, items, expected) => {
    expect(stockLevel([...items])).toBe(expected);
  });
});

describe('formatToBuy', () => {
  it.each([
    [0, 'All stocked'],
    [1, '1 thing to buy'],
    [3, '3 things to buy'],
  ])('%s: %s', (toBuy, expected) => {
    expect(formatToBuy(toBuy)).toBe(expected);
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

describe('saving a spot', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    mockFetch.mockImplementation(async () => new Response('[{"id":"s1"}]', { status: 200 }));
  });

  function sent() {
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, { method, body }] = mockFetch.mock.calls[0];
    return { method, path: new URL(url).pathname, id: new URL(url).searchParams.get('id'), body: JSON.parse(body) };
  }

  it.each([
    ['inside another spot', 's2'],
    ['directly in the category', null],
  ])('adds one %s', async (_, parentId) => {
    await createSpot({ household_id: 'h1', category_id: 'c1', parent_id: parentId, name: ' Drawer ' });
    expect(sent()).toMatchObject({
      method: 'POST',
      path: '/rest/v1/spots',
      body: { household_id: 'h1', category_id: 'c1', parent_id: parentId, name: 'Drawer' },
    });
  });

  // toStrictEqual, so a rename that also sent a place would fail.
  it.each([
    ['moves one into another spot', { name: 'Drawer', parent_id: 's2' }],
    ['moves one out to the category', { name: 'Drawer', parent_id: null }],
    ['renames one without sending a place', { name: 'Drawer' }],
  ])('%s', async (_, changes) => {
    await updateSpot('s1', { ...changes, name: ' Drawer ' });
    expect(sent()).toStrictEqual({ method: 'PATCH', path: '/rest/v1/spots', id: 'eq.s1', body: changes });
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
