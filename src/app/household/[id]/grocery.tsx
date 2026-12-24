import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Button, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthProvider';
import { BoughtDialog } from '@/components/BoughtDialog';
import { StatusBadge } from '@/components/StatusBadge';
import { errorMessage, listMembers } from '@/lib/households';
import { canEditItems, groceryList, type Item, itemStatus, listCategories, listItems } from '@/lib/items';
import { useIsOnline } from '@/lib/useIsOnline';
import { useStockChange } from '@/lib/useStock';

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
    return (
      <View style={styles.container}>
        {failure && <Text style={styles.body}>{errorMessage(failure)}</Text>}
      </View>
    );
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

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.container}>
      {!isOnline && (
        <Text style={styles.banner} accessibilityRole="alert">
          You're offline. Showing the saved list; checking items off is turned off until you reconnect.
        </Text>
      )}

      {canCheckOff && (
        <Button
          title="Import what you bought"
          onPress={() => router.push({ pathname: '/household/[id]/import', params: { id } })}
        />
      )}

      {sections.length === 0 && (
        <Text style={styles.body}>
          Nothing to buy. Items show up here when they run out or get low.
        </Text>
      )}

      {sections.map(({ category, items: sectionItems }) => (
        <View key={category.id} style={styles.section}>
          <Text style={styles.heading}>{category.name}</Text>
          {sectionItems.map((item) => (
            <View key={item.id} style={styles.row}>
              <View style={styles.name}>
                <Text style={styles.body}>{item.name}</Text>
                <StatusBadge status={itemStatus(item)} />
                {item.tracking_type === 'counter' && itemStatus(item) === 'low' && (
                  <Text style={styles.hint}>{item.quantity} left</Text>
                )}
              </View>
              {canCheckOff && (
                <Button
                  title="Bought"
                  onPress={() => checkOff(item)}
                  accessibilityLabel={`Bought ${item.name}`}
                />
              )}
            </View>
          ))}
        </View>
      ))}

      <BoughtDialog
        itemName={buying?.name ?? null}
        onCancel={() => setBuying(null)}
        onConfirm={(bought) => {
          if (buying) stock.restock(buying, bought);
          setBuying(null);
        }}
      />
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
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#ccc',
    flexDirection: 'row',
    gap: 12,
    minHeight: 56,
  },
  name: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingVertical: 12,
  },
  banner: {
    backgroundColor: '#fff4ce',
    borderRadius: 8,
    color: '#5c4400',
    fontSize: 14,
    padding: 12,
  },
});
