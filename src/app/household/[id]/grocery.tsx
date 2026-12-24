import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthProvider';
import { BoughtDialog } from '@/components/BoughtDialog';
import { StatusBadge } from '@/components/StatusBadge';
import { errorMessage, listMembers } from '@/lib/households';
import { canEditItems, groceryList, type Item, itemStatus, listCategories, listItems } from '@/lib/items';
import { useIsOnline } from '@/lib/useIsOnline';
import { useStockChange } from '@/lib/useStock';
import { Banner, Button, Group, MessageScreen, Row, Screen, SectionHeader } from '@/ui/components';
import { colors, type } from '@/ui/theme';

// Opened from the household screen, which stays mounted underneath and keeps live sync running.
export default function GroceryListScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const members = useQuery({ queryKey: ['households', id, 'members'], queryFn: () => listMembers(id) });
  const categories = useQuery({
    queryKey: ['households', id, 'categories'],
    queryFn: () => listCategories(id),
  });
  const items = useQuery({ queryKey: ['households', id, 'items'], queryFn: () => listItems(id) });
  const stock = useStockChange(id);
  const isOnline = useIsOnline();
  const [buying, setBuying] = useState<Item | null>(null);

  if (!members.data || !categories.data || !items.data) {
    const failure = members.error ?? categories.error ?? items.error;
    return <MessageScreen>{failure && <Text style={type.body}>{errorMessage(failure)}</Text>}</MessageScreen>;
  }

  const me = members.data.find((member) => member.user_id === session?.user.id);
  const canCheckOff = canEditItems(me?.role) && isOnline;
  const sections = groceryList(categories.data, items.data);

  function checkOff(item: Item) {
    if (item.tracking_type === 'counter') {
      setBuying(item);
    } else {
      stock.restock(item, 1);
    }
  }

  const count = sections.reduce((total, section) => total + section.items.length, 0);

  return (
    <Screen>
      {!isOnline && (
        <Banner>You're offline. Showing the saved list; checking items off is turned off until you reconnect.</Banner>
      )}

      {sections.length > 0 && <Text style={type.small}>{count === 1 ? '1 item to buy' : `${count} items to buy`}</Text>}

      {canCheckOff && (
        <Button
          variant="outline"
          icon="download"
          title="Import what you bought"
          onPress={() => router.push({ pathname: '/household/[id]/import', params: { id } })}
        />
      )}

      {sections.length === 0 && (
        <Text style={type.body}>Nothing to buy. Items show up here when they run out or get low.</Text>
      )}

      {sections.map(({ category, items: sectionItems }) => (
        <View key={category.id} style={styles.section}>
          <SectionHeader title={category.name} />
          <Group>
            {sectionItems.map((item) => (
              <Row key={item.id}>
                {canCheckOff && (
                  <Pressable
                    style={({ pressed }) => [styles.check, pressed && styles.pressed]}
                    onPress={() => checkOff(item)}
                    accessibilityRole="button"
                    accessibilityLabel={`Bought ${item.name}`}
                  >
                    <View style={styles.box} />
                  </Pressable>
                )}
                <Text style={[type.body, styles.name]}>{item.name}</Text>
                <View style={styles.status}>
                  <StatusBadge status={itemStatus(item)} />
                  {item.tracking_type === 'counter' && itemStatus(item) === 'low' && (
                    <Text style={type.small}>{item.quantity} left</Text>
                  )}
                </View>
              </Row>
            ))}
          </Group>
        </View>
      ))}

      {canCheckOff && sections.length > 0 && (
        <Text style={type.hint}>Check an item off when you've bought it. Counted items ask how many.</Text>
      )}

      <BoughtDialog
        itemName={buying?.name ?? null}
        onCancel={() => setBuying(null)}
        onConfirm={(bought) => {
          if (buying) stock.restock(buying, bought);
          setBuying(null);
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 16,
  },
  check: {
    alignItems: 'center',
    borderRadius: 22,
    height: 44,
    justifyContent: 'center',
    marginLeft: -12,
    width: 44,
  },
  pressed: {
    backgroundColor: colors.pressed,
  },
  box: {
    borderColor: colors.faint,
    borderRadius: 6,
    borderWidth: 1.5,
    height: 22,
    width: 22,
  },
  name: {
    flex: 1,
  },
  status: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
  },
});
