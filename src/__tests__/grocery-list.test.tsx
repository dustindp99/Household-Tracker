import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import GroceryListScreen from '@/app/household/[id]/grocery';
import { listMembers } from '@/lib/households';
import { adjustQuantity, listCategories, listItems, setInStock } from '@/lib/items';

let mockIsOnline = true;

jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({ id: 'h1' }) }));
jest.mock('@/auth/AuthProvider', () => ({
  useAuth: () => ({ session: { user: { id: 'me' } } }),
}));
jest.mock('@/lib/households', () => ({
  errorMessage: () => 'Something went wrong.',
  listMembers: jest.fn(),
}));
jest.mock('@/lib/items', () => ({
  ...jest.requireActual('@/lib/items'),
  adjustQuantity: jest.fn(),
  listCategories: jest.fn(),
  listItems: jest.fn(),
  setInStock: jest.fn(),
}));
jest.mock('@/lib/useIsOnline', () => ({ useIsOnline: () => mockIsOnline }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const stock = { quantity: null, in_stock: null, low_threshold: null, marked_low: false };

beforeEach(() => {
  jest.clearAllMocks();
  mockIsOnline = true;
  (listCategories as jest.Mock).mockResolvedValue([
    { id: 'c1', name: 'Kitchen' },
    { id: 'c2', name: 'Bathroom' },
  ]);
  (listItems as jest.Mock).mockResolvedValue([
    { ...stock, id: 'i1', category_id: 'c1', name: 'Eggs', tracking_type: 'counter', quantity: 6 },
    { ...stock, id: 'i2', category_id: 'c1', name: 'Milk', tracking_type: 'counter', quantity: 0 },
    {
      ...stock,
      id: 'i3',
      category_id: 'c1',
      name: 'Butter',
      tracking_type: 'counter',
      quantity: 1,
      low_threshold: 2,
    },
    { ...stock, id: 'i4', category_id: 'c2', name: 'Soap', tracking_type: 'yes_no', in_stock: false },
  ]);
  (adjustQuantity as jest.Mock).mockResolvedValue(undefined);
  (setInStock as jest.Mock).mockResolvedValue(undefined);
});

function testClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
}

// Holds a save open, so a test can see the screen before the refetch that follows it.
function pendingSave(mock: jest.Mock) {
  let finish = () => {};
  mock.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
  return () => act(async () => finish());
}

async function renderAs(role: string) {
  (listMembers as jest.Mock).mockResolvedValue([{ user_id: 'me', role }]);
  await render(
    <QueryClientProvider client={testClient()}>
      <GroceryListScreen />
    </QueryClientProvider>,
  );
  await screen.findByText('Kitchen');
}

it('lists out and low items by category, out first', async () => {
  await renderAs('viewer');
  const names = screen.getAllByText(/^(Eggs|Milk|Butter|Soap)$/).map((node) => node.props.children);
  expect(names).toEqual(['Milk', 'Butter', 'Soap']);
  expect(screen.getByText('1 left')).toBeTruthy();
  expect(screen.getByText('Bathroom')).toBeTruthy();
});

it('gives a viewer no way to check items off', async () => {
  await renderAs('viewer');
  expect(screen.queryByText('Bought')).toBeNull();
  expect(screen.queryByText('Import what you bought')).toBeNull();
});

it('restocks a yes/no item in one tap', async () => {
  const finishSaving = pendingSave(setInStock as jest.Mock);
  await renderAs('editor');
  await act(async () => fireEvent.press(screen.getByLabelText('Bought Soap')));
  expect(setInStock).toHaveBeenCalledWith('i4', true);
  await waitFor(() => expect(screen.queryByText('Soap')).toBeNull());
  await finishSaving();
});

it('asks how many of a counter were bought, starting empty', async () => {
  const finishSaving = pendingSave(adjustQuantity as jest.Mock);
  await renderAs('editor');
  await fireEvent.press(screen.getByLabelText('Bought Milk'));
  expect(screen.getByText('How many Milk did you buy?')).toBeTruthy();
  const field = screen.getByLabelText('How many bought');
  expect(field.props.value).toBe('');
  expect(screen.getByText('Add to stock')).toBeDisabled();

  await fireEvent.changeText(field, '12');
  await act(async () => fireEvent.press(screen.getByText('Add to stock')));
  expect(adjustQuantity).toHaveBeenCalledWith('i2', 12);
  await waitFor(() => expect(screen.queryByText('Milk')).toBeNull());
  await finishSaving();
});

it('keeps a counter on the list if what was bought still leaves it low', async () => {
  const finishSaving = pendingSave(adjustQuantity as jest.Mock);
  await renderAs('editor');
  await fireEvent.press(screen.getByLabelText('Bought Milk'));
  await fireEvent.changeText(screen.getByLabelText('How many bought'), '1');
  await act(async () => fireEvent.press(screen.getByText('Add to stock')));
  await waitFor(() => expect(screen.queryByText('Milk')).toBeNull());
  await fireEvent.press(screen.getByLabelText('Bought Butter'));
  await fireEvent.changeText(screen.getByLabelText('How many bought'), '1');
  await act(async () => fireEvent.press(screen.getByText('Add to stock')));
  expect(adjustQuantity).toHaveBeenLastCalledWith('i3', 1);
  // Butter had 1 with a threshold of 2: one more makes 2, which is still low.
  expect(screen.getByText('Butter')).toBeTruthy();
  expect(screen.getByText('2 left')).toBeTruthy();
  await finishSaving();
});

it('adds nothing when the question is cancelled', async () => {
  await renderAs('owner');
  await fireEvent.press(screen.getByLabelText('Bought Butter'));
  await fireEvent.press(screen.getByText('Cancel'));
  expect(adjustQuantity).not.toHaveBeenCalled();
  expect(screen.getByText('Butter')).toBeTruthy();
});

it('turns off checking off while offline', async () => {
  mockIsOnline = false;
  await renderAs('editor');
  expect(screen.getByText(/You're offline/)).toBeTruthy();
  expect(screen.queryByText('Bought')).toBeNull();
});

it('says when there is nothing to buy', async () => {
  (listItems as jest.Mock).mockResolvedValue([]);
  (listMembers as jest.Mock).mockResolvedValue([{ user_id: 'me', role: 'editor' }]);
  await render(
    <QueryClientProvider client={testClient()}>
      <GroceryListScreen />
    </QueryClientProvider>,
  );
  expect(await screen.findByText(/Nothing to buy/)).toBeTruthy();
});
