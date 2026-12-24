import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/ui/components';
import { colors, fonts } from '@/ui/theme';

export function Stepper(props: {
  name: string;
  value: number;
  onChange: (delta: number) => void;
}) {
  const isEmpty = props.value === 0;
  return (
    <View style={styles.pill}>
      <Pressable
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        onPress={() => props.onChange(-1)}
        disabled={isEmpty}
        accessibilityRole="button"
        accessibilityLabel={`Use one ${props.name}`}
        accessibilityState={{ disabled: isEmpty }}
      >
        <Icon name="minus" size={18} color={isEmpty ? colors.faint : colors.icon} />
      </Pressable>
      <Text style={styles.value} accessibilityLabel={`${props.name}: ${props.value}`}>
        {props.value}
      </Text>
      <Pressable
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        onPress={() => props.onChange(1)}
        accessibilityRole="button"
        accessibilityLabel={`Add one ${props.name}`}
      >
        <Icon name="plus" size={18} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    alignItems: 'center',
    borderColor: colors.border,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    height: 44,
  },
  button: {
    alignItems: 'center',
    borderRadius: 10,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  pressed: {
    backgroundColor: colors.pressed,
  },
  value: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 16,
    fontVariant: ['tabular-nums'],
    minWidth: 28,
    textAlign: 'center',
  },
});
