import { Pressable, StyleSheet, Text, View } from 'react-native';

export function Stepper(props: {
  name: string;
  value: number;
  onChange: (delta: number) => void;
}) {
  return (
    <View style={styles.row}>
      <Pressable
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        onPress={() => props.onChange(-1)}
        disabled={props.value === 0}
        accessibilityRole="button"
        accessibilityLabel={`Use one ${props.name}`}
        accessibilityState={{ disabled: props.value === 0 }}
        hitSlop={4}
      >
        <Text style={[styles.symbol, props.value === 0 && styles.disabled]}>−</Text>
      </Pressable>
      <Text style={styles.value} accessibilityLabel={`${props.name}: ${props.value}`}>
        {props.value}
      </Text>
      <Pressable
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        onPress={() => props.onChange(1)}
        accessibilityRole="button"
        accessibilityLabel={`Add one ${props.name}`}
        hitSlop={4}
      >
        <Text style={styles.symbol}>+</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 4,
  },
  button: {
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#ccc',
    borderRadius: 20,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  pressed: {
    backgroundColor: '#eee',
  },
  symbol: {
    color: '#1a5fb4',
    fontSize: 22,
  },
  disabled: {
    color: '#bbb',
  },
  value: {
    fontSize: 16,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
    minWidth: 36,
    textAlign: 'center',
  },
});
