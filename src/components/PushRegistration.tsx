import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';

import { canUsePush, registerThisPhone } from '@/lib/push';

// Keeps this phone registered for the signed-in user, without asking for permission here: the
// Notifications screen asks the first time something is switched on.
export function PushRegistration({ userId }: { userId: string }) {
  useEffect(() => {
    // Expo Go can't do push, and on Android even listening for token changes throws there.
    if (!canUsePush()) return;
    const register = () => registerThisPhone(false).catch(() => {});
    register();
    // Getting the token also fires this listener, so registering on every event would loop
    // forever. Only a token that's actually new needs registering again.
    let lastToken: string | null = null;
    const subscription = Notifications.addPushTokenListener((token) => {
      const value = String(token.data);
      if (value === lastToken) return;
      const isFirst = lastToken === null;
      lastToken = value;
      // The first event is the token the registration above just used.
      if (!isFirst) register();
    });
    return () => subscription.remove();
  }, [userId]);
  return null;
}
