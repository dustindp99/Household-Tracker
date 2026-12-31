import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Text } from 'react-native';

import { errorMessage } from '@/lib/households';
import {
  type Category,
  createSpot,
  deleteSpot,
  formatItemCount,
  listCategories,
  listItems,
  listSpots,
  renameSpot,
  type Spot,
} from '@/lib/items';
import { Button, ErrorText, Field, MessageScreen, Screen } from '@/ui/components';
import { type } from '@/ui/theme';

function SpotForm(props: { householdId: string; category: Category; spot?: Spot; itemCount: number }) {
  const { householdId, category, spot, itemCount } = props;
  const queryClient = useQueryClient();
  const [name, setName] = useState(spot?.name ?? '');
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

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
    return run(() => (spot ? renameSpot(spot.id, name) : createSpot(householdId, category.id, name)));
  }

  function confirmDelete(target: Spot) {
    const consequence =
      itemCount === 0
        ? 'This spot has no items.'
        : `Its ${formatItemCount(itemCount)} will be kept and moved back to ${category.name}.`;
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

// Opened with a spot to edit, or with the category to add a new one to.
export default function SpotScreen() {
  const { id, categoryId, spotId } = useLocalSearchParams<{
    id: string;
    categoryId?: string;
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
  return <SpotForm householdId={id} category={category} spot={spot} itemCount={itemCount} />;
}
