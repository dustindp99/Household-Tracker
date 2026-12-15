import { StyleSheet, Text } from 'react-native';

import type { ItemStatus } from '@/lib/items';

const LABELS = { out: 'Out', low: 'Low' } as const;

// Nothing for items that are fine, so the label only appears when something needs buying.
export function StatusBadge(props: { status: ItemStatus }) {
  if (props.status === 'ok') return null;
  return <Text style={[styles.badge, styles[props.status]]}>{LABELS[props.status]}</Text>;
}

const styles = StyleSheet.create({
  badge: {
    borderRadius: 6,
    fontSize: 12,
    fontWeight: '600',
    overflow: 'hidden',
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  out: {
    backgroundColor: '#fde0e0',
    color: '#8a1c1c',
  },
  low: {
    backgroundColor: '#fff4ce',
    color: '#5c4400',
  },
});
