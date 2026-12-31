import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import InventoryScreen from '@/app/household/[id]';
import { getHousehold, listMembers } from '@/lib/households';
import { adjustQuantity, listCategories, listItems, listSpots, setInStock } from '@/lib/items';

let mockIsOnline = true;

jest.mock('expo-router', () => ({
  Link: ({ children }: { children: unknown }) => children,
  router: { push: jest.fn() },
  Stack: { Screen: () => null },
  useFocusEffect: jest.fn(),
  useLocalSearchParams: () => ({ id: 'h1' }),
}));
jest.mock('@/auth/AuthProvider', () => ({
  useAuth: () => ({ session: { user: { id: 'me' } } }),
}));
jest.mock('@/lib/households', () => ({
  errorMessage: () => 'Something went wrong.',
  getHousehold: jest.fn(),
  listMembers: jest.fn(),
}));
jest.mock('@/lib/items', () => ({
  ...jest.requireActual('@/lib/items'),
  adjustQuantity: jest.fn(),
  listCategories: jest.fn(),
  listItems: jest.fn(),
  listSpots: jest.fn(),
  setInStock: jest.fn(),
}));
// Every picture is the same in tests by default, so these tell them apart.
jest.mock('../../assets/hamster-full.png', () => ({ uri: 'full' }));
jest.mock('../../assets/hamster-half-full.png', () => ({ uri: 'half-full' }));
jest.mock('../../assets/hamster-empty.png', () => ({ uri: 'empty' }));
jest.mock('@/lib/useHouseholdSync', () => ({ useHouseholdSync: jest.fn() }));
jest.mock('@/lib/useIsOnline', () => ({ useIsOnline: () => mockIsOnline }));

beforeEach(() => {
  jest.clearAllMocks();
  mockIsOnline = true;
  (listSpots as jest.Mock).mockResolvedValue([]);
});
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

function testClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
}

const stock = { quantity: null, in_stock: null, low_threshold: null, marked_low: false };

const someItems = [
  { ...stock, id: 'i1', category_id: 'c1', name: 'Eggs', tracking_type: 'counter', quantity: 6 },
  { ...stock, id: 'i2', category_id: 'c1', name: 'Dish soap', tracking_type: 'yes_no', in_stock: false },
  {
    ...stock,
    id: 'i3',
    category_id: 'c2',
    name: 'Toothpaste',
    tracking_type: 'counter',
    quantity: 1,
    low_threshold: 1,
  },
];

async function renderAs(
  role: string | null,
  categories = [{ id: 'c1', name: 'Kitchen' }, { id: 'c2', name: 'Bathroom' }],
  moreItems: object[] = [],
  items: object[] = [...someItems, ...moreItems],
) {
  (getHousehold as jest.Mock).mockResolvedValue({ id: 'h1', name: 'Home' });
  (listMembers as jest.Mock).mockResolvedValue(role ? [{ user_id: 'me', role }] : []);
  (listCategories as jest.Mock).mockResolvedValue(categories);
  (listItems as jest.Mock).mockResolvedValue(items);
  const client = testClient();
  await render(
    <QueryClientProvider client={client}>
      <InventoryScreen />
    </QueryClientProvider>,
  );
  return client;
}

it('groups items under their categories and shows their stock to a viewer', async () => {
  await renderAs('viewer');
  expect(await screen.findByText('Kitchen')).toBeTruthy();
  expect(screen.getByText('Eggs')).toBeTruthy();
  expect(screen.getByText('6')).toBeTruthy();
  expect(screen.getByText('Dish soap')).toBeTruthy();
  expect(screen.getByText('No')).toBeTruthy();
});

it('labels items that are out or low', async () => {
  await renderAs('viewer', [
    { id: 'c1', name: 'Kitchen' },
    { id: 'c2', name: 'Bathroom' },
    { id: 'c3', name: 'Garage' },
  ]);
  await screen.findByText('Eggs');
  expect(screen.getAllByText('Out')).toHaveLength(1);
  expect(screen.getAllByText('Low')).toHaveLength(1);
  expect(screen.getByLabelText('Grocery list, 2 to buy')).toBeTruthy();
  expect(screen.getByText('No items yet.')).toBeTruthy();
});

it.each(['owner', 'editor'])('lets a %s add and edit', async (role) => {
  await renderAs(role);
  expect(await screen.findByText('Add category')).toBeTruthy();
  expect(screen.getByLabelText('Add item to Kitchen')).toBeTruthy();
  expect(screen.getByLabelText('Edit Kitchen')).toBeTruthy();
});

it('gives a viewer no editing controls', async () => {
  await renderAs('viewer');
  await screen.findByText('Kitchen');
  expect(screen.queryByText('Add category')).toBeNull();
  expect(screen.queryByLabelText('Add item to Kitchen')).toBeNull();
  expect(screen.queryByLabelText('Edit Kitchen')).toBeNull();
});

it('prompts an editor to add the first category', async () => {
  await renderAs('editor', []);
  expect(await screen.findByText(/Add a category/)).toBeTruthy();
});

it('shows a removed member that they have lost access', async () => {
  await renderAs(null);
  expect(await screen.findByText(/no longer have access/)).toBeTruthy();
});

it('keeps showing items when a refresh fails', async () => {
  const client = await renderAs('viewer');
  await screen.findByText('Eggs');
  (listItems as jest.Mock).mockRejectedValue(new Error('Network request failed'));
  await act(() => client.refetchQueries({ queryKey: ['households', 'h1', 'items'] }));
  expect(screen.getByText('Eggs')).toBeTruthy();
  expect(screen.queryByText('Something went wrong.')).toBeNull();
});

it('shows an error when there is nothing to show', async () => {
  (listItems as jest.Mock).mockRejectedValue(new Error('Network request failed'));
  (getHousehold as jest.Mock).mockResolvedValue({ id: 'h1', name: 'Home' });
  (listMembers as jest.Mock).mockResolvedValue([{ user_id: 'me', role: 'viewer' }]);
  (listCategories as jest.Mock).mockResolvedValue([]);
  await render(
    <QueryClientProvider client={testClient()}>
      <InventoryScreen />
    </QueryClientProvider>,
  );
  expect(await screen.findByText('Something went wrong.')).toBeTruthy();
});

it('adds and uses stock, showing the change before it saves', async () => {
  let finishSaving = () => {};
  (adjustQuantity as jest.Mock).mockReturnValue(new Promise<void>((resolve) => (finishSaving = resolve)));
  await renderAs('editor');
  await fireEvent.press(await screen.findByLabelText('Add one Eggs'));
  expect(adjustQuantity).toHaveBeenCalledWith('i1', 1);
  expect(await screen.findByLabelText('Eggs: 7')).toBeTruthy();
  await act(async () => finishSaving());

  await fireEvent.press(screen.getByLabelText('Use one Eggs'));
  expect(adjustQuantity).toHaveBeenLastCalledWith('i1', -1);
});

it('puts the count back if saving fails', async () => {
  (adjustQuantity as jest.Mock).mockRejectedValue(new Error('Network request failed'));
  await renderAs('editor');
  (listItems as jest.Mock).mockClear();
  await fireEvent.press(await screen.findByLabelText('Add one Eggs'));
  expect(await screen.findByLabelText('Eggs: 6')).toBeTruthy();
  expect(listItems).toHaveBeenCalled();
});

it('cannot go below zero', async () => {
  (listItems as jest.Mock).mockResolvedValue([
    { id: 'i1', category_id: 'c1', name: 'Eggs', tracking_type: 'counter', quantity: 0, in_stock: null },
  ]);
  (getHousehold as jest.Mock).mockResolvedValue({ id: 'h1', name: 'Home' });
  (listMembers as jest.Mock).mockResolvedValue([{ user_id: 'me', role: 'editor' }]);
  (listCategories as jest.Mock).mockResolvedValue([{ id: 'c1', name: 'Kitchen' }]);
  await render(
    <QueryClientProvider client={testClient()}>
      <InventoryScreen />
    </QueryClientProvider>,
  );
  await fireEvent.press(await screen.findByLabelText('Use one Eggs'));
  expect(adjustQuantity).not.toHaveBeenCalled();
});

it('toggles a yes/no item', async () => {
  let finishSaving = () => {};
  (setInStock as jest.Mock).mockReturnValue(new Promise<void>((resolve) => (finishSaving = resolve)));
  await renderAs('editor');
  await fireEvent(await screen.findByLabelText('Have Dish soap'), 'valueChange', true);
  expect(setInStock).toHaveBeenCalledWith('i2', true);
  expect(await screen.findByText('Yes')).toBeTruthy();
  await act(async () => finishSaving());
});

it('turns off changes while offline but keeps showing stock', async () => {
  mockIsOnline = false;
  await renderAs('editor');
  expect(await screen.findByText('6')).toBeTruthy();
  expect(screen.getByText(/You're offline/)).toBeTruthy();
  expect(screen.queryByLabelText('Add one Eggs')).toBeNull();
  expect(screen.queryByText('Add category')).toBeNull();
});

describe('the stock hamster', () => {
  const counter = { ...stock, category_id: 'c1', tracking_type: 'counter' };
  const eggs = { ...counter, id: 'i1', name: 'Eggs', quantity: 6 };
  const rice = { ...counter, id: 'i2', name: 'Rice', quantity: 2 };
  const milk = { ...counter, id: 'i3', name: 'Milk', quantity: 1 };
  const outOfMilk = { ...milk, quantity: 0 };
  const stockText = /All stocked|to buy$/;

  function hamster() {
    const pictures = screen.container.queryAll((element) => element.type === 'Image');
    expect(pictures).toHaveLength(1);
    return pictures[0];
  }

  async function renderWith(items: object[]) {
    const client = await renderAs('editor', undefined, undefined, items);
    await screen.findByText('Home');
    return client;
  }

  it.each([
    ['full', 'All stocked', [eggs, rice, milk]],
    ['half-full', '1 thing to buy', [eggs, rice, outOfMilk]],
    ['empty', '1 thing to buy', [eggs, outOfMilk]],
  ])('is %s and says "%s"', async (level, text, items) => {
    await renderWith(items);
    expect(hamster().props.source.uri).toBe(level);
    expect(screen.getAllByText(stockText)).toHaveLength(1);
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.getByText('1 member')).toBeTruthy();
  });

  it('is half full with no stock text when there are no items', async () => {
    await renderWith([]);
    expect(hamster().props.source.uri).toBe('half-full');
    expect(screen.queryByText(stockText)).toBeNull();
    expect(screen.getByText('1 member')).toBeTruthy();
  });

  it('is skipped by screen readers, which read the text', async () => {
    await renderWith([eggs]);
    expect(hamster().props['aria-hidden']).toBe(true);
    expect(screen.getByText('All stocked', { includeHiddenElements: false })).toBeTruthy();
  });

  it("changes with this phone's taps and with other members' changes", async () => {
    (adjustQuantity as jest.Mock).mockResolvedValue(undefined);
    const client = await renderWith([eggs, rice, milk]);
    (listItems as jest.Mock).mockResolvedValue([eggs, rice, outOfMilk]);
    await fireEvent.press(screen.getByLabelText('Use one Milk'));
    expect(await screen.findByText('1 thing to buy')).toBeTruthy();
    expect(hamster().props.source.uri).toBe('half-full');

    // What live sync does when someone else changes stock.
    (listItems as jest.Mock).mockResolvedValue([eggs, { ...rice, quantity: 0 }, outOfMilk]);
    await act(() => client.invalidateQueries({ queryKey: ['households', 'h1'] }));
    expect(await screen.findByText('2 things to buy')).toBeTruthy();
    expect(hamster().props.source.uri).toBe('empty');
  });

  it('counts items in spots and inner spots, like the grocery list button', async () => {
    (listSpots as jest.Mock).mockResolvedValue([
      { id: 's1', category_id: 'c1', parent_id: null, name: 'Fridge' },
      { id: 's2', category_id: 'c1', parent_id: 's1', name: 'Drawer' },
    ]);
    await renderWith([eggs, { ...rice, quantity: 0, spot_id: 's1' }, { ...outOfMilk, spot_id: 's2' }]);
    expect(screen.queryByText('Milk')).toBeNull();
    expect(screen.getByText('2 things to buy')).toBeTruthy();
    expect(screen.getByLabelText('Grocery list, 2 to buy')).toBeTruthy();
    expect(hamster().props.source.uri).toBe('empty');
  });

  it('works offline and when spots are missing', async () => {
    mockIsOnline = false;
    (listSpots as jest.Mock).mockRejectedValue(new Error('Network request failed'));
    // Not half full, which is also what having no items shows.
    await renderWith([eggs, outOfMilk]);
    expect(screen.getByText('1 thing to buy')).toBeTruthy();
    expect(hamster().props.source.uri).toBe('empty');
  });
});

describe('spots', () => {
  const inFridge = { ...stock, category_id: 'c1', spot_id: 's1', tracking_type: 'counter' };
  const fridgeItems = [
    { ...inFridge, id: 'i4', name: 'Milk', quantity: 1, low_threshold: 1 },
    { ...inFridge, id: 'i5', name: 'Butter', quantity: 0 },
    { ...inFridge, id: 'i6', name: 'Yogurt', quantity: 5 },
  ];
  const closedFridge = 'Fridge, 3 items, 1 low, 1 out';

  beforeEach(() => {
    (listSpots as jest.Mock).mockResolvedValue([
      { id: 's1', category_id: 'c1', name: 'Fridge' },
      { id: 's2', category_id: 'c1', name: 'Pantry' },
    ]);
  });

  it('starts closed, with counts in words, and lists other items directly', async () => {
    await renderAs('editor', undefined, fridgeItems);
    expect((await screen.findByLabelText(closedFridge)).props.accessibilityState.expanded).toBe(false);
    expect(screen.getByText('3 items')).toBeTruthy();
    expect(screen.getByText('1 low')).toBeTruthy();
    expect(screen.getByText('1 out')).toBeTruthy();
    expect(screen.queryByText('Milk')).toBeNull();
    expect(screen.getByText('Eggs')).toBeTruthy();
    expect(screen.getByLabelText('Grocery list, 4 to buy')).toBeTruthy();
  });

  it('shows and hides its items when pressed', async () => {
    await renderAs('editor', undefined, fridgeItems);
    await fireEvent.press(await screen.findByLabelText(closedFridge));
    expect(screen.getByLabelText(closedFridge).props.accessibilityState.expanded).toBe(true);
    expect(screen.getByLabelText('Add one Milk')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(closedFridge));
    expect(screen.queryByText('Milk')).toBeNull();
  });

  it('shows a spot with no items as empty, without counts', async () => {
    await renderAs('editor');
    await fireEvent.press(await screen.findByLabelText('Pantry, Empty'));
    expect(screen.getByText('No items yet.')).toBeTruthy();
    expect(screen.queryByText(/^0 /)).toBeNull();
  });

  it('adds items and spots in the right place', async () => {
    await renderAs('editor', undefined, fridgeItems);
    await fireEvent.press(await screen.findByLabelText(closedFridge));
    await fireEvent.press(screen.getByLabelText('Add item to Fridge in Kitchen'));
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: '/household/[id]/item',
      params: { id: 'h1', categoryId: 'c1', spotId: 's1' },
    });
    await fireEvent.press(screen.getByLabelText('Edit Fridge in Kitchen'));
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: '/household/[id]/spot',
      params: { id: 'h1', spotId: 's1' },
    });
    await fireEvent.press(screen.getByLabelText('Add spot to Bathroom'));
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: '/household/[id]/spot',
      params: { id: 'h1', categoryId: 'c2' },
    });
  });

  it.each([
    ['a viewer', 'viewer', true],
    ['an editor who is offline', 'editor', false],
  ])('can be opened but not changed by %s', async (_, role, online) => {
    mockIsOnline = online;
    await renderAs(role, undefined, fridgeItems);
    await fireEvent.press(await screen.findByLabelText(closedFridge));
    expect(screen.getByText('Yogurt')).toBeTruthy();
    expect(screen.getByText('5')).toBeTruthy();
    expect(screen.queryByLabelText('Add one Yogurt')).toBeNull();
    expect(screen.queryByText('Add item')).toBeNull();
    expect(screen.queryByText('Add spot')).toBeNull();
    expect(screen.queryByText('Edit')).toBeNull();
  });

  it('lists an item in its category if its spot was just deleted', async () => {
    (listSpots as jest.Mock).mockResolvedValue([]);
    await renderAs('viewer', undefined, fridgeItems);
    expect(await screen.findByText('Milk')).toBeTruthy();
  });

  describe('with spots inside them', () => {
    const fruitDrawer = { id: 's3', category_id: 'c1', parent_id: 's1', name: 'Fruit drawer' };
    const inDrawer = { ...inFridge, spot_id: 's3' };
    const items = [
      { ...inFridge, id: 'i4', name: 'Milk', quantity: 1, low_threshold: 1 },
      { ...inDrawer, id: 'i5', name: 'Apples', quantity: 1, low_threshold: 1 },
      { ...inDrawer, id: 'i6', name: 'Lemons', quantity: 0 },
    ];
    const outer = 'Fridge, 3 items, 2 low, 1 out';
    const inner = 'Fruit drawer, 2 items, 1 low, 1 out';

    beforeEach(() => {
      (listSpots as jest.Mock).mockResolvedValue([
        { id: 's1', category_id: 'c1', parent_id: null, name: 'Fridge' },
        fruitDrawer,
        { id: 's2', category_id: 'c1', parent_id: null, name: 'Pantry' },
      ]);
    });

    it('counts everything inside, and shows inner spots closed when opened', async () => {
      await renderAs('viewer', undefined, items);
      expect(await screen.findByLabelText(outer)).toBeTruthy();
      expect(screen.queryByText('Fruit drawer')).toBeNull();

      await fireEvent.press(screen.getByLabelText(outer));
      expect(screen.getByText('Milk')).toBeTruthy();
      expect(screen.getByLabelText(inner).props.accessibilityState.expanded).toBe(false);
      expect(screen.queryByText('Apples')).toBeNull();

      await fireEvent.press(screen.getByLabelText(inner));
      expect(screen.getAllByText('Apples')).toHaveLength(1);
    });

    it('adds and edits in the right place, and offers no spot inside an inner one', async () => {
      await renderAs('editor', undefined, items);
      await fireEvent.press(await screen.findByLabelText(outer));
      await fireEvent.press(screen.getByLabelText('Add spot to Fridge in Kitchen'));
      expect(router.push).toHaveBeenLastCalledWith({
        pathname: '/household/[id]/spot',
        params: { id: 'h1', categoryId: 'c1', parentId: 's1' },
      });
      await fireEvent.press(screen.getByLabelText(inner));
      await fireEvent.press(screen.getByLabelText('Add item to Fruit drawer in Fridge'));
      expect(router.push).toHaveBeenLastCalledWith({
        pathname: '/household/[id]/item',
        params: { id: 'h1', categoryId: 'c1', spotId: 's3' },
      });
      await fireEvent.press(screen.getByLabelText('Edit Fruit drawer in Fridge'));
      expect(router.push).toHaveBeenLastCalledWith({
        pathname: '/household/[id]/spot',
        params: { id: 'h1', spotId: 's3' },
      });
      expect(screen.queryByLabelText(/Add spot to Fruit drawer/)).toBeNull();
    });

    it('says there are no items only when there are no inner spots either', async () => {
      await renderAs('viewer');
      await fireEvent.press(await screen.findByLabelText('Fridge, Empty'));
      expect(screen.queryByText('No items yet.')).toBeNull();
      await fireEvent.press(screen.getByLabelText('Fruit drawer, Empty'));
      expect(screen.getByText('No items yet.')).toBeTruthy();
    });

    it('lists an inner spot in the category if the one it was in is missing', async () => {
      (listSpots as jest.Mock).mockResolvedValue([fruitDrawer]);
      await renderAs('viewer', undefined, items);
      await fireEvent.press(await screen.findByLabelText(inner));
      expect(screen.getByText('Apples')).toBeTruthy();
      expect(screen.getByText('Milk')).toBeTruthy();
    });
  });

  describe('when they are missing', () => {
    const spotsFailed = /Spots couldn't be loaded/;
    afterEach(() => onlineManager.setOnline(true));

    it('shows saved items when offline, as just after updating from 1.0.0', async () => {
      mockIsOnline = false;
      onlineManager.setOnline(false);
      const client = testClient();
      const save = (key: string[], load: unknown, data: unknown) => {
        (load as jest.Mock).mockResolvedValue(data);
        client.setQueryData(['households', 'h1', ...key], data);
      };
      save([], getHousehold, { id: 'h1', name: 'Home' });
      save(['members'], listMembers, [{ user_id: 'me', role: 'editor' }]);
      save(['categories'], listCategories, [{ id: 'c1', name: 'Kitchen' }]);
      // Saved by 1.0.0, so there's no spot_id.
      save(['items'], listItems, [
        { ...stock, id: 'i1', category_id: 'c1', name: 'Eggs', tracking_type: 'counter', quantity: 6 },
      ]);
      await render(
        <QueryClientProvider client={client}>
          <InventoryScreen />
        </QueryClientProvider>,
      );
      expect(await screen.findByText('Eggs')).toBeTruthy();
      expect(screen.getByText(/You're offline/)).toBeTruthy();
      expect(screen.queryByText(spotsFailed)).toBeNull();

      // Back online, the items stay on screen until the spots arrive.
      let finishLoading = (_: object[]) => {};
      (listSpots as jest.Mock).mockReturnValue(new Promise((resolve) => (finishLoading = resolve)));
      mockIsOnline = true;
      await act(async () => onlineManager.setOnline(true));
      expect(listSpots).toHaveBeenCalled();
      expect(screen.getByText('Eggs')).toBeTruthy();
      await act(async () => finishLoading([{ id: 's1', category_id: 'c1', name: 'Fridge' }]));
      expect(await screen.findByLabelText('Fridge, Empty')).toBeTruthy();
    });

    it('shows items and says so when spots fail to load, and keeps them while retrying', async () => {
      (listSpots as jest.Mock).mockRejectedValue(new Error('Network request failed'));
      const client = await renderAs('editor', undefined, fridgeItems);
      expect(await screen.findByText('Milk')).toBeTruthy();
      expect(screen.getByText(spotsFailed)).toBeTruthy();

      let finishLoading = (_: object[]) => {};
      (listSpots as jest.Mock).mockReturnValue(new Promise((resolve) => (finishLoading = resolve)));
      await act(async () => {
        client.invalidateQueries({ queryKey: ['households', 'h1', 'spots'] });
      });
      expect(screen.getByText('Milk')).toBeTruthy();
      expect(screen.getByText(spotsFailed)).toBeTruthy();
      await act(async () => finishLoading([{ id: 's1', category_id: 'c1', name: 'Fridge' }]));
      expect(await screen.findByLabelText(closedFridge)).toBeTruthy();
      expect(screen.queryByText('Milk')).toBeNull();
      expect(screen.queryByText(spotsFailed)).toBeNull();
    });

    it('waits for the first load instead of showing items that then move', async () => {
      let finishLoading = (_: object[]) => {};
      (listSpots as jest.Mock).mockReturnValue(new Promise((resolve) => (finishLoading = resolve)));
      await renderAs('editor', undefined, fridgeItems);
      await act(async () => {});
      expect(listItems).toHaveBeenCalled();
      expect(screen.queryByText('Milk')).toBeNull();
      expect(screen.queryByText('Eggs')).toBeNull();
      await act(async () => finishLoading([{ id: 's1', category_id: 'c1', name: 'Fridge' }]));
      expect(await screen.findByLabelText(closedFridge)).toBeTruthy();
    });
  });
});
