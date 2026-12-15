import 'expo-sqlite/localStorage/install';
import NetInfo from '@react-native-community/netinfo';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { onlineManager, QueryClient } from '@tanstack/react-query';

const ONE_DAY = 24 * 60 * 60 * 1000;

export const CACHE_MAX_AGE = ONE_DAY;

onlineManager.setEventListener((setOnline) =>
  NetInfo.addEventListener((state) => setOnline(state.isConnected !== false)),
);

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      // Kept as long as the saved copy, so it's still there to restore after a restart.
      queries: { gcTime: ONE_DAY },
      // Changes need a connection, so fail straight away instead of queueing while offline.
      mutations: { networkMode: 'always' },
    },
  });
}

export const persister = createAsyncStoragePersister({
  storage: localStorage,
  key: 'household-tracker-cache',
});
