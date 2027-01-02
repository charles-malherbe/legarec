import { getDocumentAsync } from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { getContentUriAsync } from 'expo-file-system/legacy';
import { startActivityAsync } from 'expo-intent-launcher';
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
  await shareKept(keepFile(name, type, content));
}

/** A file kept in the folder above, until the next one, the next start or the sign-out. */
export interface KeptFile {
  uri: string;
  name: string;
  type: string;
}
export function keepFile(name: string, type: string, content: Uint8Array | string): KeptFile {
  forgetFiles();
  const box = folder();
  box.create({ intermediates: true });
  const safe = name.replace(/[^\w.-]/gu, '_');
  const file = new File(box, safe);
  file.create();
  file.write(content);
  return { uri: file.uri, name: safe, type };
}
export async function shareKept(file: KeptFile) {
  await shareAsync(file.uri, { mimeType: file.type, dialogTitle: 'Ouvrir ou partager' });
}
/** FLAG_GRANT_READ_URI_PERMISSION: the reader chosen by the phone reads this file, and nothing else. */
const READ_ONLY = 1;
/** Opens it in the reader of the phone; fails when no application reads this kind of file. */
export async function viewKept(file: KeptFile) {
  await startActivityAsync('android.intent.action.VIEW', { data: await getContentUriAsync(file.uri), type: file.type, flags: READ_ONLY });
}
/** Saved where the person chooses, in the phone's own window; false when they gave up. No storage permission is asked. */
export async function saveOnPhone(file: KeptFile): Promise<boolean> {
  const chosen = await startActivityAsync('android.intent.action.CREATE_DOCUMENT', {
    category: 'android.intent.category.OPENABLE',
    type: file.type,
    extra: { 'android.intent.extra.TITLE': file.name },
  });
  if (!chosen.data) return false;
  new File(chosen.data).write(await new File(file.uri).bytes());
  return true;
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
