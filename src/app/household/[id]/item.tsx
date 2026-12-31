import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { ChoiceChips } from '@/components/ChoiceChips';
import { errorMessage } from '@/lib/households';
import {
  type Category,
  createItem,
  deleteItem,
  type Item,
  type ItemChanges,
  listCategories,
  listItems,
  listSpots,
  nestSpots,
  parseCount,
  type Spot,
  type TrackingType,
  updateItem,
} from '@/lib/items';
import { Button, ErrorText, Field, Group, MessageScreen, Row, Screen, Toggle } from '@/ui/components';
import { type } from '@/ui/theme';

const TRACKING_OPTIONS: { value: TrackingType; label: string }[] = [
  { value: 'counter', label: 'Counter' },
  { value: 'yes_no', label: 'Yes/No' },
];

const STOCK_OPTIONS: { value: 'yes' | 'no'; label: string }[] = [
  { value: 'yes', label: 'Yes, we have it' },
  { value: 'no', label: "No, we're out" },
];

const NO_SPOT = 'none';

type Place = { categoryId: string; spotId: string | null };

function ItemForm(props: {
  householdId: string;
  categories: Category[];
  spots: Spot[];
  initialCategoryId: string;
  initialSpotId?: string;
  item?: Item;
}) {
  const { householdId, categories, item } = props;
  const queryClient = useQueryClient();
  const [name, setName] = useState(item?.name ?? '');
  const [chosenPlace, setChosenPlace] = useState<Place | null>(null);
  const [trackingType, setTrackingType] = useState<TrackingType>(item?.tracking_type ?? 'counter');
  const [quantity, setQuantity] = useState(item?.quantity?.toString() ?? '0');
  const [inStock, setInStock] = useState<'yes' | 'no'>(item?.in_stock === false ? 'no' : 'yes');
  const [threshold, setThreshold] = useState(item?.low_threshold?.toString() ?? '');
  const [markedLow, setMarkedLow] = useState(item?.marked_low ?? false);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  // Until someone chooses a place here, the form follows the item's own, which another member can
  // change while it's open.
  const startingPlace: Place = item
    ? { categoryId: item.category_id, spotId: item.spot_id }
    : { categoryId: props.initialCategoryId, spotId: props.initialSpotId ?? null };
  const place = chosenPlace ?? startingPlace;
  const { categoryId } = place;
  const categorySpots = props.spots.filter((spot) => spot.category_id === categoryId);
  // Another member can delete the chosen spot while this form is open.
  const spotId = categorySpots.some((spot) => spot.id === place.spotId) ? place.spotId : null;

  const isCounter = trackingType === 'counter';
  const parsedQuantity = parseCount(quantity);
  const parsedThreshold = parseCount(threshold);
  const isThresholdValid = !threshold.trim() || (parsedThreshold !== null && parsedThreshold >= 1);
  const isValid = !!name.trim() && (!isCounter || (parsedQuantity !== null && isThresholdValid));
  // An item that's out is already on the grocery list, so "running low" only applies to one you have.
  const wouldBeOut = isCounter ? parsedQuantity === 0 : inStock === 'no';

  function choosePlace(next: Place) {
    if (next.categoryId === categoryId && next.spotId === spotId) return;
    const isBackToStart =
      next.categoryId === startingPlace.categoryId && next.spotId === startingPlace.spotId;
    setChosenPlace(isBackToStart ? null : next);
  }

  function chooseCategory(id: string) {
    if (id !== categoryId) choosePlace({ categoryId: id, spotId: null });
  }

  async function run(action: () => Promise<void>) {
    setIsBusy(true);
    setError(null);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: ['households', householdId] });
      router.back();
    } catch (actionError) {
      setError(errorMessage(actionError));
      setIsBusy(false);
    }
  }

  function save() {
    const lowThreshold = isCounter && threshold.trim() ? parsedThreshold : null;
    const stock = isCounter
      ? { quantity: parsedQuantity, in_stock: null }
      : { quantity: null, in_stock: inStock === 'yes' };

    if (!item) {
      return run(() =>
        createItem({
          household_id: householdId,
          category_id: categoryId,
          spot_id: spotId,
          name,
          tracking_type: trackingType,
          low_threshold: lowThreshold,
          marked_low: markedLow && !wouldBeOut,
          ...stock,
        }),
      );
    }

    const changes: ItemChanges = { name, low_threshold: lowThreshold };
    // Sent as a pair, and only if chosen here, so saving a rename can't undo another member's move.
    if (chosenPlace) {
      changes.category_id = categoryId;
      changes.spot_id = spotId;
    }
    // Stock is left out unless edited here, so saving a rename can't overwrite another member's update.
    if (isCounter && parsedQuantity !== item.quantity) {
      changes.quantity = parsedQuantity;
    }
    if (!isCounter && stock.in_stock !== item.in_stock) {
      changes.in_stock = stock.in_stock;
    }
    if (!wouldBeOut && markedLow !== item.marked_low) {
      changes.marked_low = markedLow;
    }
    return run(() => updateItem(item.id, changes));
  }

  function confirmDelete(target: Item) {
    Alert.alert(`Delete ${target.name}?`, 'This permanently removes it from the household.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => run(() => deleteItem(target.id)) },
    ]);
  }

  return (
    <Screen keyboardShouldPersistTaps="handled">
      <Field
        label="Item name"
        value={name}
        onChangeText={setName}
        placeholder="Eggs"
        autoCapitalize="sentences"
        maxLength={80}
      />

      <View style={styles.field}>
        <Text style={type.label}>Category</Text>
        <ChoiceChips
          options={categories.map((category) => ({ value: category.id, label: category.name }))}
          selected={categoryId}
          onSelect={chooseCategory}
        />
      </View>

      {categorySpots.length > 0 && (
        <View style={styles.field}>
          <Text style={type.label}>Spot (optional)</Text>
          <ChoiceChips
            options={[
              { value: NO_SPOT, label: 'No spot' },
              ...nestSpots(categorySpots).flatMap(({ spot, innerSpots }) => [
                { value: spot.id, label: spot.name },
                ...innerSpots.map((inner) => ({ value: inner.id, label: `${spot.name} > ${inner.name}` })),
              ]),
            ]}
            selected={spotId ?? NO_SPOT}
            onSelect={(value) => choosePlace({ categoryId, spotId: value === NO_SPOT ? null : value })}
          />
        </View>
      )}

      {!item && (
        <View style={styles.field}>
          <Text style={type.label}>How do you want to track it?</Text>
          <ChoiceChips options={TRACKING_OPTIONS} selected={trackingType} onSelect={setTrackingType} />
        </View>
      )}

      {isCounter ? (
        <>
          <Field
            label="How many do you have?"
            value={quantity}
            onChangeText={setQuantity}
            accessibilityLabel="Quantity"
            keyboardType="number-pad"
            maxLength={6}
          />
          <Field
            label="Low when at or below (optional)"
            value={threshold}
            onChangeText={setThreshold}
            placeholder="2"
            accessibilityLabel="Low threshold"
            keyboardType="number-pad"
            maxLength={6}
          />
        </>
      ) : (
        <View style={styles.field}>
          <Text style={type.label}>Do you have it?</Text>
          <ChoiceChips options={STOCK_OPTIONS} selected={inStock} onSelect={setInStock} />
        </View>
      )}

      {!wouldBeOut && (
        <Group>
          <Row>
            <View style={styles.switchText}>
              <Text style={type.body}>Running low</Text>
              <Text style={type.hint}>Puts it on the grocery list until it's restocked.</Text>
            </View>
            <Toggle value={markedLow} onValueChange={setMarkedLow} accessibilityLabel="Running low" />
          </Row>
        </Group>
      )}

      <Button title="Save" onPress={save} disabled={isBusy || !isValid} />
      {item && (
        <Button
          variant="danger"
          icon="trash-2"
          title="Delete item"
          onPress={() => confirmDelete(item)}
          disabled={isBusy}
        />
      )}
      {error && <ErrorText>{error}</ErrorText>}
    </Screen>
  );
}

export default function ItemScreen() {
  const { id, itemId, categoryId, spotId } = useLocalSearchParams<{
    id: string;
    itemId?: string;
    categoryId?: string;
    spotId?: string;
  }>();
  const categories = useQuery({
    queryKey: ['households', id, 'categories'],
    queryFn: () => listCategories(id),
  });
  const items = useQuery({ queryKey: ['households', id, 'items'], queryFn: () => listItems(id) });
  const spots = useQuery({ queryKey: ['households', id, 'spots'], queryFn: () => listSpots(id) });

  if (categories.isPending || items.isPending || spots.isPending) {
    return <MessageScreen />;
  }

  const item = items.data?.find((candidate) => candidate.id === itemId);
  const initialCategoryId = item?.category_id ?? categoryId;
  if (categories.isError || items.isError || spots.isError || !initialCategoryId || (itemId && !item)) {
    return (
      <MessageScreen>
        <Text style={type.body}>This item couldn't be loaded. It may have been deleted.</Text>
      </MessageScreen>
    );
  }

  return (
    <ItemForm
      householdId={id}
      categories={categories.data}
      spots={spots.data}
      initialCategoryId={initialCategoryId}
      initialSpotId={spotId}
      item={item}
    />
  );
}

const styles = StyleSheet.create({
  field: {
    gap: 8,
  },
  switchText: {
    flex: 1,
    gap: 2,
  },
});
