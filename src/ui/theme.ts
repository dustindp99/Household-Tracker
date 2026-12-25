import {
  Manrope_400Regular,
  Manrope_500Medium,
  Manrope_600SemiBold,
  Manrope_700Bold,
} from '@expo-google-fonts/manrope';
import { StyleSheet } from 'react-native';

// "Quiet Nordic": warm off-white, hairline dividers, one deep teal accent and a touch of wood.
export const colors = {
  background: '#FAF9F6',
  surface: '#FFFFFF',
  border: '#E6E3DD',
  divider: '#EFEDE8',
  text: '#1F2328',
  muted: '#5C6066',
  icon: '#3A3F45',
  faint: '#A9ADB2',
  accent: '#2E6A6C',
  accentPressed: '#1F4F51',
  // Text and icons on the accent colour.
  onAccent: '#FFFFFF',
  accentSoft: '#E5EFEE',
  wood: '#C9A27A',
  out: '#A3361F',
  low: '#875700',
  danger: '#A3361F',
  dangerSoft: '#F8E7E2',
  noticeBackground: '#FBF1DC',
  noticeText: '#5C4400',
  switchOff: '#D6D3CC',
  pressed: '#F2F0EB',
  backdrop: 'rgba(31,35,40,0.4)',
};

// Custom fonts ignore fontWeight on Android, so each weight is its own family.
export const fonts = {
  regular: 'Manrope_400Regular',
  medium: 'Manrope_500Medium',
  semibold: 'Manrope_600SemiBold',
  bold: 'Manrope_700Bold',
};

export const fontFiles = {
  Manrope_400Regular,
  Manrope_500Medium,
  Manrope_600SemiBold,
  Manrope_700Bold,
};

// Horizontal padding for screen content; list groups reach the screen edges.
export const gutter = 20;

export const type = StyleSheet.create({
  title: { fontFamily: fonts.bold, fontSize: 24, lineHeight: 30, letterSpacing: -0.4, color: colors.text },
  heading: { fontFamily: fonts.bold, fontSize: 18, lineHeight: 24, color: colors.text },
  body: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 22, color: colors.text },
  strong: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22, color: colors.text },
  label: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20, color: colors.muted },
  hint: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: colors.muted },
  small: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18, color: colors.muted },
  section: {
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  error: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20, color: colors.danger },
});
