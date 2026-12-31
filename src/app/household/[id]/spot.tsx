import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { ChoiceChips } from '@/components/ChoiceChips';
import { errorMessage } from '@/lib/households';
import {
  type Category,
  createSpot,
  deleteSpot,
  formatItemCount,
  listCategories,
  listItems,
  listSpots,
  type Spot,
  type SpotChanges,
  updateSpot,
} from '@/lib/items';
import { Button, ErrorText, Field, MessageScreen, Screen } from '@/ui/components';
import { type } from '@/ui/theme';

function SpotForm(props: {
  householdId: string;
  category: Category;
  categorySpots: Spot[];
  initialParentId?: string;
  spot?: Spot;
  itemCount: number;
}) {
  const { householdId, category, categorySpots, spot, itemCount } = props;
  const queryClient = useQueryClient();
  const [name, setName] = useState(spot?.name ?? '');
  // Undefined until someone chooses here. Until then the form follows the spot's own place, which
  // another member can change while it's open.
  const [chosenParentId, setChosenParentId] = useState<string | null>();
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const innerSpots = spot ? categorySpots.filter((other) => other.parent_id === spot.id) : [];
  // Only one level: an inner spot can't hold this one, and a spot that holds others can't move into
  // another.
  const outerSpots = categorySpots.filter((other) => !other.parent_id && other.id !== spot?.id);
  const canMove = innerSpots.length === 0;
  const startingParentId = (spot ? spot.parent_id : props.initialParentId) ?? null;
  const wantedParentId = chosenParentId === undefined ? startingParentId : chosenParentId;
  // Another member can delete or move the outer spot while this form is open.
  const parent = outerSpots.find((other) => other.id === wantedParentId);

  function chooseParent(value: string) {
    const next = value === category.id ? null : value;
    setChosenParentId(next === startingParentId ? undefined : next);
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
    const parentId = parent?.id ?? null;
    if (!spot) {
      return run(() =>
        createSpot({ household_id: householdId, category_id: category.id, parent_id: parentId, name }),
      );
    }
    const changes: SpotChanges = { name };
    // Only if chosen here, so saving a rename can't undo another member's move.
    if (canMove && chosenParentId !== undefined) {
      changes.parent_id = parentId;
    }
    return run(() => updateSpot(spot.id, changes));
  }

  function confirmDelete(target: Spot) {
    const contents = [
      itemCount > 0 && formatItemCount(itemCount),
      innerSpots.length > 0 && (innerSpots.length === 1 ? '1 spot' : `${innerSpots.length} spots`),
    ].filter(Boolean);
    const outer = categorySpots.find((other) => other.id === target.parent_id);
    const consequence =
      contents.length === 0
        ? 'This spot has no items.'
        : `Its ${contents.join(' and ')} will be kept and moved back to ${outer?.name ?? category.name}.`;
    Alert.alert(`Delete ${target.name}?`, consequence, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => run(() => deleteSpot(target.id)) },
    ]);
  }

  return (
    <Screen keyboardShouldPersistTaps="handled">
      <Field
        label="Spot name"
        hint={`A place in ${category.name} to keep items.`}
        value={name}
        onChangeText={setName}
        placeholder="Fridge"
        autoCapitalize="sentences"
        maxLength={50}
      />
      {outerSpots.length > 0 && (
        <View style={styles.field}>
          <Text style={type.label}>Where is it?</Text>
          {canMove ? (
            <ChoiceChips
              options={[
                { value: category.id, label: category.name },
                ...outerSpots.map((other) => ({ value: other.id, label: other.name })),
              ]}
              selected={parent?.id ?? category.id}
              onSelect={chooseParent}
            />
          ) : (
            <Text style={type.hint}>
              In {category.name}. It has spots inside it, so it can't go inside another one.
            </Text>
          )}
        </View>
      )}
      <Button title="Save" onPress={save} disabled={isBusy || !name.trim()} />
      {spot && (
        <Button
          variant="danger"
          icon="trash-2"
          title="Delete spot"
          onPress={() => confirmDelete(spot)}
          disabled={isBusy}
        />
      )}
      {error && <ErrorText>{error}</ErrorText>}
    </Screen>
  );
}

// Opened with a spot to edit, or with the category, and perhaps the spot, to add a new one to.
export default function SpotScreen() {
  const { id, categoryId, parentId, spotId } = useLocalSearchParams<{
    id: string;
    categoryId?: string;
    parentId?: string;
    spotId?: string;
  }>();
  const categories = useQuery({
    queryKey: ['households', id, 'categories'],
    queryFn: () => listCategories(id),
  });
  const spots = useQuery({ queryKey: ['households', id, 'spots'], queryFn: () => listSpots(id) });
  const items = useQuery({ queryKey: ['households', id, 'items'], queryFn: () => listItems(id) });

  if (categories.isPending || spots.isPending || items.isPending) {
    return <MessageScreen />;
  }

  const spot = spots.data?.find((candidate) => candidate.id === spotId);
  const category = categories.data?.find((candidate) => candidate.id === (spot?.category_id ?? categoryId));
  if (!category || (spotId && !spot)) {
    return (
      <MessageScreen>
        <Text style={type.body}>This {spotId ? 'spot' : 'category'} no longer exists.</Text>
      </MessageScreen>
    );
  }

  const itemCount = (items.data ?? []).filter((item) => item.spot_id === spotId).length;
  return (
    <SpotForm
      householdId={id}
      category={category}
      categorySpots={(spots.data ?? []).filter((other) => other.category_id === category.id)}
      initialParentId={parentId}
      spot={spot}
      itemCount={itemCount}
    />
  );
}

const styles = StyleSheet.create({
  field: {
    gap: 8,
  },
});
