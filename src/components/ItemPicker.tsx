import { useState } from 'react';
import { Button, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import type { Category, Item } from '@/lib/items';

// Full-screen list of the household's items, filtered as you type, for matching an imported line.
export function ItemPicker(props: {
  visible: boolean;
  line: string;
  categories: Category[];
  items: Item[];
  onPick: (item: Item) => void;
  onCancel: () => void;
}) {
  const [filter, setFilter] = useState('');
  const categoryName = new Map(props.categories.map((category) => [category.id, category.name]));
  const wanted = filter.trim().toLowerCase();
  const shown = props.items
    .filter((item) => !wanted || item.name.toLowerCase().includes(wanted))
    .sort(
      (a, b) =>
        (categoryName.get(a.category_id) ?? '').localeCompare(categoryName.get(b.category_id) ?? '') ||
        a.name.localeCompare(b.name),
    );

  function close(action: () => void) {
    setFilter('');
    action();
  }

  return (
    <Modal visible={props.visible} animationType="slide" onRequestClose={() => close(props.onCancel)}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.title} numberOfLines={2}>
            Which item is “{props.line}”?
          </Text>
          <Button title="Cancel" onPress={() => close(props.onCancel)} />
        </View>
        <TextInput
          style={styles.input}
          value={filter}
          onChangeText={setFilter}
          placeholder="Search items"
          accessibilityLabel="Search items"
          autoCorrect={false}
        />
        <FlatList
          data={shown}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={styles.hint}>No items match.</Text>}
          renderItem={({ item }) => (
            <Pressable
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              onPress={() => close(() => props.onPick(item))}
              accessibilityRole="button"
              accessibilityLabel={`${item.name} in ${categoryName.get(item.category_id)}`}
            >
              <Text style={styles.body}>{item.name}</Text>
              <Text style={styles.hint}>{categoryName.get(item.category_id)}</Text>
            </Pressable>
          )}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#fff',
    flex: 1,
    gap: 12,
    padding: 24,
    paddingTop: 48,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
  },
  title: {
    flex: 1,
    fontSize: 18,
    fontWeight: '600',
  },
  input: {
    borderWidth: 1,
    borderColor: '#ccc',
    borderRadius: 8,
    fontSize: 16,
    padding: 12,
  },
  row: {
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#ccc',
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 52,
  },
  pressed: {
    backgroundColor: '#eee',
  },
  body: {
    flexShrink: 1,
    fontSize: 16,
  },
  hint: {
    color: '#555',
    fontSize: 14,
  },
});
