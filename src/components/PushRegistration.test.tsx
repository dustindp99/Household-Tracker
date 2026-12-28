import { act, render } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';

import { canUsePush, registerThisPhone } from '@/lib/push';

import { PushRegistration } from './PushRegistration';

type TokenListener = (token: { type: string; data: string }) => void;

let mockListener: TokenListener | null = null;
const mockRemove = jest.fn();

jest.mock('expo-notifications', () => ({
  addPushTokenListener: jest.fn((callback: TokenListener) => {
    mockListener = callback;
    return { remove: mockRemove };
  }),
}));
jest.mock('@/lib/push', () => ({ canUsePush: jest.fn(), registerThisPhone: jest.fn() }));

const register = registerThisPhone as jest.Mock;
let phoneToken = 'device-token-1';

// The phone reports its token to the listener, as Android does after the token is fetched.
function fire() {
  mockListener?.({ type: 'android', data: phoneToken });
}

async function settle() {
  await act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockListener = null;
  phoneToken = 'device-token-1';
  (canUsePush as jest.Mock).mockReturnValue(true);
  // Like the real phone: getting the token while registering fires the listener shortly after.
  register.mockImplementation(async () => {
    await Promise.resolve();
    // Capped so a loop fails the test with a count instead of running out of memory.
    if (register.mock.calls.length < 50) fire();
    return 'granted';
  });
});

it('registers once at sign-in, though getting the token fires the listener (it used to loop)', async () => {
  await render(<PushRegistration userId="u1" />);
  await settle();
  fire();
  await settle();
  expect(register).toHaveBeenCalledTimes(1);
  expect(register).toHaveBeenCalledWith(false);
});

it('registers again when the phone gets a new token, once', async () => {
  await render(<PushRegistration userId="u1" />);
  await settle();
  phoneToken = 'device-token-2';
  fire();
  await settle();
  expect(register).toHaveBeenCalledTimes(2);
});

it('does nothing where push cannot work, such as Expo Go', async () => {
  (canUsePush as jest.Mock).mockReturnValue(false);
  await render(<PushRegistration userId="u1" />);
  expect(register).not.toHaveBeenCalled();
  expect(Notifications.addPushTokenListener).not.toHaveBeenCalled();
});

it('stops listening when the user signs out', async () => {
  const view = await render(<PushRegistration userId="u1" />);
  await settle();
  await view.unmount();
  expect(mockRemove).toHaveBeenCalled();
});
