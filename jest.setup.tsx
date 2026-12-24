// Icons are decoration, and their font can't load in tests, so they render as empty text.
jest.mock('@expo/vector-icons/Feather', () => {
  const { Text } = jest.requireActual('react-native');
  return { __esModule: true, default: () => <Text /> };
});
