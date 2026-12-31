import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Alert } from 'react-native';

import SpotScreen from '@/app/household/[id]/spot';
import { createSpot, deleteSpot, listCategories, listItems, listSpots, renameSpot } from '@/lib/items';

let mockParams: Record<string, string> = {};

jest.mock('expo-router', () => ({
  router: { back: jest.fn() },
  useLocalSearchParams: () => mockParams,
}));
jest.mock('@/lib/households', () => ({ errorMessage: () => 'That name is already in use.' }));
jest.mock('@/lib/items', () => ({
  ...jest.requireActual('@/lib/items'),
  createSpot: jest.fn(),
  deleteSpot: jest.fn(),
  listCategories: jest.fn(),
  listItems: jest.fn(),
  listSpots: jest.fn(),
  renameSpot: jest.fn(),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

async function renderScreen(params: Record<string, string>) {
  mockParams = { id: 'h1', ...params };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await render(
    <QueryClientProvider client={client}>
      <SpotScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  (listCategories as jest.Mock).mockResolvedValue([{ id: 'c1', name: 'Kitchen' }]);
  (listSpots as jest.Mock).mockResolvedValue([
    { id: 's1', category_id: 'c1', name: 'Fridge' },
    { id: 's2', category_id: 'c1', name: 'Pantry' },
    { id: 's3', category_id: 'c1', name: 'Drawer' },
  ]);
  (listItems as jest.Mock).mockResolvedValue([
    { id: 'i1', category_id: 'c1', spot_id: 's1', name: 'Milk' },
    { id: 'i2', category_id: 'c1', spot_id: 's1', name: 'Eggs' },
    { id: 'i3', category_id: 'c1', spot_id: 's2', name: 'Rice' },
    { id: 'i4', category_id: 'c1', spot_id: null, name: 'Towels' },
  ]);
  (createSpot as jest.Mock).mockResolvedValue(undefined);
  (renameSpot as jest.Mock).mockResolvedValue(undefined);
  (deleteSpot as jest.Mock).mockResolvedValue(undefined);
});

it('adds a spot to the category it was opened from', async () => {
  await renderScreen({ categoryId: 'c1' });
  await fireEvent.changeText(await screen.findByLabelText('Spot name'), 'Spice cabinet');
  expect(screen.queryByText('Delete spot')).toBeNull();
  await fireEvent.press(screen.getByText('Save'));
  expect(createSpot).toHaveBeenCalledWith('h1', 'c1', 'Spice cabinet');
  expect(router.back).toHaveBeenCalled();
});

it('renames a spot', async () => {
  await renderScreen({ spotId: 's1' });
  await fireEvent.changeText(await screen.findByDisplayValue('Fridge'), 'Big fridge');
  await fireEvent.press(screen.getByText('Save'));
  expect(renameSpot).toHaveBeenCalledWith('s1', 'Big fridge');
});

it('stays on the form and explains when the name is taken', async () => {
  (createSpot as jest.Mock).mockRejectedValue({ code: '23505' });
  await renderScreen({ categoryId: 'c1' });
  await fireEvent.changeText(await screen.findByLabelText('Spot name'), 'Fridge');
  await fireEvent.press(screen.getByText('Save'));
  expect(await screen.findByText('That name is already in use.')).toBeTruthy();
  expect(router.back).not.toHaveBeenCalled();
});

it.each([
  ['s1', 'Its 2 items will be kept and moved back to Kitchen.'],
  ['s2', 'Its 1 item will be kept and moved back to Kitchen.'],
  ['s3', 'This spot has no items.'],
])('says what happens to the items before deleting %s', async (spotId, warning) => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await renderScreen({ spotId });
  await fireEvent.press(await screen.findByText('Delete spot'));
  expect(alert).toHaveBeenCalledWith(expect.stringMatching(/^Delete /), warning, expect.anything());
  expect(deleteSpot).not.toHaveBeenCalled();
  alert.mock.calls[0][2]?.find((button) => button.text === 'Delete')?.onPress?.();
  await waitFor(() => expect(deleteSpot).toHaveBeenCalledWith(spotId));
  await waitFor(() => expect(router.back).toHaveBeenCalled());
});

it('explains when the spot is gone', async () => {
  await renderScreen({ spotId: 'gone' });
  expect(await screen.findByText('This spot no longer exists.')).toBeTruthy();
});
