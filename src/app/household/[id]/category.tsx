import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Text } from 'react-native';

import { errorMessage } from '@/lib/households';
import {
  type Category,
  createCategory,
  deleteCategory,
  type Item,
  listCategories,
  listItems,
  renameCategory,
} from '@/lib/items';
import { Button, ErrorText, Field, MessageScreen, Screen } from '@/ui/components';
import { type } from '@/ui/theme';

function CategoryForm(props: { householdId: string; category?: Category; itemCount: number }) {
  const { householdId, category, itemCount } = props;
  const queryClient = useQueryClient();
  const [name, setName] = useState(category?.name ?? '');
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
    return run(() =>
      category ? renameCategory(category.id, name) : createCategory(householdId, name),
    );
  }

  function confirmDelete(target: Category) {
    const consequence =
      itemCount === 0
        ? 'This category has no items.'
        : `This also permanently deletes its ${itemCount === 1 ? '1 item' : `${itemCount} items`}.`;
    Alert.alert(`Delete ${target.name}?`, consequence, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => run(() => deleteCategory(target.id)) },
    ]);
  }

  return (
    <Screen keyboardShouldPersistTaps="handled">
      <Field
        label="Category name"
        value={name}
        onChangeText={setName}
        placeholder="Kitchen"
        autoCapitalize="words"
        maxLength={50}
      />
      <Button title="Save" onPress={save} disabled={isBusy || !name.trim()} />
      {category && (
        <Button
          variant="danger"
          icon="trash-2"
          title="Delete category"
          onPress={() => confirmDelete(category)}
          disabled={isBusy}
        />
      )}
      {error && <ErrorText>{error}</ErrorText>}
    </Screen>
  );
}

export default function CategoryScreen() {
  const { id, categoryId } = useLocalSearchParams<{ id: string; categoryId?: string }>();
  const categories = useQuery({
    queryKey: ['households', id, 'categories'],
    queryFn: () => listCategories(id),
  });
  const items = useQuery({ queryKey: ['households', id, 'items'], queryFn: () => listItems(id) });

  if (categoryId && (categories.isPending || items.isPending)) {
    return <MessageScreen />;
  }

  const category = categories.data?.find((candidate) => candidate.id === categoryId);
  if (categoryId && !category) {
    return (
      <MessageScreen>
        <Text style={type.body}>This category no longer exists.</Text>
      </MessageScreen>
    );
  }

  const itemCount = (items.data ?? []).filter((item: Item) => item.category_id === categoryId).length;
  return <CategoryForm householdId={id} category={category} itemCount={itemCount} />;
}
