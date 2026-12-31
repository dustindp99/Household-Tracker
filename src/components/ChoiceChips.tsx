import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fonts } from '@/ui/theme';

export function ChoiceChips<T extends string>(props: {
  options: { value: T; label: string }[];
  selected: T;
  onSelect: (value: T) => void;
}) {
  return (
    <View style={styles.row}>
      {props.options.map((option) => {
        const isSelected = option.value === props.selected;
        return (
          <Pressable
            key={option.value}
            style={({ pressed }) => [styles.chip, isSelected && styles.selected, pressed && !isSelected && styles.pressed]}
            onPress={() => props.onSelect(option.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: isSelected }}
          >
            <Text style={[styles.text, isSelected && styles.selectedText]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: 'center',
    // A long label wraps inside its chip instead of running off the screen.
    maxWidth: '100%',
    minHeight: 44,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  selected: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  pressed: {
    backgroundColor: colors.pressed,
  },
  text: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 14,
  },
  selectedText: {
    color: colors.onAccent,
  },
});
