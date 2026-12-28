import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthProvider';
import { ChoiceChips } from '@/components/ChoiceChips';
import { ItemPicker } from '@/components/ItemPicker';
import { errorMessage, listMembers } from '@/lib/households';
import {
  applyImport,
  type Choice,
  importPayload,
  listAliases,
  MAX_LINES,
  parseQuantity,
  type ReviewLine,
  reviewLines,
} from '@/lib/importList';
import { canEditItems, type Category, type Item, listCategories, listItems, type TrackingType } from '@/lib/items';
import { pickTextFile } from '@/lib/textFile';
import { useIsOnline } from '@/lib/useIsOnline';
import { Banner, Button, ErrorText, Input, MessageScreen, Screen } from '@/ui/components';
import { colors, fonts, type } from '@/ui/theme';

const TRACKING_OPTIONS: { value: TrackingType; label: string }[] = [
  { value: 'counter', label: 'Counter' },
  { value: 'yes_no', label: 'Yes/No' },
];

function isReady(line: ReviewLine, items: Item[]): boolean {
  const { choice } = line;
  if (choice.kind === 'skip') return true;
  if (choice.kind === 'new') {
    return !!choice.name.trim() && (choice.trackingType === 'yes_no' || parseQuantity(line.quantity) !== null);
  }
  const item = items.find((candidate) => candidate.id === choice.itemId);
  return !!item && (item.tracking_type === 'yes_no' || parseQuantity(line.quantity) !== null);
}

function ReviewRow(props: {
  line: ReviewLine;
  items: Item[];
  categories: Category[];
  onChange: (update: Partial<ReviewLine>) => void;
  onPick: () => void;
}) {
  const { line, items, categories, onChange } = props;
  const { choice } = line;
  const setChoice = (next: Choice) => onChange({ choice: next });
  const item = choice.kind === 'item' ? items.find((candidate) => candidate.id === choice.itemId) : undefined;
  const isCounter =
    (choice.kind === 'item' && item?.tracking_type === 'counter') ||
    (choice.kind === 'new' && choice.trackingType === 'counter');
  const categoryName = (id: string) => categories.find((category) => category.id === id)?.name;

  const quantityField = isCounter && (
    <View style={styles.inline}>
      <Text style={type.label}>Bought</Text>
      <Input
        style={styles.quantity}
        invalid={parseQuantity(line.quantity) === null}
        value={line.quantity}
        onChangeText={(quantity) => onChange({ quantity })}
        keyboardType="number-pad"
        maxLength={4}
        accessibilityLabel={`How many ${line.name}`}
      />
    </View>
  );

  return (
    <View style={styles.card}>
      <Text style={styles.lineText}>“{line.text}”</Text>

      {choice.kind === 'item' && (
        <>
          <Text style={[type.strong, !item && styles.problem]}>
            {item ? `→ ${item.name} · ${categoryName(item.category_id)}` : '→ an item that was deleted'}
          </Text>
          {quantityField}
          {item?.tracking_type === 'yes_no' && <Text style={type.hint}>Will be marked as Yes.</Text>}
          <View style={styles.inline}>
            <Button size="small" variant="secondary" title="Change" onPress={props.onPick} accessibilityLabel={`Change item for ${line.text}`} />
            <Button size="small" variant="secondary" title="Skip" onPress={() => setChoice({ kind: 'skip' })} accessibilityLabel={`Skip ${line.text}`} />
          </View>
        </>
      )}

      {choice.kind === 'skip' && (
        <>
          <Text style={type.hint}>Skipped: nothing will change.</Text>
          <View style={styles.inline}>
            <Button size="small" variant="secondary" title="Choose item" onPress={props.onPick} accessibilityLabel={`Choose item for ${line.text}`} />
            <Button
              size="small"
              variant="secondary"
              title="Add as new"
              disabled={categories.length === 0}
              onPress={() =>
                setChoice({
                  kind: 'new',
                  name: line.name.charAt(0).toUpperCase() + line.name.slice(1),
                  categoryId: categories[0].id,
                  trackingType: 'counter',
                })
              }
              accessibilityLabel={`Add ${line.text} as a new item`}
            />
          </View>
        </>
      )}

      {choice.kind === 'new' && (
        <>
          <Input
            invalid={!choice.name.trim()}
            value={choice.name}
            onChangeText={(name) => setChoice({ ...choice, name })}
            maxLength={80}
            accessibilityLabel={`New item name for ${line.text}`}
          />
          <ChoiceChips
            options={categories.map((category) => ({ value: category.id, label: category.name }))}
            selected={choice.categoryId}
            onSelect={(categoryId) => setChoice({ ...choice, categoryId })}
          />
          <ChoiceChips
            options={TRACKING_OPTIONS}
            selected={choice.trackingType}
            onSelect={(trackingType) => setChoice({ ...choice, trackingType })}
          />
          {quantityField}
          <View style={styles.inline}>
            <Button size="small" variant="secondary" title="Choose item" onPress={props.onPick} accessibilityLabel={`Choose item for ${line.text}`} />
            <Button size="small" variant="secondary" title="Skip" onPress={() => setChoice({ kind: 'skip' })} accessibilityLabel={`Skip ${line.text}`} />
          </View>
        </>
      )}
    </View>
  );
}

export default function ImportScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const isOnline = useIsOnline();
  const [text, setText] = useState('');
  const [lines, setLines] = useState<ReviewLine[] | null>(null);
  const [picking, setPicking] = useState<ReviewLine | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const members = useQuery({ queryKey: ['households', id, 'members'], queryFn: () => listMembers(id) });
  const categories = useQuery({
    queryKey: ['households', id, 'categories'],
    queryFn: () => listCategories(id),
  });
  const items = useQuery({ queryKey: ['households', id, 'items'], queryFn: () => listItems(id) });
  const aliases = useQuery({ queryKey: ['households', id, 'aliases'], queryFn: () => listAliases(id) });

  if (!members.data || !categories.data || !items.data || !aliases.data) {
    const failure = members.error ?? categories.error ?? items.error ?? aliases.error;
    return (
      <MessageScreen>{failure && <Text style={type.body}>{errorMessage(failure)}</Text>}</MessageScreen>
    );
  }

  const me = members.data.find((member) => member.user_id === session?.user.id);
  if (!canEditItems(me?.role)) {
    return (
      <MessageScreen>
        <Text style={type.body}>Only owners and editors can import lists.</Text>
      </MessageScreen>
    );
  }

  const itemList = items.data;

  function review() {
    const parsed = reviewLines(text, itemList, aliases.data ?? []);
    if (parsed.length === 0) {
      setError('Add at least one item, one per line.');
    } else if (parsed.length > MAX_LINES) {
      setError(`That's ${parsed.length} lines. Import at most ${MAX_LINES} at a time.`);
    } else {
      setError(null);
      setLines(parsed);
    }
  }

  async function openFile() {
    setError(null);
    try {
      const contents = await pickTextFile();
      if (contents === null) return;
      // Adds to anything already typed, so a file and a few typed lines can go in together.
      setText((current) => (current.trim() ? `${current.trimEnd()}\n${contents}` : contents));
    } catch (fileError) {
      setError(errorMessage(fileError));
    }
  }

  function update(key: string, change: Partial<ReviewLine>) {
    setLines((current) => current?.map((line) => (line.key === key ? { ...line, ...change } : line)) ?? null);
  }

  async function restock(payloadLines: ReviewLine[]) {
    const payload = importPayload(payloadLines, itemList);
    setIsBusy(true);
    setError(null);
    try {
      await applyImport(id, payload);
      await queryClient.invalidateQueries({ queryKey: ['households', id] });
      Alert.alert('Restocked', `${payload.length} ${payload.length === 1 ? 'item' : 'items'} updated.`);
      router.back();
    } catch (importError) {
      setError(errorMessage(importError));
      setIsBusy(false);
      // Picks up deleted items, so their lines show as needing another choice.
      queryClient.invalidateQueries({ queryKey: ['households', id] });
    }
  }

  if (!lines) {
    return (
      <Screen keyboardShouldPersistTaps="handled">
        <View style={styles.intro}>
          <Text style={type.body}>Paste or type what you bought, one item per line.</Text>
          <Text style={type.hint}>Add a number for more than one, like “2 milk” or “eggs x12”.</Text>
        </View>
        <Input
          value={text}
          onChangeText={setText}
          multiline
          placeholder={'2 milk\neggs x12\ndish soap'}
          accessibilityLabel="What you bought"
          autoCapitalize="none"
        />
        <Button title="Review" onPress={review} disabled={!text.trim()} />
        <Button variant="secondary" icon="file-text" title="Open a text file" onPress={openFile} />
        {error && <ErrorText>{error}</ErrorText>}
      </Screen>
    );
  }

  const toImport = lines.filter((line) => line.choice.kind !== 'skip');
  const isValid = toImport.length > 0 && lines.every((line) => isReady(line, itemList));

  return (
    <Screen keyboardShouldPersistTaps="handled">
      {!isOnline && <Banner>You're offline. Reconnect to restock.</Banner>}
      <Text style={type.hint}>Check each line. Items you choose by hand are remembered for next time.</Text>

      {lines.map((line) => (
        <ReviewRow
          key={line.key}
          line={line}
          items={itemList}
          categories={categories.data}
          onChange={(change) => update(line.key, change)}
          onPick={() => setPicking(line)}
        />
      ))}

      <Button
        title={`Restock ${toImport.length} ${toImport.length === 1 ? 'item' : 'items'}`}
        onPress={() => restock(lines)}
        disabled={!isValid || !isOnline || isBusy}
      />
      <Button variant="secondary" title="Edit the list" onPress={() => setLines(null)} disabled={isBusy} />
      {error && <ErrorText>{error}</ErrorText>}

      <ItemPicker
        visible={picking !== null}
        line={picking?.text ?? ''}
        categories={categories.data}
        items={itemList}
        onCancel={() => setPicking(null)}
        onPick={(item) => {
          if (picking) update(picking.key, { choice: { kind: 'item', itemId: item.id, picked: true } });
          setPicking(null);
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  intro: {
    gap: 4,
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 12,
    borderWidth: 1,
    gap: 10,
    padding: 14,
  },
  lineText: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 14,
    fontStyle: 'italic',
  },
  problem: {
    color: colors.danger,
  },
  quantity: {
    minHeight: 44,
    minWidth: 72,
    paddingVertical: 8,
    textAlign: 'center',
  },
  inline: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
});
