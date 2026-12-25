import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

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
import {
  Banner,
  Button,
  Group,
  HouseMark,
  Icon,
  IconButton,
  MessageScreen,
  Row,
  Screen,
  SectionHeader,
  Toggle,
} from '@/ui/components';
import { colors, fonts, type } from '@/ui/theme';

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
    <Banner>You're offline. Showing saved data; changes are turned off until you reconnect.</Banner>
  );

  const header = (
    <Stack.Screen
      options={{
        title: '',
        headerRight: () => (
          <IconButton
            icon="settings"
            label="Household settings"
            onPress={() => router.push(`/household/${id}/settings`)}
          />
        ),
      }}
    />
  );

  // A failed refresh leaves the last good data in place, so only show an error if there's nothing to show.
  if (household.data === undefined || !members.data || !categories.data || !items.data) {
    return (
      <MessageScreen>
        {header}
        {offlineBanner}
        {failure && <Text style={type.body}>{errorMessage(failure)}</Text>}
      </MessageScreen>
    );
  }

  if (!household.data || !me) {
    return (
      <MessageScreen>
        <Text style={type.body}>You no longer have access to this household.</Text>
      </MessageScreen>
    );
  }

  const toBuy = items.data.filter((item) => itemStatus(item) !== 'ok').length;
  const memberCount = members.data.length;

  return (
    <Screen>
      {header}
      <View style={styles.hero}>
        <HouseMark />
        <View style={styles.heroText}>
          <Text style={type.title} accessibilityRole="header">
            {household.data.name}
          </Text>
          <Text style={type.small}>{memberCount === 1 ? '1 member' : `${memberCount} members`}</Text>
        </View>
      </View>

      {offlineBanner}

      {categories.data.length > 0 && (
        <View style={styles.actions}>
          <Pressable
            style={({ pressed }) => [styles.action, styles.actionDivider, pressed && styles.pressed]}
            onPress={() => router.push({ pathname: '/household/[id]/grocery', params: { id } })}
            accessibilityRole="button"
            accessibilityLabel={`Grocery list, ${toBuy} to buy`}
          >
            <Icon name="check-square" size={18} color={colors.accent} />
            <Text style={styles.actionText}>Grocery list</Text>
            {toBuy > 0 && (
              <View style={styles.count}>
                <Text style={styles.countText}>{toBuy}</Text>
              </View>
            )}
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.action, pressed && styles.pressed]}
            onPress={() => router.push({ pathname: '/household/[id]/notifications', params: { id } })}
            accessibilityRole="button"
          >
            <Icon name="bell" size={18} color={colors.accent} />
            <Text style={styles.actionText}>Notifications</Text>
          </Pressable>
        </View>
      )}

      {categories.data.length === 0 && (
        <Text style={type.body}>
          {canEditItems(me.role)
            ? 'Add a category, such as Kitchen or Bathroom, to start tracking items.'
            : 'Nothing has been added to this household yet.'}
        </Text>
      )}

      {categories.data.map((category) => {
        const categoryItems = items.data.filter((item) => item.category_id === category.id);
        return (
          <View key={category.id} style={styles.section}>
            <SectionHeader
              title={category.name}
              action={
                canEdit
                  ? {
                      title: 'Edit',
                      accessibilityLabel: `Edit ${category.name}`,
                      onPress: () =>
                        router.push({
                          pathname: '/household/[id]/category',
                          params: { id, categoryId: category.id },
                        }),
                    }
                  : undefined
              }
            />
            <Group>
              {categoryItems.length === 0 && (
                <Row>
                  <Text style={type.hint}>No items yet.</Text>
                </Row>
              )}

              {categoryItems.map((item) => (
                <Row key={item.id}>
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
                        <Text style={type.body}>{item.name}</Text>
                        <StatusBadge status={itemStatus(item)} />
                      </Pressable>
                    </Link>
                  ) : (
                    <View style={styles.name}>
                      <Text style={type.body}>{item.name}</Text>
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
                      <Text style={type.small}>{formatStock(item)}</Text>
                      <Toggle
                        value={!!item.in_stock}
                        onValueChange={(inStock) => stock.setInStock(item, inStock)}
                        accessibilityLabel={`Have ${item.name}`}
                      />
                    </View>
                  )}
                </Row>
              ))}

              {canEdit && (
                <Button
                  variant="text"
                  icon="plus"
                  title="Add item"
                  accessibilityLabel={`Add item to ${category.name}`}
                  onPress={() =>
                    router.push({
                      pathname: '/household/[id]/item',
                      params: { id, categoryId: category.id },
                    })
                  }
                />
              )}
            </Group>
          </View>
        );
      })}

      {canEdit && (
        <Button
          variant="secondary"
          icon="folder-plus"
          title="Add category"
          style={styles.addCategory}
          onPress={() => router.push({ pathname: '/household/[id]/category', params: { id } })}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
  },
  heroText: {
    flex: 1,
  },
  actions: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    overflow: 'hidden',
  },
  action: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
    minHeight: 52,
  },
  actionDivider: {
    borderColor: colors.border,
    borderRightWidth: 1,
  },
  actionText: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 15,
  },
  pressed: {
    backgroundColor: colors.pressed,
  },
  count: {
    alignItems: 'center',
    backgroundColor: colors.accent,
    borderRadius: 10,
    height: 20,
    justifyContent: 'center',
    minWidth: 20,
    paddingHorizontal: 6,
  },
  countText: {
    color: colors.onAccent,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  section: {
    gap: 16,
  },
  name: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 10,
    rowGap: 2,
    paddingVertical: 8,
  },
  toggle: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  stock: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 16,
  },
  addCategory: {
    marginTop: 8,
  },
});
