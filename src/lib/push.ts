import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

export type PushResult = 'granted' | 'denied' | 'unavailable';

// The token this phone last registered for the signed-in user, so sign-out knows which one to remove.
let registeredToken: string | null = null;

function projectId(): string | undefined {
  return Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? undefined;
}

// Push needs a real phone running a development or store build (not Expo Go) and an Expo project ID.
export function canUsePush(): boolean {
  return (
    Platform.OS !== 'web' &&
    Device.isDevice &&
    // The same check expo-notifications uses before refusing push in Expo Go.
    !isRunningInExpoGo() &&
    !!projectId()
  );
}

// Android 13 and later only show the permission prompt once a channel exists.
async function ensureChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', {
    name: 'Household updates',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
}

// Registers this phone for the signed-in user. With `ask`, shows the phone's permission prompt
// if it hasn't been answered yet; without it, only registers when permission is already given.
export async function registerThisPhone(ask: boolean): Promise<PushResult> {
  if (!canUsePush()) return 'unavailable';
  await ensureChannel();
  let permission = await Notifications.getPermissionsAsync();
  if (!permission.granted && ask && permission.canAskAgain) {
    permission = await Notifications.requestPermissionsAsync();
  }
  if (!permission.granted) return 'denied';

  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: projectId() });
  const { error } = await supabase.rpc('register_push_token', { push_token: token });
  if (error) throw error;
  registeredToken = token;
  return 'granted';
}

// This phone's token, looked up again if registering at launch didn't get it (for example
// because the app started offline). Null when push can't work here or isn't allowed.
async function currentToken(): Promise<string | null> {
  if (registeredToken) return registeredToken;
  if (!canUsePush()) return null;
  const permission = await Notifications.getPermissionsAsync();
  if (!permission.granted) return null;
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: projectId() });
  return token;
}

// Stops pushes to this phone for the user who is signing out. Must run while still signed in.
export async function unregisterThisPhone(): Promise<void> {
  const token = await currentToken();
  if (!token) return;
  const { error } = await supabase.rpc('unregister_push_token', { push_token: token });
  if (error) throw error;
  registeredToken = null;
}

// Notifications that arrive while the app is open still show as a banner.
export function showNotificationsInForeground() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

const handledTaps = new Set<string>();

// The household a tapped notification is about, if it asks to open the grocery list. Each tap is
// handled once, so signing in again later doesn't replay an old one.
export function groceryTarget(response: Notifications.NotificationResponse | null | undefined): string | null {
  if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return null;
  const { identifier, content } = response.notification.request;
  if (handledTaps.has(identifier)) return null;
  handledTaps.add(identifier);
  const data = content.data;
  return data?.screen === 'grocery' && typeof data.householdId === 'string' ? data.householdId : null;
}
