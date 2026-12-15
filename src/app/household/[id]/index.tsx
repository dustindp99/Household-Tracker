import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { Button, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthProvider';
import { StatusBadge } from '@/components/StatusBadge';
import { Stepper } from '@/components/Stepper';
import { errorMessage, getHousehold, listMembers } from '@/lib/households';
import {
  canEditItems,
  formatStock,
  itemStatus,
  listCategories,
  listItems,
} from '@/lib/items';
import { useHouseholdSync } from '@/lib/useHouseholdSync';
import { useIsOnline } from '@/lib/useIsOnline';
import { useStockChange } from '@/lib/useStock';

export default function InventoryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const queryClient = useQueryClient();

  const household = useQuery({ queryKey: ['households', id], queryFn: () => getHousehold(id) });
  const members = useQuery({ queryKey: ['households', id, 'members'], queryFn: () => listMembers(id) });
  const categories = useQuery({
    queryKey: ['households', id, 'categories'],
    queryFn: () => listCategories(id),
  });
  const items = useQuery({ queryKey: ['households', id, 'items'], queryFn: () => listItems(id) });
  const stock = useStockChange(id);
  const isOnline = useIsOnline();

  useHouseholdSync(id);

  useFocusEffect(
    useCallback(() => {
      queryClient.invalidateQueries({ queryKey: ['households', id] });
    }, [queryClient, id]),
  );

  const me = members.data?.find((member) => member.user_id === session?.user.id);
  const canEdit = canEditItems(me?.role) && isOnline;
  const failure = household.error ?? members.error ?? categories.error ?? items.error;

  const offlineBanner = !isOnline && (
    <Text style={styles.banner} accessibilityRole="alert">
      You're offline. Showing saved data; changes are turned off until you reconnect.
    </Text>
  );

  const header = (
    <Stack.Screen
      options={{
        title: household.data?.name ?? '',
        headerRight: () => (
          <Button title="Settings" onPress={() => router.push(`/household/${id}/settings`)} />
        ),
      }}
    />
  );

  // A failed refresh leaves the last good data in place, so only show an error if there's nothing to show.
  if (household.data === undefined || !members.data || !categories.data || !items.data) {
    return (
      <View style={styles.container}>
        {header}
        {offlineBanner}
        {failure && <Text style={styles.body}>{errorMessage(failure)}</Text>}
      </View>
    );
  }

  if (!household.data || !me) {
    return (
      <View style={styles.container}>
        <Text style={styles.body}>You no longer have access to this household.</Text>
      </View>
    );
  }

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.container}>
      {header}
      {offlineBanner}

      {categories.data.length > 0 && (
        <View style={styles.actions}>
          <Button
            title={`Grocery list (${items.data.filter((item) => itemStatus(item) !== 'ok').length})`}
            onPress={() => router.push({ pathname: '/household/[id]/grocery', params: { id } })}
          />
          <Button
            title="Notifications"
            onPress={() => router.push({ pathname: '/household/[id]/notifications', params: { id } })}
          />
        </View>
      )}

      {categories.data.length === 0 && (
        <Text style={styles.body}>
          {canEditItems(me.role)
            ? 'Add a category, such as Kitchen or Bathroom, to start tracking items.'
            : 'Nothing has been added to this household yet.'}
        </Text>
      )}

      {categories.data.map((category) => {
        const categoryItems = items.data.filter((item) => item.category_id === category.id);
        return (
          <View key={category.id} style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.heading}>{category.name}</Text>
              {canEdit && (
                <Button
                  title={`Edit ${category.name}`}
                  onPress={() =>
                    router.push({
                      pathname: '/household/[id]/category',
                      params: { id, categoryId: category.id },
                    })
                  }
                />
              )}
            </View>

            {categoryItems.length === 0 && <Text style={styles.hint}>No items yet.</Text>}

            {categoryItems.map((item) => (
              <View key={item.id} style={styles.row}>
                {canEdit ? (
                  <Link
                    href={{ pathname: '/household/[id]/item', params: { id, itemId: item.id } }}
                    asChild
                  >
                    <Pressable
                      style={styles.name}
                      accessibilityRole="button"
                      accessibilityHint="Edit this item"
                    >
                      <View style={styles.nameRow}>
                        <Text style={styles.body}>{item.name}</Text>
                        <StatusBadge status={itemStatus(item)} />
                      </View>
                    </Pressable>
                  </Link>
                ) : (
                  <View style={[styles.name, styles.nameRow]}>
                    <Text style={styles.body}>{item.name}</Text>
                    <StatusBadge status={itemStatus(item)} />
                  </View>
                )}

                {!canEdit ? (
                  <Text style={styles.stock}>{formatStock(item)}</Text>
                ) : item.tracking_type === 'counter' ? (
                  <Stepper
                    name={item.name}
                    value={item.quantity ?? 0}
                    onChange={(delta) => stock.adjust(item, delta)}
                  />
                ) : (
                  <View style={styles.toggle}>
                    <Text style={styles.stock}>{formatStock(item)}</Text>
                    <Switch
                      value={!!item.in_stock}
                      onValueChange={(inStock) => stock.setInStock(item, inStock)}
                      accessibilityLabel={`Have ${item.name}`}
                    />
                  </View>
                )}
              </View>
            ))}

            {canEdit && (
              <Button
                title={`Add item to ${category.name}`}
                onPress={() =>
                  router.push({
                    pathname: '/household/[id]/item',
                    params: { id, categoryId: category.id },
                  })
                }
              />
            )}
          </View>
        );
      })}

      {canEdit && (
        <Button
          title="Add category"
          onPress={() => router.push({ pathname: '/household/[id]/category', params: { id } })}
        />
      )}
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
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    justifyContent: 'space-between',
  },
  section: {
    gap: 8,
  },
  sectionHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  heading: {
    flexShrink: 1,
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
    flex: 1,
    paddingVertical: 12,
  },
  nameRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  toggle: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  banner: {
    backgroundColor: '#fff4ce',
    borderRadius: 8,
    color: '#5c4400',
    fontSize: 14,
    padding: 12,
  },
  stock: {
    fontSize: 16,
    fontWeight: '600',
  },
});
