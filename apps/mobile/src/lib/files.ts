import { getDocumentAsync } from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { shareAsync } from 'expo-sharing';
import { download } from './api';
import type { FileToSend } from './client';

/** The one place where a file of a case touches the phone: private to the application, emptied at each start and sign-out. */
const folder = () => new Directory(Paths.cache, 'fichiers');
export function forgetFiles() {
  const box = folder();
  if (box.exists) box.delete();
}

/** Reads a file of the API, then lets the phone open it, print it or hand it over: the system asks where it goes. */
export async function openFile(path: string, body?: unknown) {
  const { bytes, name, type } = await download(path, body);
  await shareFile(name, type, bytes);
}
/** The same for a file that the application writes itself. */
export async function shareFile(name: string, type: string, content: Uint8Array | string) {
  forgetFiles();
  const box = folder();
  box.create({ intermediates: true });
  const file = new File(box, name.replace(/[^\w.-]/gu, '_'));
  file.create();
  file.write(content);
  await shareAsync(file.uri, { mimeType: type, dialogTitle: 'Ouvrir ou partager' });
}

export interface PickedFile {
  name: string;
  size: number;
  read: () => Promise<FileToSend>;
}
/** Chosen in the phone's own window: the application reads nothing else of what is on it. */
export async function pickFiles(types: string[], multiple = false): Promise<PickedFile[]> {
  const picked = await getDocumentAsync({ type: types, multiple, copyToCacheDirectory: true });
  if (picked.canceled) return [];
  return picked.assets.map((asset) => {
    const file = new File(asset.uri);
    return {
      name: asset.name,
      size: asset.size ?? file.size,
      read: async () => ({ bytes: await file.bytes(), type: asset.mimeType ?? 'application/octet-stream' }),
    };
  });
}
/** « 812 Ko », « 2,4 Mo ». */
export const weight = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} Ko` : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`;
