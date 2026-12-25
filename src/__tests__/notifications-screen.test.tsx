import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

import NotificationsScreen from '@/app/household/[id]/notifications';
import { listMembers } from '@/lib/households';
import { listCategories, listItems } from '@/lib/items';
import {
  getSummarySettings,
  listFollowedItems,
  saveSummarySettings,
  setFollowing,
} from '@/lib/notifications';
import { canUsePush, registerThisPhone } from '@/lib/push';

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
  listCategories: jest.fn(),
  listItems: jest.fn(),
}));
jest.mock('@/lib/notifications', () => ({
  ...jest.requireActual('@/lib/notifications'),
  deviceTimeZone: () => 'America/Denver',
  getSummarySettings: jest.fn(),
  listFollowedItems: jest.fn(),
  saveSummarySettings: jest.fn(),
  setFollowing: jest.fn(),
}));
jest.mock('@/lib/push', () => ({ canUsePush: jest.fn(), registerThisPhone: jest.fn() }));
jest.mock('@/lib/useIsOnline', () => ({ useIsOnline: () => mockIsOnline }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

beforeEach(() => {
  jest.clearAllMocks();
  mockIsOnline = true;
  (canUsePush as jest.Mock).mockReturnValue(true);
  (registerThisPhone as jest.Mock).mockResolvedValue('granted');
  (listMembers as jest.Mock).mockResolvedValue([{ id: 'm1', user_id: 'me', role: 'viewer' }]);
  (listCategories as jest.Mock).mockResolvedValue([
    { id: 'c1', name: 'Kitchen' },
    { id: 'c2', name: 'Garage' },
  ]);
  (listItems as jest.Mock).mockResolvedValue([
    { id: 'i1', category_id: 'c1', name: 'Eggs' },
    { id: 'i2', category_id: 'c1', name: 'Milk' },
  ]);
  // Fakes that remember what was saved, so the refetch after each save sees it.
  let followed = ['i2'];
  let summary: object | null = null;
  (listFollowedItems as jest.Mock).mockImplementation(async () => followed);
  (setFollowing as jest.Mock).mockImplementation(async (_member, itemId, follow) => {
    followed = follow ? [...followed, itemId] : followed.filter((id) => id !== itemId);
  });
  (getSummarySettings as jest.Mock).mockImplementation(async () => summary);
  (saveSummarySettings as jest.Mock).mockImplementation(async (_member, settings) => {
    summary = settings;
  });
  startWithSummary = (settings) => (summary = settings);
});

let startWithSummary: (settings: object) => void;

async function renderScreen() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
  await render(
    <QueryClientProvider client={client}>
      <NotificationsScreen />
    </QueryClientProvider>,
  );
  await screen.findByText('Kitchen');
  await screen.findByLabelText('Daily summary');
}

it('shows which items are followed, grouped by category, skipping empty ones', async () => {
  await renderScreen();
  expect(screen.getByLabelText('Notify me about Eggs').props.value).toBe(false);
  expect(screen.getByLabelText('Notify me about Milk').props.value).toBe(true);
  expect(screen.queryByText('Garage')).toBeNull();
});

it('lets a viewer follow and unfollow items', async () => {
  await renderScreen();
  await act(async () => fireEvent(screen.getByLabelText('Notify me about Eggs'), 'valueChange', true));
  expect(setFollowing).toHaveBeenCalledWith('m1', 'i1', true);
  await waitFor(() => expect(screen.getByLabelText('Notify me about Eggs').props.value).toBe(true));
  await act(async () => fireEvent(screen.getByLabelText('Notify me about Milk'), 'valueChange', false));
  expect(setFollowing).toHaveBeenLastCalledWith('m1', 'i2', false);
});

it('turns on the daily summary at 8:00 in the phone time zone', async () => {
  await renderScreen();
  expect(screen.queryByText('Send at')).toBeNull();
  await act(async () => fireEvent(screen.getByLabelText('Daily summary'), 'valueChange', true));
  expect(saveSummarySettings).toHaveBeenCalledWith('m1', {
    enabled: true,
    send_at: '08:00',
    time_zone: 'America/Denver',
  });
  expect(await screen.findByText('Send at')).toBeTruthy();
});

it('changes the summary time by the hour and in 15-minute steps', async () => {
  startWithSummary({ enabled: true, send_at: '23:30', time_zone: 'Europe/Paris' });
  await renderScreen();
  expect(screen.getByText(/Europe\/Paris/)).toBeTruthy();

  await act(async () => fireEvent.press(screen.getByLabelText('An hour later')));
  expect(await screen.findByLabelText(/Summary time: 12:30|Summary time: 00:30/)).toBeTruthy();
  expect(saveSummarySettings).toHaveBeenLastCalledWith('m1', {
    enabled: true,
    send_at: '00:30',
    time_zone: 'America/Denver',
  });

  await act(async () => fireEvent.press(screen.getByText(':45')));
  expect(saveSummarySettings).toHaveBeenLastCalledWith(
    'm1',
    expect.objectContaining({ send_at: '00:45' }),
  );
});

it('turns off changes while offline', async () => {
  mockIsOnline = false;
  await renderScreen();
  expect(screen.getByText(/You're offline/)).toBeTruthy();
  expect(screen.getByLabelText('Daily summary').props.disabled).toBe(true);
  expect(screen.getByLabelText('Notify me about Eggs').props.disabled).toBe(true);
});

it('asks for permission when an item is followed, not when one is unfollowed', async () => {
  await renderScreen();
  await act(async () => fireEvent(screen.getByLabelText('Notify me about Milk'), 'valueChange', false));
  expect(registerThisPhone).not.toHaveBeenCalled();
  await act(async () => fireEvent(screen.getByLabelText('Notify me about Eggs'), 'valueChange', true));
  expect(registerThisPhone).toHaveBeenCalledWith(true);
});

it('asks for permission when the daily summary is turned on', async () => {
  await renderScreen();
  await act(async () => fireEvent(screen.getByLabelText('Daily summary'), 'valueChange', true));
  expect(registerThisPhone).toHaveBeenCalledWith(true);
});

it('explains how to allow notifications if they were refused, and still saves the choice', async () => {
  (registerThisPhone as jest.Mock).mockResolvedValue('denied');
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await renderScreen();
  await act(async () => fireEvent(screen.getByLabelText('Notify me about Eggs'), 'valueChange', true));
  await waitFor(() => expect(alert).toHaveBeenCalledWith('Notifications are turned off', expect.any(String), expect.any(Array)));
  expect(setFollowing).toHaveBeenCalledWith('m1', 'i1', true);
});

it('says when this phone could not be set up, and still saves the choice', async () => {
  (registerThisPhone as jest.Mock).mockRejectedValue(new Error('Network request failed'));
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await renderScreen();
  await act(async () => fireEvent(screen.getByLabelText('Notify me about Eggs'), 'valueChange', true));
  await waitFor(() =>
    expect(alert).toHaveBeenCalledWith("Couldn't set up notifications on this phone", expect.any(String)),
  );
  expect(setFollowing).toHaveBeenCalledWith('m1', 'i1', true);
});

it('says when this version of the app cannot receive notifications', async () => {
  (canUsePush as jest.Mock).mockReturnValue(false);
  await renderScreen();
  expect(screen.getByText(/can't receive notifications/)).toBeTruthy();
});
