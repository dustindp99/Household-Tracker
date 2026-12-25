import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthProvider';
import { errorMessage, listMyHouseholds } from '@/lib/households';
import { registerThisPhone, unregisterThisPhone } from '@/lib/push';
import { supabase } from '@/lib/supabase';
import { Button, Group, HouseMark, Icon, Screen } from '@/ui/components';
import { colors, type } from '@/ui/theme';

export default function HomeScreen() {
  const { session } = useAuth();
  const userId = session?.user.id ?? '';
  const queryClient = useQueryClient();
  const [isSigningOut, setIsSigningOut] = useState(false);

  const households = useQuery({
    queryKey: ['households', 'mine', userId],
    queryFn: () => listMyHouseholds(userId),
    enabled: !!userId,
  });

  useFocusEffect(
    useCallback(() => {
      queryClient.invalidateQueries({ queryKey: ['households', 'mine'] });
    }, [queryClient]),
  );

  async function signOut() {
    setIsSigningOut(true);
    // Best effort: if this fails, the next person to sign in here takes over the phone's token anyway.
    await unregisterThisPhone().catch(() => {});
    const { error } = await supabase.auth.signOut();
    setIsSigningOut(false);
    if (error) {
      // Still signed in, so keep getting this user's notifications.
      registerThisPhone(false).catch(() => {});
      Alert.alert("Couldn't sign out", error.message);
    }
  }

  return (
    <Screen>
      {households.isError && <Text style={type.body}>{errorMessage(households.error)}</Text>}

      {households.data?.length === 0 && (
        <Text style={type.body}>
          You're not in a household yet. Create one, or join with an invite code.
        </Text>
      )}

      {!!households.data?.length && (
        <Group>
          {households.data.map(({ household, role }) => (
            <Link key={household.id} href={`/household/${household.id}`} asChild>
              <Pressable
                style={({ pressed }) => [styles.household, pressed && styles.pressed]}
                accessibilityRole="button"
              >
                <HouseMark size={36} />
                <View style={styles.householdText}>
                  <Text style={type.strong}>{household.name}</Text>
                  <Text style={[type.small, styles.role]}>{role}</Text>
                </View>
                <Icon name="chevron-right" size={20} color={colors.faint} />
              </Pressable>
            </Link>
          ))}
        </Group>
      )}

      <View style={styles.actions}>
        <Button icon="plus" title="Create a household" onPress={() => router.push('/household/new')} />
        <Button
          variant="secondary"
          icon="user-plus"
          title="Join with a code"
          onPress={() => router.push('/join')}
        />
      </View>

      <View style={styles.footer}>
        <Text style={type.hint}>{session?.user.email}</Text>
        <Button variant="text" title="Sign out" onPress={signOut} disabled={isSigningOut} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  household: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    minHeight: 68,
    paddingRight: 16,
  },
  pressed: {
    backgroundColor: colors.pressed,
  },
  householdText: {
    flex: 1,
  },
  role: {
    textTransform: 'capitalize',
  },
  actions: {
    gap: 10,
    marginTop: 8,
  },
  footer: {
    alignItems: 'center',
    marginTop: 'auto',
    paddingTop: 24,
  },
});
