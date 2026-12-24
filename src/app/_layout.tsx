import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { type PropsWithChildren, useState } from 'react';

import { AuthProvider, useAuth } from '@/auth/AuthProvider';
import { CACHE_MAX_AGE, createQueryClient, persister } from '@/lib/queryClient';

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

  if (isLoading) {
    return null;
  }

  const userId = session?.user.id ?? 'signed-out';
  return (
    <UserQueryProvider key={userId} userId={userId}>
      <Screens />
    </UserQueryProvider>
  );
}

function Screens() {
  const { session } = useAuth();

  return (
    <Stack>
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
  );
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <RootNavigator />
      <StatusBar style="auto" />
    </AuthProvider>
  );
}
