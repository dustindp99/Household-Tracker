import { useState } from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';

import { parseCount } from '@/lib/items';
import { Button, Input } from '@/ui/components';
import { colors, type } from '@/ui/theme';

// The database accepts at most 1000 per change.
const MAX_BOUGHT = 1000;

// Asks how many of a counter item were bought. The field starts empty so nothing is added by accident.
export function BoughtDialog(props: {
  itemName: string | null;
  onCancel: () => void;
  onConfirm: (bought: number) => void;
}) {
  const [text, setText] = useState('');
  const bought = parseCount(text);
  const isValid = bought !== null && bought >= 1 && bought <= MAX_BOUGHT;

  function close(action: () => void) {
    setText('');
    action();
  }

  return (
    <Modal
      visible={props.itemName !== null}
      transparent
      animationType="fade"
      onRequestClose={() => close(props.onCancel)}
    >
      <View style={styles.backdrop}>
        <View style={styles.card} accessibilityViewIsModal>
          <Text style={type.heading}>How many {props.itemName} did you buy?</Text>
          <Input
            value={text}
            onChangeText={setText}
            accessibilityLabel="How many bought"
            keyboardType="number-pad"
            maxLength={4}
            autoFocus
          />
          <View style={styles.actions}>
            <Button variant="secondary" title="Cancel" onPress={() => close(props.onCancel)} style={styles.action} />
            <Button
              title="Add to stock"
              disabled={!isValid}
              onPress={() => close(() => props.onConfirm(bought!))}
              style={styles.action}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    alignItems: 'center',
    backgroundColor: colors.backdrop,
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    alignSelf: 'stretch',
    backgroundColor: colors.surface,
    borderRadius: 16,
    gap: 16,
    padding: 20,
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
  },
  action: {
    flex: 1,
  },
});
