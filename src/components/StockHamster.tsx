import { Image, StyleSheet } from 'react-native';

import type { StockLevel } from '@/lib/items';

const PICTURES = {
  full: require('../../assets/hamster-full.png'),
  'half-full': require('../../assets/hamster-half-full.png'),
  empty: require('../../assets/hamster-empty.png'),
};

// The hamster beside a household's name, whose belly shows how well stocked it is. Screen readers
// skip it, so always show the same thing in words next to it.
export function StockHamster(props: { level: StockLevel }) {
  return <Image source={PICTURES[props.level]} style={styles.picture} aria-hidden />;
}

const styles = StyleSheet.create({
  picture: {
    height: 56,
    width: 56,
  },
});
