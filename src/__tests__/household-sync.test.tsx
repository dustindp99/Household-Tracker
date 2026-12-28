import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';

import { supabase } from '@/lib/supabase';
import { useHouseholdSync } from '@/lib/useHouseholdSync';

const mockChannel = { on: jest.fn(), subscribe: jest.fn() };

jest.mock('@/lib/supabase', () => ({
  supabase: {
    channel: jest.fn(() => mockChannel),
    removeChannel: jest.fn(),
    realtime: { setAuth: jest.fn(() => Promise.resolve()) },
  },
}));

function testClient() {
  return new QueryClient({ defaultOptions: { mutations: { gcTime: Infinity } } });
}

function Subject() {
  useHouseholdSync('h1');
  return null;
}

async function renderSubject(client: QueryClient) {
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(<Subject />, { wrapper });
}

function onMessage() {
  return mockChannel.on.mock.calls[0][2] as () => void;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockChannel.on.mockReturnValue(mockChannel);
});

it('joins the household channel privately and leaves on unmount', async () => {
  const view = await renderSubject(testClient());
  expect(supabase.channel).toHaveBeenCalledWith('household:h1', { config: { private: true } });
  expect(mockChannel.subscribe).toHaveBeenCalled();
  await view.unmount();
  expect(supabase.removeChannel).toHaveBeenCalledWith(mockChannel);
});

it("refetches the household when another member changes something", async () => {
  const client = testClient();
  const invalidate = jest.spyOn(client, 'invalidateQueries');
  await renderSubject(client);
  await act(async () => onMessage()());
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['households', 'h1'] });
});

it('waits while a change from this phone is still saving', async () => {
  const client = testClient();
  jest.spyOn(client, 'isMutating').mockReturnValue(1);
  const invalidate = jest.spyOn(client, 'invalidateQueries');
  await renderSubject(client);
  await act(async () => onMessage()());
  expect(invalidate).not.toHaveBeenCalled();
});
