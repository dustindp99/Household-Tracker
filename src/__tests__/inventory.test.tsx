import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import InventoryScreen from '@/app/household/[id]';
import { getHousehold, listMembers } from '@/lib/households';
import { adjustQuantity, listCategories, listItems, setInStock } from '@/lib/items';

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
  setInStock: jest.fn(),
}));
jest.mock('@/lib/useHouseholdSync', () => ({ useHouseholdSync: jest.fn() }));
jest.mock('@/lib/useIsOnline', () => ({ useIsOnline: () => mockIsOnline }));

beforeEach(() => {
  jest.clearAllMocks();
  mockIsOnline = true;
});
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

function testClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
}

const stock = { quantity: null, in_stock: null, low_threshold: null, marked_low: false };

async function renderAs(
  role: string | null,
  categories = [{ id: 'c1', name: 'Kitchen' }, { id: 'c2', name: 'Bathroom' }],
) {
  (getHousehold as jest.Mock).mockResolvedValue({ id: 'h1', name: 'Home' });
  (listMembers as jest.Mock).mockResolvedValue(role ? [{ user_id: 'me', role }] : []);
  (listCategories as jest.Mock).mockResolvedValue(categories);
  (listItems as jest.Mock).mockResolvedValue([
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
  ]);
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
