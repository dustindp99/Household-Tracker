import * as DocumentPicker from 'expo-document-picker';

import { pickTextFile } from './textFile';

let mockContents = '';

jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-file-system', () => ({
  File: jest.fn().mockImplementation(() => ({ text: async () => mockContents })),
}));

function picked(size: number) {
  (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
    canceled: false,
    assets: [{ uri: 'file:///cache/list.txt', size }],
  });
}

it('reads a picked text file', async () => {
  picked(20);
  mockContents = '2 milk\neggs\n';
  await expect(pickTextFile()).resolves.toBe('2 milk\neggs\n');
});

it('returns null when cancelled', async () => {
  (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({ canceled: true, assets: null });
  await expect(pickTextFile()).resolves.toBeNull();
});

it('refuses files too big to be a list', async () => {
  picked(500_000);
  await expect(pickTextFile()).rejects.toEqual({ message: 'file_too_large' });
});

it('refuses files that are not text', async () => {
  picked(20);
  mockContents = 'PNG��';
  await expect(pickTextFile()).rejects.toEqual({ message: 'not_a_text_file' });
});
