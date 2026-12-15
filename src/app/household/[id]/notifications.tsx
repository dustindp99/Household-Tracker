import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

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
import { useIsOnline } from '@/lib/useIsOnline';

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
      <View style={styles.row}>
        <View style={styles.rowText}>
          <Text style={styles.body}>Daily summary</Text>
          <Text style={styles.hint}>Only sent if something is low or out.</Text>
        </View>
        <Switch
          value={current.enabled}
          onValueChange={(enabled) => change({ enabled })}
          disabled={!props.canChange}
          accessibilityLabel="Daily summary"
        />
      </View>

      {current.enabled && (
        <>
          <View style={styles.row}>
            <Text style={[styles.body, styles.rowText]}>Send at</Text>
            <Pressable
              style={styles.stepButton}
              onPress={() => change({ send_at: fromMinutes(minutes - 60) })}
              disabled={!props.canChange}
              accessibilityRole="button"
              accessibilityLabel="An hour earlier"
            >
              <Text style={styles.stepSymbol}>−</Text>
            </Pressable>
            <Text style={styles.time} accessibilityLabel={`Summary time: ${formatTime(current.send_at)}`}>
              {formatTime(current.send_at)}
            </Text>
            <Pressable
              style={styles.stepButton}
              onPress={() => change({ send_at: fromMinutes(minutes + 60) })}
              disabled={!props.canChange}
              accessibilityRole="button"
              accessibilityLabel="An hour later"
            >
              <Text style={styles.stepSymbol}>+</Text>
            </Pressable>
          </View>
          <ChoiceChips
            options={MINUTE_OPTIONS}
            selected={current.send_at.slice(3, 5)}
            onSelect={(minute) =>
              props.canChange && change({ send_at: `${current.send_at.slice(0, 3)}${minute}` })
            }
          />
          <Text style={styles.hint}>In this phone's time zone ({current.time_zone}).</Text>
        </>
      )}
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
      <View style={styles.container}>
        {failure && <Text style={styles.body}>{errorMessage(failure)}</Text>}
      </View>
    );
  }

  const followedIds = new Set(followed.data);

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.container}>
      {!isOnline && (
        <Text style={styles.banner} accessibilityRole="alert">
          You're offline. Showing saved settings; changes are turned off until you reconnect.
        </Text>
      )}

      <SummarySection memberId={me.id} householdId={id} canChange={isOnline} />

      <View style={styles.section}>
        <Text style={styles.heading}>Items</Text>
        <Text style={styles.hint}>
          Tell me when these get low or run out. You won't be told about changes you make yourself.
        </Text>
        {items.data.length === 0 && <Text style={styles.body}>No items yet.</Text>}
      </View>

      {categories.data.map((category) => {
        const categoryItems = items.data.filter((item) => item.category_id === category.id);
        if (categoryItems.length === 0) return null;
        return (
          <View key={category.id} style={styles.section}>
            <Text style={styles.subheading}>{category.name}</Text>
            {categoryItems.map((item) => (
              <View key={item.id} style={[styles.row, styles.itemRow]}>
                <Text style={[styles.body, styles.rowText]}>{item.name}</Text>
                <Switch
                  value={followedIds.has(item.id)}
                  onValueChange={(follow) => toggle.mutate({ itemId: item.id, follow })}
                  disabled={!isOnline}
                  accessibilityLabel={`Notify me about ${item.name}`}
                />
              </View>
            ))}
          </View>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: '#fff',
  },
  container: {
    flexGrow: 1,
    backgroundColor: '#fff',
    gap: 24,
    padding: 24,
  },
  section: {
    gap: 8,
  },
  heading: {
    fontSize: 18,
    fontWeight: '600',
  },
  subheading: {
    fontSize: 16,
    fontWeight: '600',
  },
  body: {
    flexShrink: 1,
    fontSize: 16,
  },
  hint: {
    fontSize: 14,
    color: '#555',
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    minHeight: 48,
  },
  itemRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#ccc',
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  stepButton: {
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#ccc',
    borderRadius: 20,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  stepSymbol: {
    color: '#1a5fb4',
    fontSize: 22,
  },
  time: {
    fontSize: 16,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
    minWidth: 80,
    textAlign: 'center',
  },
  banner: {
    backgroundColor: '#fff4ce',
    borderRadius: 8,
    color: '#5c4400',
    fontSize: 14,
    padding: 12,
  },
});
