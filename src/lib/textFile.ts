import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';

// Far more than any grocery list; stops a wrong file (a photo, a PDF) from freezing the screen.
const MAX_BYTES = 100_000;

// Lets the member pick a text file and returns its contents, or null if they cancelled.
export async function pickTextFile(): Promise<string | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['text/plain', 'text/*'],
    copyToCacheDirectory: true,
  });
  if (result.canceled) return null;
  const [asset] = result.assets;
  if ((asset.size ?? 0) > MAX_BYTES) {
    throw { message: 'file_too_large' };
  }
  const text = await new File(asset.uri).text();
  // Binary files decode with replacement characters; a list never has them.
  if (text.includes('�') || text.includes('\0')) {
    throw { message: 'not_a_text_file' };
  }
  return text;
}
