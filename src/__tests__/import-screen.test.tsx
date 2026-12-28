import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import ImportScreen from '@/app/household/[id]/import';
import { listMembers } from '@/lib/households';
import { applyImport, listAliases } from '@/lib/importList';
import { listCategories, listItems } from '@/lib/items';
import { pickTextFile } from '@/lib/textFile';

let mockIsOnline = true;

jest.mock('expo-router', () => ({
  router: { back: jest.fn() },
  useLocalSearchParams: () => ({ id: 'h1' }),
}));
jest.mock('@/auth/AuthProvider', () => ({
  useAuth: () => ({ session: { user: { id: 'me' } } }),
}));
jest.mock('@/lib/households', () => ({
  ...jest.requireActual('@/lib/households'),
  listMembers: jest.fn(),
}));
jest.mock('@/lib/items', () => ({
  ...jest.requireActual('@/lib/items'),
  listCategories: jest.fn(),
  listItems: jest.fn(),
}));
jest.mock('@/lib/importList', () => ({
  ...jest.requireActual('@/lib/importList'),
  applyImport: jest.fn(),
  listAliases: jest.fn(),
}));
jest.mock('@/lib/textFile', () => ({ pickTextFile: jest.fn() }));
jest.mock('@/lib/useIsOnline', () => ({ useIsOnline: () => mockIsOnline }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-linking', () => ({ createURL: jest.fn() }));

const counter = { tracking_type: 'counter', quantity: 0, in_stock: null };

beforeEach(() => {
  jest.clearAllMocks();
  mockIsOnline = true;
  (listMembers as jest.Mock).mockResolvedValue([{ id: 'm1', user_id: 'me', role: 'editor' }]);
  (listCategories as jest.Mock).mockResolvedValue([
    { id: 'c1', name: 'Kitchen' },
    { id: 'c2', name: 'Bathroom' },
  ]);
  (listItems as jest.Mock).mockResolvedValue([
    { ...counter, id: 'milk', category_id: 'c1', name: 'Milk' },
    { ...counter, id: 'eggs', category_id: 'c1', name: 'Eggs' },
    { id: 'soap', category_id: 'c2', name: 'Soap', tracking_type: 'yes_no', quantity: null, in_stock: false },
  ]);
  (listAliases as jest.Mock).mockResolvedValue([{ alias: 'oat drink', item_id: 'milk' }]);
  (applyImport as jest.Mock).mockResolvedValue(3);
});

async function renderScreen() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
  await render(
    <QueryClientProvider client={client}>
      <ImportScreen />
    </QueryClientProvider>,
  );
}

async function enter(text: string) {
  await fireEvent.changeText(await screen.findByLabelText('What you bought'), text);
  await fireEvent.press(screen.getByText('Review'));
}

it('matches pasted lines by name and remembered alias, and restocks them', async () => {
  await renderScreen();
  await enter('2 milk\neggs x12\nsoap\noat drink');
  expect(screen.getAllByText('→ Milk · Kitchen')).toHaveLength(2);
  expect(screen.getByText('→ Eggs · Kitchen')).toBeTruthy();
  expect(screen.getByText('→ Soap · Bathroom')).toBeTruthy();
  expect(screen.getByText('Will be marked as Yes.')).toBeTruthy();
  expect(screen.getByLabelText('How many milk').props.value).toBe('2');

  await act(async () => fireEvent.press(screen.getByText('Restock 4 items')));
  expect(applyImport).toHaveBeenCalledWith('h1', [
    { item_id: 'milk', quantity: 2, alias: null },
    { item_id: 'eggs', quantity: 12, alias: null },
    { item_id: 'soap', quantity: 1, alias: null },
    { item_id: 'milk', quantity: 1, alias: null },
  ]);
  expect(router.back).toHaveBeenCalled();
});

it('skips unmatched lines unless an item is chosen, and remembers the choice', async () => {
  await renderScreen();
  await enter('2% milk gal\ndragon fruit');
  expect(screen.getAllByText('Skipped: nothing will change.')).toHaveLength(2);
  expect(screen.getByText('Restock 0 items')).toBeDisabled();

  await fireEvent.press(screen.getByLabelText('Choose item for 2% milk gal'));
  await fireEvent.changeText(screen.getByLabelText('Search items'), 'mil');
  expect(screen.queryByLabelText('Eggs in Kitchen')).toBeNull();
  await fireEvent.press(screen.getByLabelText('Milk in Kitchen'));
  expect(screen.getByText('→ Milk · Kitchen')).toBeTruthy();

  await act(async () => fireEvent.press(screen.getByText('Restock 1 item')));
  expect(applyImport).toHaveBeenCalledWith('h1', [{ item_id: 'milk', quantity: 1, alias: '2% milk gal' }]);
});

it('adds an unmatched line as a new item', async () => {
  await renderScreen();
  await enter('3 dragon fruit');
  await fireEvent.press(screen.getByLabelText('Add 3 dragon fruit as a new item'));
  expect(screen.getByLabelText('New item name for 3 dragon fruit').props.value).toBe('Dragon fruit');
  await fireEvent.press(screen.getByText('Bathroom'));

  await act(async () => fireEvent.press(screen.getByText('Restock 1 item')));
  expect(applyImport).toHaveBeenCalledWith('h1', [
    {
      new_item: { category_id: 'c2', name: 'Dragon fruit', tracking_type: 'counter' },
      quantity: 3,
      alias: null,
    },
  ]);
});

it('will not restock with an invalid quantity', async () => {
  await renderScreen();
  await enter('milk');
  await fireEvent.changeText(screen.getByLabelText('How many milk'), '0');
  expect(screen.getByText('Restock 1 item')).toBeDisabled();
  await fireEvent.changeText(screen.getByLabelText('How many milk'), '4');
  expect(screen.getByText('Restock 1 item')).not.toBeDisabled();
});

it('keeps the list and explains when the import fails', async () => {
  (applyImport as jest.Mock).mockRejectedValue({ message: 'item_not_found' });
  await renderScreen();
  await enter('milk');
  await act(async () => fireEvent.press(screen.getByText('Restock 1 item')));
  expect(screen.getByText(/was deleted while you were reviewing/)).toBeTruthy();
  expect(router.back).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByText('Edit the list'));
  expect(screen.getByLabelText('What you bought').props.value).toBe('milk');
});

it('asks for at least one line, and at most 200', async () => {
  await renderScreen();
  await enter('- \n  ');
  expect(screen.getByText(/at least one item/)).toBeTruthy();
  await enter(Array.from({ length: 201 }, (_, i) => `item ${i}`).join('\n'));
  expect(screen.getByText(/at most 200/)).toBeTruthy();
});

it('keeps viewers out', async () => {
  (listMembers as jest.Mock).mockResolvedValue([{ id: 'm1', user_id: 'me', role: 'viewer' }]);
  await renderScreen();
  expect(await screen.findByText(/Only owners and editors/)).toBeTruthy();
});

it('turns off restocking while offline', async () => {
  mockIsOnline = false;
  await renderScreen();
  await enter('milk');
  expect(screen.getByText(/You're offline/)).toBeTruthy();
  expect(screen.getByText('Restock 1 item')).toBeDisabled();
});

it('adds a text file to what was typed', async () => {
  (pickTextFile as jest.Mock).mockResolvedValue('eggs x12\nsoap\n');
  await renderScreen();
  await fireEvent.changeText(await screen.findByLabelText('What you bought'), '2 milk\n');
  await act(async () => fireEvent.press(screen.getByText('Open a text file')));
  expect(screen.getByLabelText('What you bought').props.value).toBe('2 milk\neggs x12\nsoap\n');
  await fireEvent.press(screen.getByText('Review'));
  expect(screen.getByText('Restock 3 items')).toBeTruthy();
});

it('explains a file that cannot be used, and changes nothing when cancelled', async () => {
  await renderScreen();
  (pickTextFile as jest.Mock).mockRejectedValue({ message: 'not_a_text_file' });
  await act(async () => fireEvent.press(await screen.findByText('Open a text file')));
  expect(screen.getByText(/isn't plain text/)).toBeTruthy();

  (pickTextFile as jest.Mock).mockResolvedValue(null);
  await act(async () => fireEvent.press(screen.getByText('Open a text file')));
  expect(screen.getByLabelText('What you bought').props.value).toBe('');
  expect(screen.queryByText(/isn't plain text/)).toBeNull();
});
