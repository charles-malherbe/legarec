import { getDocumentAsync } from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { launchCameraAsync, requestCameraPermissionsAsync } from 'expo-image-picker';
import { clearSharedPayloads, getResolvedSharedPayloadsAsync, getSharedPayloads, shareAsync } from 'expo-sharing';
import { Alert, Linking, Platform } from 'react-native';
import { download } from './api';
import { accepted, handedFiles, HANDED_MAX, typeOf, type PickedFile } from './handed';
import { withoutMetadata } from './photo';

export type { PickedFile } from './handed';

/** Where a file of a case touches the phone: private to the application, emptied at each start and sign-out. */
const OPENED = 'fichiers';
const COPIES = [OPENED, 'ImagePicker', 'DocumentPicker', 'expo-sharing'];
const empty = (name: string) => {
  const box = new Directory(Paths.cache, name);
  if (box.exists) box.delete();
};
export const forgetFiles = () => COPIES.forEach(empty);

/** Reads a file of the API, then lets the phone open it, print it or hand it over: the system asks where it goes. */
export async function openFile(path: string, body?: unknown) {
  const { bytes, name, type } = await download(path, body);
  await shareFile(name, type, bytes);
}
/** The same for a file that the application writes itself. */
export async function shareFile(name: string, type: string, content: Uint8Array | string) {
  empty(OPENED);
  const box = new Directory(Paths.cache, OPENED);
  box.create({ intermediates: true });
  const file = new File(box, name.replace(/[^\w.-]/gu, '_'));
  file.create();
  file.write(content);
  await shareAsync(file.uri, { mimeType: type, dialogTitle: 'Ouvrir ou partager' });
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
const held = (name: string, type: string, bytes: Uint8Array): PickedFile => ({ name, size: bytes.length, read: () => Promise.resolve({ bytes, type }) });

/** A page photographed with the camera of the phone: held in memory, its copy on the phone deleted at once. Null: given up. */
export async function photograph(): Promise<PickedFile | null> {
  const { granted, canAskAgain } = await requestCameraPermissionsAsync();
  if (!granted) {
    if (!canAskAgain)
      Alert.alert('Appareil photo non autorisé', 'Autorisez l’appareil photo pour Legarec dans les réglages du téléphone, puis réessayez.', [
        { text: 'Fermer', style: 'cancel' },
        { text: 'Ouvrir les réglages', onPress: () => void Linking.openSettings() },
      ]);
    return null;
  }
  try {
    const taken = await launchCameraAsync({ mediaTypes: ['images'], quality: 0.7, exif: false });
    const [photo] = taken.assets ?? [];
    if (taken.canceled || !photo) return null;
    const time = new Date().toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris' });
    return held(`Photo de ${time}`, 'image/jpeg', withoutMetadata(await new File(photo.uri).bytes()));
  } catch {
    Alert.alert('Photo impossible', 'L’appareil photo n’a rien donné. Réessayez, ou choisissez une image avec « Déposer un fichier ».');
    return null;
  } finally {
    empty('ImagePicker');
  }
}

let taking = false;
/** What another application has just handed over (« Partager », then Legarec); null when nothing was. Read once. */
export async function takeHanded(): Promise<{ files: PickedFile[]; refused: number } | null> {
  if (Platform.OS !== 'android' || taking) return null;
  const payloads = getSharedPayloads();
  if (!payloads.length) return null;
  taking = true;
  try {
    // An address would be fetched by the next line: only files go through it.
    const wanted = handedFiles(payloads);
    if (!wanted.length || wanted.length > HANDED_MAX) return { files: [], refused: Math.max(1, wanted.length) };
    const files: PickedFile[] = [];
    for (const one of await getResolvedSharedPayloadsAsync()) {
      if (!one.contentUri || !handedFiles([one]).length) continue;
      const file = new File(one.contentUri.replace(/^file:\/+/u, 'file:///'));
      const type = typeOf(one.contentMimeType);
      if (file.exists && accepted({ type, size: file.size })) files.push(held(one.originalName ?? 'Fichier', type, await file.bytes()));
    }
    return { files, refused: wanted.length - files.length };
  } finally {
    clearSharedPayloads();
    taking = false;
  }
}
/** « 812 Ko », « 2,4 Mo ». */
export const weight = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} Ko` : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`;
