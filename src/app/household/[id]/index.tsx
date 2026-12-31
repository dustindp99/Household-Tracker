import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthProvider';
import { StatusBadge } from '@/components/StatusBadge';
import { Stepper } from '@/components/Stepper';
import { StockHamster } from '@/components/StockHamster';
import { errorMessage, getHousehold, listMembers } from '@/lib/households';
import {
  canEditItems,
  type Category,
  countStatuses,
  formatItemCount,
  formatStock,
  formatToBuy,
  type Item,
  itemStatus,
  listCategories,
  listItems,
  listSpots,
  nestSpots,
  type Spot,
  stockLevel,
} from '@/lib/items';
import { useHouseholdSync } from '@/lib/useHouseholdSync';
import { useIsOnline } from '@/lib/useIsOnline';
import { useStockChange } from '@/lib/useStock';
import {
  Banner,
  Button,
  Group,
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
  const spots = useQuery({ queryKey: ['households', id, 'spots'], queryFn: () => listSpots(id) });
  const items = useQuery({ queryKey: ['households', id, 'items'], queryFn: () => listItems(id) });
  const [openSpots, setOpenSpots] = useState<string[]>([]);
  // Spots can be missing while everything else is saved, such as offline just after updating from
  // a version without them. Then items are shown without spots, and stay shown while it retries.
  const [showWithoutSpots, setShowWithoutSpots] = useState(false);
  const spotsFailed = !spots.data && spots.isFetched;
  if (!showWithoutSpots && !spots.data && (spotsFailed || spots.fetchStatus === 'paused')) {
    setShowWithoutSpots(true);
  }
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
  const failure = household.error ?? members.error ?? categories.error ?? spots.error ?? items.error;

  function toggleSpot(spotId: string) {
    setOpenSpots((open) =>
      open.includes(spotId) ? open.filter((openId) => openId !== spotId) : [...open, spotId],
    );
  }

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
  if (
    household.data === undefined ||
    !members.data ||
    !categories.data ||
    !items.data ||
    (!spots.data && !showWithoutSpots)
  ) {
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
  const allItems = items.data;
  const allSpots = spots.data ?? [];

  const renderItem = (item: Item) => (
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
  );

  function renderSpot(spot: Spot, innerSpots: Spot[], category: Category, outerSpot?: Spot) {
    const spotItems = allItems.filter((item) => item.spot_id === spot.id);
    // Counts what's in the inner spots too, so nothing in them goes unnoticed.
    const everything = allItems.filter(
      (item) => item.spot_id === spot.id || innerSpots.some((inner) => inner.id === item.spot_id),
    );
    const counts = countStatuses(everything);
    const isOpen = openSpots.includes(spot.id);
    const summary = everything.length === 0 ? 'Empty' : formatItemCount(everything.length);
    const placeName = `${spot.name} in ${outerSpot?.name ?? category.name}`;
    const label = [
      spot.name,
      summary,
      counts.low > 0 && `${counts.low} low`,
      counts.out > 0 && `${counts.out} out`,
    ];
    return (
      <View key={spot.id}>
        <Pressable
          style={({ pressed }) => [styles.spot, pressed && styles.pressed]}
          onPress={() => toggleSpot(spot.id)}
          accessibilityRole="button"
          accessibilityLabel={label.filter(Boolean).join(', ')}
          aria-expanded={isOpen}
        >
          <Icon name={isOpen ? 'chevron-down' : 'chevron-right'} />
          <View style={styles.spotText}>
            <Text style={[type.body, styles.spotName]}>{spot.name}</Text>
            <Text style={type.small}>{summary}</Text>
          </View>
          <StatusBadge status="low" count={counts.low} />
          <StatusBadge status="out" count={counts.out} />
        </Pressable>

        {isOpen && (
          <Group style={styles.spotContents}>
            {spotItems.length === 0 && innerSpots.length === 0 && (
              <Row>
                <Text style={type.hint}>No items yet.</Text>
              </Row>
            )}

            {innerSpots.map((inner) => renderSpot(inner, [], category, spot))}

            {spotItems.map(renderItem)}

            {canEdit && (
              <View style={styles.placeActions}>
                <Button
                  variant="text"
                  icon="plus"
                  title="Add item"
                  accessibilityLabel={`Add item to ${placeName}`}
                  onPress={() =>
                    router.push({
                      pathname: '/household/[id]/item',
                      params: { id, categoryId: category.id, spotId: spot.id },
                    })
                  }
                />
                {!spot.parent_id && (
                  <Button
                    variant="text"
                    icon="plus"
                    title="Add spot"
                    accessibilityLabel={`Add spot to ${placeName}`}
                    onPress={() =>
                      router.push({
                        pathname: '/household/[id]/spot',
                        params: { id, categoryId: category.id, parentId: spot.id },
                      })
                    }
                  />
                )}
                <Button
                  variant="text"
                  title="Edit"
                  accessibilityLabel={`Edit ${placeName}`}
                  style={styles.editSpot}
                  onPress={() =>
                    router.push({ pathname: '/household/[id]/spot', params: { id, spotId: spot.id } })
                  }
                />
              </View>
            )}
          </Group>
        )}
      </View>
    );
  }

  return (
    <Screen>
      {header}
      <View style={styles.hero}>
        <StockHamster level={stockLevel(allItems)} />
        <View style={styles.heroText}>
          <Text style={type.title} accessibilityRole="header">
            {household.data.name}
          </Text>
          {allItems.length > 0 && <Text style={type.small}>{formatToBuy(toBuy)}</Text>}
          <Text style={type.small}>{memberCount === 1 ? '1 member' : `${memberCount} members`}</Text>
        </View>
      </View>

      {offlineBanner}
      {isOnline && spotsFailed && (
        <Banner icon="alert-circle">Spots couldn't be loaded, so items are shown without them.</Banner>
      )}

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
        const categorySpots = allSpots.filter((spot) => spot.category_id === category.id);
        // Goes by the spots on screen, so an item still shows here if its spot was just deleted.
        const looseItems = allItems.filter(
          (item) =>
            item.category_id === category.id && !categorySpots.some((spot) => spot.id === item.spot_id),
        );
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
              {categorySpots.length === 0 && looseItems.length === 0 && (
                <Row>
                  <Text style={type.hint}>No items yet.</Text>
                </Row>
              )}

              {nestSpots(categorySpots).map(({ spot, innerSpots }) => renderSpot(spot, innerSpots, category))}

              {looseItems.map(renderItem)}

              {canEdit && (
                <View style={styles.placeActions}>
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
                  <Button
                    variant="text"
                    icon="plus"
                    title="Add spot"
                    accessibilityLabel={`Add spot to ${category.name}`}
                    onPress={() =>
                      router.push({
                        pathname: '/household/[id]/spot',
                        params: { id, categoryId: category.id },
                      })
                    }
                  />
                </View>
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
  spot: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
    minHeight: 60,
    paddingRight: 16,
    paddingVertical: 8,
  },
  spotText: {
    flex: 1,
    gap: 1,
  },
  spotName: {
    fontFamily: fonts.bold,
  },
  // A group within the category's group, stepped in to line up with the spot's name.
  spotContents: {
    borderBottomWidth: 0,
    borderColor: colors.divider,
    marginLeft: 30,
    marginRight: 0,
    paddingLeft: 0,
  },
  placeActions: {
    columnGap: 22,
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingRight: 16,
  },
  editSpot: {
    marginLeft: 'auto',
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
