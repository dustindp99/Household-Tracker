import { StyleSheet, Text, View } from 'react-native';

import type { ItemStatus } from '@/lib/items';
import { colors, fonts } from '@/ui/theme';

const LABELS = { out: 'Out', low: 'Low' } as const;
const COLORS = { out: colors.out, low: colors.low } as const;

// Nothing for items that are fine, so the label only appears when something needs buying.
// The word is always shown, so the status never depends on colour alone.
export function StatusBadge(props: { status: ItemStatus }) {
  if (props.status === 'ok') return null;
  const color = COLORS[props.status];
  return (
    <View style={styles.badge}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={[styles.label, { color }]}>{LABELS[props.status]}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 5,
  },
  dot: {
    borderRadius: 4,
    height: 7,
    width: 7,
  },
  label: {
    fontFamily: fonts.semibold,
    fontSize: 13,
  },
});
