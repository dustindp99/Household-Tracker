import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import ItemScreen from '@/app/household/[id]/item';
import { createItem, listCategories, listItems, listSpots, updateItem } from '@/lib/items';

let mockParams: Record<string, string> = {};

jest.mock('expo-router', () => ({
  router: { back: jest.fn() },
  useLocalSearchParams: () => mockParams,
}));
jest.mock('@/lib/households', () => ({ errorMessage: () => 'That name is already in use.' }));
jest.mock('@/lib/items', () => ({
  ...jest.requireActual('@/lib/items'),
  createItem: jest.fn(),
  deleteItem: jest.fn(),
  listCategories: jest.fn(),
  listItems: jest.fn(),
  listSpots: jest.fn(),
  updateItem: jest.fn(),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const eggs = {
  id: 'i1',
  category_id: 'c1',
  spot_id: null as string | null,
  name: 'Eggs',
  tracking_type: 'counter',
  quantity: 6,
  in_stock: null,
  low_threshold: 2,
  marked_low: false,
};

async function renderScreen(params: Record<string, string>) {
  mockParams = { id: 'h1', ...params };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await render(
    <QueryClientProvider client={client}>
      <ItemScreen />
    </QueryClientProvider>,
  );
  await screen.findByLabelText('Item name');
  return client;
}

beforeEach(() => {
  jest.clearAllMocks();
  (listCategories as jest.Mock).mockResolvedValue([
    { id: 'c1', name: 'Kitchen' },
    { id: 'c2', name: 'Bathroom' },
  ]);
  (listSpots as jest.Mock).mockResolvedValue([]);
  (listItems as jest.Mock).mockResolvedValue([eggs]);
  (createItem as jest.Mock).mockResolvedValue(undefined);
  (updateItem as jest.Mock).mockResolvedValue(undefined);
});

it('creates an empty counter by default', async () => {
  await renderScreen({ categoryId: 'c1' });
  await fireEvent.changeText(screen.getByLabelText('Item name'), 'Milk');
  await fireEvent.press(screen.getByText('Save'));
  expect(createItem).toHaveBeenCalledWith({
    household_id: 'h1',
    category_id: 'c1',
    spot_id: null,
    name: 'Milk',
    tracking_type: 'counter',
    quantity: 0,
    in_stock: null,
    low_threshold: null,
    marked_low: false,
  });
  expect(router.back).toHaveBeenCalled();
});

it('creates a yes/no item that is out of stock', async () => {
  await renderScreen({ categoryId: 'c2' });
  await fireEvent.changeText(screen.getByLabelText('Item name'), 'Dish soap');
  await fireEvent.press(screen.getByText('Yes/No'));
  await fireEvent.press(screen.getByText("No, we're out"));
  await fireEvent.press(screen.getByText('Save'));
  expect(createItem).toHaveBeenCalledWith(
    expect.objectContaining({
      category_id: 'c2',
      tracking_type: 'yes_no',
      quantity: null,
      in_stock: false,
      low_threshold: null,
    }),
  );
});

it.each([
  ['Quantity', 'six'],
  ['Low threshold', '0'],
])('refuses to save with an invalid %s', async (label, value) => {
  await renderScreen({ categoryId: 'c1' });
  await fireEvent.changeText(screen.getByLabelText('Item name'), 'Milk');
  await fireEvent.changeText(screen.getByLabelText(label), value);
  await fireEvent.press(screen.getByText('Save'));
  expect(createItem).not.toHaveBeenCalled();
});

it('leaves stock, category and spot out of the update when only the name changed', async () => {
  await renderScreen({ itemId: 'i1' });
  await fireEvent.changeText(screen.getByLabelText('Item name'), 'Free-range eggs');
  await fireEvent.press(screen.getByText('Save'));
  expect(updateItem).toHaveBeenCalledWith('i1', {
    name: 'Free-range eggs',
    low_threshold: 2,
  });
});

it('includes the quantity when it was edited, and can move categories', async () => {
  await renderScreen({ itemId: 'i1' });
  await fireEvent.changeText(screen.getByLabelText('Quantity'), '12');
  await fireEvent.press(screen.getByText('Bathroom'));
  await fireEvent.press(screen.getByText('Save'));
  expect(updateItem).toHaveBeenCalledWith(
    'i1',
    expect.objectContaining({ quantity: 12, category_id: 'c2', spot_id: null }),
  );
});

it('does not offer changing the tracking type on an existing item', async () => {
  await renderScreen({ itemId: 'i1' });
  expect(screen.queryByText('Yes/No')).toBeNull();
});

it('stays on the form and explains when saving fails', async () => {
  (createItem as jest.Mock).mockRejectedValue({ code: '23505' });
  await renderScreen({ categoryId: 'c1' });
  await fireEvent.changeText(screen.getByLabelText('Item name'), 'Eggs');
  await fireEvent.press(screen.getByText('Save'));
  expect(await screen.findByText('That name is already in use.')).toBeTruthy();
  expect(router.back).not.toHaveBeenCalled();
});

it('adds an item as running low, which puts it on the grocery list', async () => {
  await renderScreen({ categoryId: 'c1' });
  await fireEvent.changeText(screen.getByLabelText('Item name'), 'Dish soap');
  await fireEvent.press(screen.getByText('Yes/No'));
  await fireEvent(screen.getByLabelText('Running low'), 'valueChange', true);
  await fireEvent.press(screen.getByText('Save'));
  expect(createItem).toHaveBeenCalledWith(
    expect.objectContaining({ name: 'Dish soap', in_stock: true, marked_low: true }),
  );
});

it('clears a running-low mark by hand', async () => {
  (listItems as jest.Mock).mockResolvedValue([{ ...eggs, marked_low: true }]);
  await renderScreen({ itemId: 'i1' });
  await fireEvent(screen.getByLabelText('Running low'), 'valueChange', false);
  await fireEvent.press(screen.getByText('Save'));
  expect(updateItem).toHaveBeenCalledWith('i1', expect.objectContaining({ marked_low: false }));
});

it('hides the running-low switch for an item that is out', async () => {
  await renderScreen({ categoryId: 'c1' });
  expect(screen.queryByLabelText('Running low')).toBeNull();
  await fireEvent.changeText(screen.getByLabelText('Quantity'), '3');
  expect(screen.getByLabelText('Running low')).toBeTruthy();
});

describe('spots', () => {
  beforeEach(() => {
    (listSpots as jest.Mock).mockResolvedValue([
      { id: 's1', category_id: 'c1', name: 'Fridge' },
      { id: 's2', category_id: 'c1', name: 'Pantry' },
      { id: 's3', category_id: 'c2', name: 'Cabinet' },
    ]);
  });

  const isChosen = (name: string) => screen.getByRole('radio', { name }).props.accessibilityState.selected;

  it('offers only the spots in the chosen category, starting with none', async () => {
    await renderScreen({ categoryId: 'c1' });
    expect(screen.getByText('Spot (optional)')).toBeTruthy();
    expect(isChosen('No spot')).toBe(true);
    expect(screen.getByText('Fridge')).toBeTruthy();
    expect(screen.queryByText('Cabinet')).toBeNull();
  });

  it('starts with the spot that Add item was pressed in', async () => {
    await renderScreen({ categoryId: 'c1', spotId: 's2' });
    expect(isChosen('Pantry')).toBe(true);
    await fireEvent.changeText(screen.getByLabelText('Item name'), 'Rice');
    await fireEvent.press(screen.getByText('Save'));
    expect(createItem).toHaveBeenCalledWith(expect.objectContaining({ category_id: 'c1', spot_id: 's2' }));
  });

  it.each([
    ['into another spot', 'Pantry', 's2'],
    ['out of its spot', 'No spot', null],
  ])('moves an item %s', async (_, choice, spotId) => {
    (listItems as jest.Mock).mockResolvedValue([{ ...eggs, spot_id: 's1' }]);
    await renderScreen({ itemId: 'i1' });
    expect(isChosen('Fridge')).toBe(true);
    await fireEvent.press(screen.getByText(choice));
    await fireEvent.press(screen.getByText('Save'));
    expect(updateItem).toHaveBeenCalledWith(
      'i1',
      expect.objectContaining({ category_id: 'c1', spot_id: spotId }),
    );
  });

  it('clears the spot when the category changes, even if it is changed back', async () => {
    (listItems as jest.Mock).mockResolvedValue([{ ...eggs, spot_id: 's1' }]);
    await renderScreen({ itemId: 'i1' });
    await fireEvent.press(screen.getByText('Bathroom'));
    await fireEvent.press(screen.getByText('Kitchen'));
    expect(isChosen('No spot')).toBe(true);
    await fireEvent.press(screen.getByText('Bathroom'));
    await fireEvent.press(screen.getByText('Save'));
    expect(updateItem).toHaveBeenCalledWith(
      'i1',
      expect.objectContaining({ category_id: 'c2', spot_id: null }),
    );
  });

  it('keeps the spot when the same category is pressed again', async () => {
    await renderScreen({ categoryId: 'c1', spotId: 's1' });
    await fireEvent.press(screen.getByText('Kitchen'));
    expect(isChosen('Fridge')).toBe(true);
  });

  it('hides the choice when the category has no spots', async () => {
    (listSpots as jest.Mock).mockResolvedValue([{ id: 's3', category_id: 'c2', name: 'Cabinet' }]);
    await renderScreen({ categoryId: 'c1' });
    expect(screen.queryByText('Spot (optional)')).toBeNull();
    await fireEvent.press(screen.getByText('Bathroom'));
    expect(screen.getByText('Cabinet')).toBeTruthy();
  });

  it('names the outer spot of an inner one, and lists it right after', async () => {
    (listSpots as jest.Mock).mockResolvedValue([
      { id: 's1', category_id: 'c1', parent_id: null, name: 'Fridge' },
      { id: 's4', category_id: 'c1', parent_id: 's1', name: 'Fruit drawer' },
      { id: 's2', category_id: 'c1', parent_id: null, name: 'Pantry' },
      { id: 's5', category_id: 'c1', parent_id: 's1', name: 'Vegetable drawer' },
    ]);
    await renderScreen({ categoryId: 'c1', spotId: 's5' });
    expect(screen.getAllByText(/^(No spot|Fridge.*|Pantry|.*drawer)$/).map((label) => label.props.children)).toEqual([
      'No spot',
      'Fridge',
      'Fridge > Fruit drawer',
      'Fridge > Vegetable drawer',
      'Pantry',
    ]);
    expect(isChosen('Fridge > Vegetable drawer')).toBe(true);
    await fireEvent.press(screen.getByText('Fridge > Fruit drawer'));
    await fireEvent.changeText(screen.getByLabelText('Item name'), 'Apples');
    await fireEvent.press(screen.getByText('Save'));
    expect(createItem).toHaveBeenCalledWith(expect.objectContaining({ category_id: 'c1', spot_id: 's4' }));
  });

  // Another member's change arriving while the form is open.
  async function receive(client: QueryClient, { items, spots }: { items?: object[]; spots?: object[] }) {
    if (items) (listItems as jest.Mock).mockResolvedValue(items);
    if (spots) (listSpots as jest.Mock).mockResolvedValue(spots);
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['households', 'h1'] });
      // React Query tells the screen about new data just after the request finishes.
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  it.each([
    ['into a spot', null, { spot_id: 's1' }, 'Fridge'],
    ['out of its spot', 's1', { spot_id: null }, 'No spot'],
    ['to another category', 's1', { category_id: 'c2', spot_id: 's3' }, 'Cabinet'],
  ])('does not undo another member moving the item %s', async (_, spotId, move, nowIn) => {
    (listItems as jest.Mock).mockResolvedValue([{ ...eggs, spot_id: spotId }]);
    const client = await renderScreen({ itemId: 'i1' });
    await receive(client, { items: [{ ...eggs, ...move }] });
    expect(isChosen(nowIn)).toBe(true);
    await fireEvent.changeText(screen.getByLabelText('Item name'), 'Large eggs');
    await fireEvent.press(screen.getByText('Save'));
    expect(updateItem).toHaveBeenCalledWith('i1', { name: 'Large eggs', low_threshold: 2 });
  });

  it('saves the place chosen here even if another member moved the item', async () => {
    const client = await renderScreen({ itemId: 'i1' });
    await fireEvent.press(screen.getByText('Pantry'));
    await receive(client, { items: [{ ...eggs, category_id: 'c2', spot_id: 's3' }] });
    expect(isChosen('Pantry')).toBe(true);
    await fireEvent.press(screen.getByText('Save'));
    expect(updateItem).toHaveBeenCalledWith(
      'i1',
      expect.objectContaining({ category_id: 'c1', spot_id: 's2' }),
    );
  });

  it('sends no place when the choice is changed back', async () => {
    (listItems as jest.Mock).mockResolvedValue([{ ...eggs, spot_id: 's1' }]);
    await renderScreen({ itemId: 'i1' });
    await fireEvent.press(screen.getByText('Pantry'));
    await fireEvent.press(screen.getByText('Fridge'));
    await fireEvent.press(screen.getByText('Save'));
    expect(updateItem).toHaveBeenCalledWith('i1', { name: 'Eggs', low_threshold: 2 });
  });

  const withoutPantry = [{ id: 's1', category_id: 'c1', name: 'Fridge' }];

  it('saves without a chosen spot that has since been deleted', async () => {
    (listItems as jest.Mock).mockResolvedValue([{ ...eggs, spot_id: 's1' }]);
    const client = await renderScreen({ itemId: 'i1' });
    await fireEvent.press(screen.getByText('Pantry'));
    await receive(client, { spots: withoutPantry });
    expect(isChosen('No spot')).toBe(true);
    await fireEvent.press(screen.getByText('Save'));
    expect(updateItem).toHaveBeenCalledWith(
      'i1',
      expect.objectContaining({ category_id: 'c1', spot_id: null }),
    );
  });

  it('adds an item without a spot that has since been deleted', async () => {
    const client = await renderScreen({ categoryId: 'c1', spotId: 's2' });
    await receive(client, { spots: withoutPantry });
    expect(isChosen('No spot')).toBe(true);
    await fireEvent.changeText(screen.getByLabelText('Item name'), 'Rice');
    await fireEvent.press(screen.getByText('Save'));
    expect(createItem).toHaveBeenCalledWith(expect.objectContaining({ category_id: 'c1', spot_id: null }));
  });
});
