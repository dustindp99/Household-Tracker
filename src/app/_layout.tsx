import { useQuery } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { useFonts } from 'expo-font';
import * as Notifications from 'expo-notifications';
import { router, Stack, useRootNavigationState } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { type PropsWithChildren, useEffect, useState } from 'react';

import { AuthProvider, useAuth } from '@/auth/AuthProvider';
import { listMyHouseholds } from '@/lib/households';
import { canUsePush, groceryTarget, registerThisPhone, showNotificationsInForeground } from '@/lib/push';
import { CACHE_MAX_AGE, createQueryClient, persister } from '@/lib/queryClient';
import { colors, fontFiles, fonts } from '@/ui/theme';

showNotificationsInForeground();
// The splash screen stays up until the fonts and the saved sign-in have loaded.
SplashScreen.preventAutoHideAsync().catch(() => {});

const screenOptions = {
  headerStyle: { backgroundColor: colors.background },
  headerShadowVisible: false,
  headerTintColor: colors.accent,
  headerTitleStyle: { fontFamily: fonts.bold, fontSize: 17, color: colors.text },
  headerBackTitleStyle: { fontFamily: fonts.medium },
  contentStyle: { backgroundColor: colors.background },
};

// Each signed-in user gets a fresh cache, and the saved copy is tagged with their ID, so one
// person's data is never shown to the next person who signs in on this phone.
function UserQueryProvider({ userId, children }: PropsWithChildren<{ userId: string }>) {
  const [queryClient] = useState(createQueryClient);
  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{ persister, maxAge: CACHE_MAX_AGE, buster: userId }}
    >
      {children}
    </PersistQueryClientProvider>
  );
}

function RootNavigator() {
  const { session, isLoading } = useAuth();
  // If the fonts fail to load the app still opens, in the system font.
  const [fontsLoaded, fontError] = useFonts(fontFiles);

  const isReady = !isLoading && (fontsLoaded || !!fontError);

  useEffect(() => {
    if (isReady) SplashScreen.hideAsync().catch(() => {});
  }, [isReady]);

  if (!isReady) {
    return null;
  }

  const userId = session?.user.id ?? 'signed-out';
  return (
    <UserQueryProvider key={userId} userId={userId}>
      <Screens />
    </UserQueryProvider>
  );
}

// Keeps this phone registered for the signed-in user, without asking for permission here: the
// Notifications screen asks the first time something is switched on.
function PushRegistration({ userId }: { userId: string }) {
  useEffect(() => {
    // Expo Go can't do push, and on Android even listening for token changes throws there.
    if (!canUsePush()) return;
    const register = () => registerThisPhone(false).catch(() => {});
    register();
    const subscription = Notifications.addPushTokenListener(register);
    return () => subscription.remove();
  }, [userId]);
  return null;
}

type NavState = { index?: number; routes: { name: string; params?: object; state?: NavState }[] };

// The app's own stack of screens (index, household/[id]/index, ...), below expo-router's wrapper.
function appStack(state: NavState | undefined): NavState | undefined {
  if (!state?.routes?.length) return undefined;
  if (state.routes.some((route) => route.name === 'index' || route.name.startsWith('household/'))) {
    return state;
  }
  return appStack(state.routes[state.index ?? state.routes.length - 1]?.state);
}

function isScreen(route: NavState['routes'][number] | undefined, name: string, householdId: string) {
  return route?.name === name && (route.params as { id?: string } | undefined)?.id === householdId;
}

// Tapping a notification opens that household's grocery list, with the household screen
// underneath so Back goes there and live sync keeps running. It waits until navigation is ready
// and the user's households are known, and ignores taps on households they aren't in (such as
// a notification left from someone who used to be signed in on this phone).
function useNotificationTaps(userId: string | null) {
  const response = Notifications.useLastNotificationResponse();
  const navigation = useRootNavigationState() as (NavState & { key?: string }) | undefined;
  const isNavigationReady = !!navigation?.key;
  const households = useQuery({
    queryKey: ['households', 'mine', userId],
    queryFn: () => listMyHouseholds(userId!),
    enabled: !!userId,
  });

  useEffect(() => {
    if (!userId || !isNavigationReady || !households.data) return;
    const householdId = groceryTarget(response);
    if (!householdId) return;
    if (!households.data.some((membership) => membership.household?.id === householdId)) return;

    const routes = appStack(navigation)?.routes ?? [];
    if (isScreen(routes.at(-1), 'household/[id]/grocery', householdId)) return;
    if (routes.some((route) => isScreen(route, 'household/[id]/index', householdId))) {
      router.dismissTo({ pathname: '/household/[id]', params: { id: householdId } });
    } else {
      router.push({ pathname: '/household/[id]', params: { id: householdId } });
    }
    router.push({ pathname: '/household/[id]/grocery', params: { id: householdId } });
    // Only a new tap, or the data it waits for arriving, should navigate; not every screen change.
  }, [response, userId, isNavigationReady, households.data]);
}

function Screens() {
  const { session } = useAuth();
  useNotificationTaps(session?.user.id ?? null);

  return (
    <>
      {session && <PushRegistration userId={session.user.id} />}
      <Stack screenOptions={screenOptions}>
        <Stack.Protected guard={!!session}>
          <Stack.Screen name="index" options={{ title: 'Your households' }} />
          <Stack.Screen name="household/new" options={{ title: 'New household' }} />
          <Stack.Screen name="household/[id]/index" options={{ title: '' }} />
          <Stack.Screen name="household/[id]/settings" options={{ title: 'Household settings' }} />
          <Stack.Screen name="household/[id]/category" options={{ title: 'Category' }} />
          <Stack.Screen name="household/[id]/item" options={{ title: 'Item' }} />
          <Stack.Screen name="household/[id]/grocery" options={{ title: 'Grocery list' }} />
          <Stack.Screen name="household/[id]/notifications" options={{ title: 'Notifications' }} />
          <Stack.Screen name="household/[id]/import" options={{ title: 'Import what you bought' }} />
          <Stack.Screen name="join/index" options={{ title: 'Join a household' }} />
        </Stack.Protected>
        <Stack.Protected guard={!session}>
          <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        </Stack.Protected>
        <Stack.Screen name="join/[code]" options={{ title: 'Join a household' }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <RootNavigator />
      <StatusBar style="dark" />
    </AuthProvider>
  );
}
