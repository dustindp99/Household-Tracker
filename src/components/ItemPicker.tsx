import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import type { Category, Item } from '@/lib/items';
import { Button, Input } from '@/ui/components';
import { colors, gutter, type } from '@/ui/theme';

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
          <Text style={[type.heading, styles.title]} numberOfLines={2}>
            Which item is “{props.line}”?
          </Text>
          <Button variant="text" title="Cancel" onPress={() => close(props.onCancel)} />
        </View>
        <Input
          value={filter}
          onChangeText={setFilter}
          placeholder="Search items"
          accessibilityLabel="Search items"
          autoCorrect={false}
        />
        <FlatList
          style={styles.list}
          data={shown}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          ItemSeparatorComponent={() => <View style={styles.divider} />}
          ListEmptyComponent={<Text style={[type.hint, styles.empty]}>No items match.</Text>}
          renderItem={({ item }) => (
            <Pressable
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              onPress={() => close(() => props.onPick(item))}
              accessibilityRole="button"
              accessibilityLabel={`${item.name} in ${categoryName.get(item.category_id)}`}
            >
              <Text style={[type.body, styles.name]}>{item.name}</Text>
              <Text style={type.small}>{categoryName.get(item.category_id)}</Text>
            </Pressable>
          )}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.background,
    flex: 1,
    gap: 12,
    paddingHorizontal: gutter,
    paddingTop: 56,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
  },
  title: {
    flex: 1,
  },
  list: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    marginHorizontal: -gutter,
    marginTop: 4,
  },
  divider: {
    backgroundColor: colors.divider,
    height: StyleSheet.hairlineWidth,
    marginLeft: gutter,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    minHeight: 56,
    paddingHorizontal: gutter,
  },
  pressed: {
    backgroundColor: colors.pressed,
  },
  name: {
    flex: 1,
  },
  empty: {
    padding: gutter,
  },
});
