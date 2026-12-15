import { useState } from 'react';
import { Button, Modal, StyleSheet, Text, TextInput, View } from 'react-native';

import { parseCount } from '@/lib/items';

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
          <Text style={styles.title}>How many {props.itemName} did you buy?</Text>
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={setText}
            accessibilityLabel="How many bought"
            keyboardType="number-pad"
            maxLength={4}
            autoFocus
          />
          <View style={styles.actions}>
            <Button title="Cancel" onPress={() => close(props.onCancel)} />
            <Button
              title="Add to stock"
              disabled={!isValid}
              onPress={() => close(() => props.onConfirm(bought!))}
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
    backgroundColor: 'rgba(0,0,0,0.4)',
    flex: 1,
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    alignSelf: 'stretch',
    backgroundColor: '#fff',
    borderRadius: 12,
    gap: 16,
    padding: 24,
  },
  title: {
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
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
  },
});
