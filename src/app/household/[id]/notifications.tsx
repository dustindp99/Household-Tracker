import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthProvider';
import { ChoiceChips } from '@/components/ChoiceChips';
import { errorMessage, listMembers } from '@/lib/households';
import { listCategories, listItems } from '@/lib/items';
import {
  DEFAULT_SEND_AT,
  deviceTimeZone,
  formatTime,
  fromMinutes,
  getSummarySettings,
  listFollowedItems,
  saveSummarySettings,
  setFollowing,
  type SummarySettings,
  toMinutes,
} from '@/lib/notifications';
import { canUsePush, registerThisPhone } from '@/lib/push';
import { useIsOnline } from '@/lib/useIsOnline';
import { Banner, Group, Icon, MessageScreen, Row, Screen, SectionHeader, Toggle } from '@/ui/components';
import { colors, fonts, type } from '@/ui/theme';

// Called when something is switched on: shows the phone's permission prompt the first time, and
// explains how to turn notifications back on if they were refused. The choice is saved either way.
async function askForPush() {
  let result;
  try {
    result = await registerThisPhone(true);
  } catch (error) {
    Alert.alert(
      "Couldn't set up notifications on this phone",
      `Your choice is saved, but this phone won't get notifications yet. The app tries again each time it opens. (${errorMessage(error)})`,
    );
    return;
  }
  if (result === 'denied') {
    Alert.alert(
      'Notifications are turned off',
      "To get these, allow notifications for Household Tracker in your phone's settings.",
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open settings', onPress: () => Linking.openSettings() },
      ],
    );
  }
}

const MINUTE_OPTIONS = ['00', '15', '30', '45'].map((value) => ({ value, label: `:${value}` }));

function SummarySection(props: { memberId: string; householdId: string; canChange: boolean }) {
  const queryClient = useQueryClient();
  const key = ['households', props.householdId, 'notifications', 'summary'];
  const summary = useQuery({ queryKey: key, queryFn: () => getSummarySettings(props.memberId) });

  const save = useMutation({
    mutationFn: (settings: SummarySettings) => saveSummarySettings(props.memberId, settings),
    onMutate: (settings) => queryClient.setQueryData(key, settings),
    onError: (error) => Alert.alert("That change didn't save", errorMessage(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });

  if (summary.data === undefined) return null;
  const current = summary.data ?? { enabled: false, send_at: DEFAULT_SEND_AT, time_zone: deviceTimeZone() };
  // Every save records this phone's time zone, so the summary follows the member if they move.
  const change = (update: Partial<SummarySettings>) =>
    save.mutate({ ...current, ...update, time_zone: deviceTimeZone() });
  const minutes = toMinutes(current.send_at);

  return (
    <View style={styles.section}>
      <SectionHeader title="Daily summary" />
      <Group>
        <Row>
          <View style={styles.rowText}>
            <Text style={type.body}>Daily summary</Text>
            <Text style={type.hint}>Only sent if something is low or out.</Text>
          </View>
          <Toggle
            value={current.enabled}
            onValueChange={(enabled) => {
              change({ enabled });
              if (enabled) askForPush();
            }}
            disabled={!props.canChange}
            accessibilityLabel="Daily summary"
          />
        </Row>

        {current.enabled && (
          <Row>
            <Text style={[type.body, styles.rowText]}>Send at</Text>
            <View style={styles.stepper}>
              <Pressable
                style={({ pressed }) => [styles.stepButton, pressed && styles.pressed]}
                onPress={() => change({ send_at: fromMinutes(minutes - 60) })}
                disabled={!props.canChange}
                accessibilityRole="button"
                accessibilityLabel="An hour earlier"
              >
                <Icon name="minus" size={18} />
              </Pressable>
              <Text style={styles.time} accessibilityLabel={`Summary time: ${formatTime(current.send_at)}`}>
                {formatTime(current.send_at)}
              </Text>
              <Pressable
                style={({ pressed }) => [styles.stepButton, pressed && styles.pressed]}
                onPress={() => change({ send_at: fromMinutes(minutes + 60) })}
                disabled={!props.canChange}
                accessibilityRole="button"
                accessibilityLabel="An hour later"
              >
                <Icon name="plus" size={18} />
              </Pressable>
            </View>
          </Row>
        )}

        {current.enabled && (
          <View style={styles.minutes}>
            <ChoiceChips
              options={MINUTE_OPTIONS}
              selected={current.send_at.slice(3, 5)}
              onSelect={(minute) =>
                props.canChange && change({ send_at: `${current.send_at.slice(0, 3)}${minute}` })
              }
            />
            <Text style={type.hint}>In this phone's time zone ({current.time_zone}).</Text>
          </View>
        )}
      </Group>
    </View>
  );
}

export default function NotificationsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const isOnline = useIsOnline();

  const members = useQuery({ queryKey: ['households', id, 'members'], queryFn: () => listMembers(id) });
  const categories = useQuery({
    queryKey: ['households', id, 'categories'],
    queryFn: () => listCategories(id),
  });
  const items = useQuery({ queryKey: ['households', id, 'items'], queryFn: () => listItems(id) });
  const me = members.data?.find((member) => member.user_id === session?.user.id);
  const followedKey = ['households', id, 'notifications', 'followed'];
  const followed = useQuery({
    queryKey: followedKey,
    queryFn: () => listFollowedItems(me!.id),
    enabled: !!me,
  });

  const toggle = useMutation({
    mutationFn: ({ itemId, follow }: { itemId: string; follow: boolean }) =>
      setFollowing(me!.id, itemId, follow),
    onMutate: ({ itemId, follow }) =>
      queryClient.setQueryData<string[]>(followedKey, (ids = []) =>
        follow ? [...ids, itemId] : ids.filter((candidate) => candidate !== itemId),
      ),
    onError: (error) => Alert.alert("That change didn't save", errorMessage(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: followedKey }),
  });

  if (!me || !categories.data || !items.data || !followed.data) {
    const failure = members.error ?? categories.error ?? items.error ?? followed.error;
    return (
      <MessageScreen>{failure && <Text style={type.body}>{errorMessage(failure)}</Text>}</MessageScreen>
    );
  }

  const followedIds = new Set(followed.data);

  return (
    <Screen>
      {!isOnline && (
        <Banner>You're offline. Showing saved settings; changes are turned off until you reconnect.</Banner>
      )}

      {!canUsePush() && (
        <Banner icon="bell-off">
          This version of the app can't receive notifications. Your choices are still saved.
        </Banner>
      )}

      <SummarySection memberId={me.id} householdId={id} canChange={isOnline} />

      <View style={styles.intro}>
        <Text style={type.heading}>Items</Text>
        <Text style={type.hint}>
          Tell me when these get low or run out. You won't be told about changes you make yourself.
        </Text>
        {items.data.length === 0 && <Text style={type.body}>No items yet.</Text>}
      </View>

      {categories.data.map((category) => {
        const categoryItems = items.data.filter((item) => item.category_id === category.id);
        if (categoryItems.length === 0) return null;
        return (
          <View key={category.id} style={styles.section}>
            <SectionHeader title={category.name} />
            <Group>
              {categoryItems.map((item) => (
                <Row key={item.id}>
                  <Text style={[type.body, styles.rowText]}>{item.name}</Text>
                  <Toggle
                    value={followedIds.has(item.id)}
                    onValueChange={(follow) => {
                      toggle.mutate({ itemId: item.id, follow });
                      if (follow) askForPush();
                    }}
                    disabled={!isOnline}
                    accessibilityLabel={`Notify me about ${item.name}`}
                  />
                </Row>
              ))}
            </Group>
          </View>
        );
      })}
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 16,
  },
  intro: {
    gap: 4,
    marginTop: 8,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  stepper: {
    alignItems: 'center',
    borderColor: colors.border,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    height: 44,
  },
  stepButton: {
    alignItems: 'center',
    borderRadius: 10,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  pressed: {
    backgroundColor: colors.pressed,
  },
  time: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 16,
    fontVariant: ['tabular-nums'],
    minWidth: 80,
    textAlign: 'center',
  },
  minutes: {
    gap: 10,
    paddingBottom: 16,
    paddingRight: 16,
    paddingTop: 12,
  },
});
