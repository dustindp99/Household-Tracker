import * as Notifications from 'expo-notifications';

import { supabase } from '@/lib/supabase';

let mockEnvironment = 'bare';
let mockIsDevice = true;
let mockProjectId: string | undefined = 'project-1';

jest.mock('expo', () => ({ isRunningInExpoGo: () => mockEnvironment === 'storeClient' }));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return { extra: { eas: { projectId: mockProjectId } } };
    },
    easConfig: null,
  },
}));
jest.mock('expo-device', () => ({
  get isDevice() {
    return mockIsDevice;
  },
}));
jest.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  DEFAULT_ACTION_IDENTIFIER: 'expo.modules.notifications.actions.DEFAULT',
  setNotificationChannelAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(),
}));
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));

const TOKEN = 'ExponentPushToken[abc]';
const rpc = supabase.rpc as jest.Mock;
const permissions = Notifications.getPermissionsAsync as jest.Mock;
const request = Notifications.requestPermissionsAsync as jest.Mock;

// Loaded fresh for each test, so the remembered token doesn't leak between tests.
function load(): typeof import('@/lib/push') {
  let push!: typeof import('@/lib/push');
  jest.isolateModules(() => {
    push = require('@/lib/push');
  });
  return push;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockEnvironment = 'bare';
  mockIsDevice = true;
  mockProjectId = 'project-1';
  permissions.mockResolvedValue({ granted: true, canAskAgain: true });
  request.mockResolvedValue({ granted: true, canAskAgain: true });
  (Notifications.getExpoPushTokenAsync as jest.Mock).mockResolvedValue({ data: TOKEN });
  rpc.mockResolvedValue({ error: null });
});

describe('canUsePush', () => {
  it('needs a real phone, a build other than Expo Go, and a project ID', () => {
    expect(load().canUsePush()).toBe(true);
    mockEnvironment = 'storeClient';
    expect(load().canUsePush()).toBe(false);
    mockEnvironment = 'bare';
    mockIsDevice = false;
    expect(load().canUsePush()).toBe(false);
    mockIsDevice = true;
    mockProjectId = undefined;
    expect(load().canUsePush()).toBe(false);
  });
});

describe('registerThisPhone', () => {
  it('registers the token when permission is already given', async () => {
    expect(await load().registerThisPhone(false)).toBe('granted');
    expect(Notifications.getExpoPushTokenAsync).toHaveBeenCalledWith({ projectId: 'project-1' });
    expect(rpc).toHaveBeenCalledWith('register_push_token', { push_token: TOKEN });
    expect(request).not.toHaveBeenCalled();
  });

  it('does not ask for permission unless told to', async () => {
    permissions.mockResolvedValue({ granted: false, canAskAgain: true });
    expect(await load().registerThisPhone(false)).toBe('denied');
    expect(request).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('asks for permission when told to', async () => {
    permissions.mockResolvedValue({ granted: false, canAskAgain: true });
    expect(await load().registerThisPhone(true)).toBe('granted');
    expect(request).toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith('register_push_token', { push_token: TOKEN });
  });

  it('reports a refusal without asking again when the phone no longer allows it', async () => {
    permissions.mockResolvedValue({ granted: false, canAskAgain: false });
    expect(await load().registerThisPhone(true)).toBe('denied');
    expect(request).not.toHaveBeenCalled();
  });

  it('does nothing where push cannot work', async () => {
    mockEnvironment = 'storeClient';
    expect(await load().registerThisPhone(true)).toBe('unavailable');
    expect(permissions).not.toHaveBeenCalled();
  });

  it('passes on a failure to save the token', async () => {
    rpc.mockResolvedValue({ error: { message: 'Network request failed' } });
    await expect(load().registerThisPhone(false)).rejects.toEqual({ message: 'Network request failed' });
  });
});

describe('unregisterThisPhone', () => {
  it('removes the token this phone registered', async () => {
    const push = load();
    await push.registerThisPhone(false);
    rpc.mockClear();
    (Notifications.getExpoPushTokenAsync as jest.Mock).mockClear();
    await push.unregisterThisPhone();
    expect(rpc).toHaveBeenCalledWith('unregister_push_token', { push_token: TOKEN });
    expect(Notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
  });

  it('looks the token up again if registering at launch failed', async () => {
    const push = load();
    rpc.mockResolvedValueOnce({ error: { message: 'Network request failed' } });
    await expect(push.registerThisPhone(false)).rejects.toBeTruthy();
    await push.unregisterThisPhone();
    expect(rpc).toHaveBeenLastCalledWith('unregister_push_token', { push_token: TOKEN });
  });

  it('does nothing when notifications are not allowed', async () => {
    permissions.mockResolvedValue({ granted: false, canAskAgain: true });
    await load().unregisterThisPhone();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('does nothing where push cannot work', async () => {
    mockEnvironment = 'storeClient';
    await load().unregisterThisPhone();
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('groceryTarget', () => {
  const tap = (identifier: string, data: object, action = Notifications.DEFAULT_ACTION_IDENTIFIER) =>
    ({
      actionIdentifier: action,
      notification: { request: { identifier, content: { data } } },
    }) as unknown as Notifications.NotificationResponse;

  it('opens the grocery list of the household in the notification, once per tap', () => {
    const push = load();
    const response = tap('n1', { householdId: 'h1', screen: 'grocery' });
    expect(push.groceryTarget(response)).toBe('h1');
    expect(push.groceryTarget(response)).toBeNull();
    expect(push.groceryTarget(tap('n2', { householdId: 'h2', screen: 'grocery' }))).toBe('h2');
  });

  it('ignores other notifications and actions', () => {
    const push = load();
    expect(push.groceryTarget(null)).toBeNull();
    expect(push.groceryTarget(tap('n1', { screen: 'grocery' }))).toBeNull();
    expect(push.groceryTarget(tap('n2', { householdId: 'h1', screen: 'other' }))).toBeNull();
    expect(push.groceryTarget(tap('n3', { householdId: 'h1', screen: 'grocery' }, 'dismiss'))).toBeNull();
  });
});
