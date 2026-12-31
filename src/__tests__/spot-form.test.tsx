import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Alert } from 'react-native';

import SpotScreen from '@/app/household/[id]/spot';
import { createSpot, deleteSpot, listCategories, listItems, listSpots, updateSpot } from '@/lib/items';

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
  updateSpot: jest.fn(),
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
  return client;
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
  (updateSpot as jest.Mock).mockResolvedValue(undefined);
  (deleteSpot as jest.Mock).mockResolvedValue(undefined);
});

it('adds a spot to the category it was opened from', async () => {
  await renderScreen({ categoryId: 'c1' });
  await fireEvent.changeText(await screen.findByLabelText('Spot name'), 'Spice cabinet');
  expect(screen.queryByText('Delete spot')).toBeNull();
  await fireEvent.press(screen.getByText('Save'));
  expect(createSpot).toHaveBeenCalledWith({
    household_id: 'h1',
    category_id: 'c1',
    parent_id: null,
    name: 'Spice cabinet',
  });
  expect(router.back).toHaveBeenCalled();
});

it('renames a spot', async () => {
  await renderScreen({ spotId: 's1' });
  await fireEvent.changeText(await screen.findByDisplayValue('Fridge'), 'Big fridge');
  await fireEvent.press(screen.getByText('Save'));
  expect(updateSpot).toHaveBeenCalledWith('s1', { name: 'Big fridge' });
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

describe('inner spots', () => {
  const spots = [
    { id: 's1', category_id: 'c1', parent_id: null, name: 'Fridge' },
    { id: 's2', category_id: 'c1', parent_id: null, name: 'Pantry' },
    { id: 's4', category_id: 'c1', parent_id: 's1', name: 'Fruit drawer' },
    { id: 's5', category_id: 'c1', parent_id: 's1', name: 'Vegetable drawer' },
    { id: 's6', category_id: 'c2', parent_id: null, name: 'Cabinet' },
  ];
  beforeEach(() => {
    (listSpots as jest.Mock).mockResolvedValue(spots);
  });

  const isChosen = (name: string) => screen.getByRole('radio', { name }).props.accessibilityState.selected;

  // Another member's change arriving while the form is open.
  async function receive(client: QueryClient, changed: object[]) {
    (listSpots as jest.Mock).mockResolvedValue(changed);
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['households', 'h1'] });
      // React Query tells the screen about new data just after the request finishes.
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  it('adds a spot inside the one it was opened from', async () => {
    await renderScreen({ categoryId: 'c1', parentId: 's1' });
    await fireEvent.changeText(await screen.findByLabelText('Spot name'), 'Egg tray');
    expect(isChosen('Fridge')).toBe(true);
    await fireEvent.press(screen.getByText('Save'));
    expect(createSpot).toHaveBeenCalledWith({
      household_id: 'h1',
      category_id: 'c1',
      parent_id: 's1',
      name: 'Egg tray',
    });
  });

  it('offers places for a new spot when the saved spots are from before inner ones', async () => {
    (listSpots as jest.Mock).mockResolvedValue([{ id: 's1', category_id: 'c1', name: 'Fridge' }]);
    await renderScreen({ categoryId: 'c1' });
    expect(await screen.findByRole('radio', { name: 'Fridge' })).toBeTruthy();
  });

  it('offers only the category and the outer spots in it, and not the spot itself', async () => {
    await renderScreen({ spotId: 's2' });
    expect(await screen.findByText('Where is it?')).toBeTruthy();
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(isChosen('Kitchen')).toBe(true);
    expect(isChosen('Fridge')).toBe(false);
  });

  it.each([
    ['into another spot', 's2', 'Fridge', 's1'],
    ['out to the category', 's4', 'Kitchen', null],
    ['from one spot to another', 's4', 'Pantry', 's2'],
  ])('moves a spot %s', async (_, spotId, choice, parentId) => {
    await renderScreen({ spotId });
    await fireEvent.press(await screen.findByRole('radio', { name: choice }));
    expect(isChosen(choice)).toBe(true);
    await fireEvent.press(screen.getByText('Save'));
    expect(updateSpot).toHaveBeenCalledWith(spotId, { name: expect.any(String), parent_id: parentId });
  });

  it('does not offer to move a spot that has spots inside it, and says why', async () => {
    await renderScreen({ spotId: 's1' });
    expect(await screen.findByText(/It has spots inside it/)).toBeTruthy();
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
  });

  it('says nothing about places when there is only the category', async () => {
    (listSpots as jest.Mock).mockResolvedValue([spots[0]]);
    await renderScreen({ spotId: 's1' });
    await screen.findByLabelText('Spot name');
    expect(screen.queryByText('Where is it?')).toBeNull();
  });

  it('does not undo another member moving the spot', async () => {
    const client = await renderScreen({ spotId: 's4' });
    await screen.findByLabelText('Spot name');
    await receive(client, spots.map((spot) => (spot.id === 's4' ? { ...spot, parent_id: 's2' } : spot)));
    expect(isChosen('Pantry')).toBe(true);
    await fireEvent.changeText(screen.getByLabelText('Spot name'), 'Fruit');
    await fireEvent.press(screen.getByText('Save'));
    expect(updateSpot).toHaveBeenCalledWith('s4', { name: 'Fruit' });
  });

  it('sends no place when the choice is changed back', async () => {
    await renderScreen({ spotId: 's4' });
    await fireEvent.press(await screen.findByRole('radio', { name: 'Pantry' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Fridge' }));
    await fireEvent.press(screen.getByText('Save'));
    expect(updateSpot).toHaveBeenCalledWith('s4', { name: 'Fruit drawer' });
  });

  it('sends no place if the spot was given spots of its own after one was chosen', async () => {
    const client = await renderScreen({ spotId: 's2' });
    await fireEvent.press(await screen.findByRole('radio', { name: 'Fridge' }));
    await receive(client, [...spots, { id: 's7', category_id: 'c1', parent_id: 's2', name: 'Basket' }]);
    await fireEvent.press(screen.getByText('Save'));
    expect(updateSpot).toHaveBeenCalledWith('s2', { name: 'Pantry' });
  });

  it('adds to the category if the outer spot has since been deleted', async () => {
    const client = await renderScreen({ categoryId: 'c1', parentId: 's2' });
    await screen.findByLabelText('Spot name');
    await receive(client, spots.filter((spot) => spot.id !== 's2'));
    expect(isChosen('Kitchen')).toBe(true);
    await fireEvent.changeText(screen.getByLabelText('Spot name'), 'Basket');
    await fireEvent.press(screen.getByText('Save'));
    expect(createSpot).toHaveBeenCalledWith(expect.objectContaining({ parent_id: null }));
  });

  it.each([
    ['s1', 'Its 2 items and 2 spots will be kept and moved back to Kitchen.'],
    ['s4', 'Its 1 item will be kept and moved back to Fridge.'],
  ])('says where the contents of %s will go before deleting it', async (spotId, warning) => {
    (listItems as jest.Mock).mockResolvedValue([
      { id: 'i1', category_id: 'c1', spot_id: 's1', name: 'Milk' },
      { id: 'i2', category_id: 'c1', spot_id: 's1', name: 'Eggs' },
      { id: 'i3', category_id: 'c1', spot_id: 's4', name: 'Apples' },
    ]);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    alert.mockClear();
    await renderScreen({ spotId });
    await fireEvent.press(await screen.findByText('Delete spot'));
    expect(alert).toHaveBeenCalledWith(expect.stringMatching(/^Delete /), warning, expect.anything());
  });
});
