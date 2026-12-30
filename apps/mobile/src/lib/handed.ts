import type { FileToSend } from './client';

export interface PickedFile {
  name: string;
  size: number;
  read: () => Promise<FileToSend>;
}
/** What a case accepts, as the API checks it again from the content. */
export const CASE_FILES = ['application/pdf', 'image/png', 'image/jpeg'];
export const CASE_FILE_MAX = 10 * 1024 * 1024;
/** Handed over at once: beyond, the phone would have to hold too much. */
export const HANDED_MAX = 10;

export interface Handed {
  value: string;
  mimeType?: string;
}
/** The files another application hands over: a real file each time, never a text, an address, nor a path into this application. */
export const handedFiles = <T extends Handed>(payloads: T[]): T[] =>
  payloads.filter(({ value }) => /^content:\/\//u.test(value) && !/^content:\/\/fr\.legarec\./u.test(value));
/** « image/jpg », that some applications say, is a JPEG. */
export const typeOf = (type: string | null | undefined) => (type?.toLowerCase() === 'image/jpg' ? 'image/jpeg' : (type?.toLowerCase() ?? ''));
export const accepted = (file: { type: string; size: number }) => CASE_FILES.includes(file.type) && file.size > 0 && file.size <= CASE_FILE_MAX;

/** The files waiting to be added to a case (`/documents/ajouter`): in memory, forgotten when the page closes. */
let waiting: readonly PickedFile[] = [];
const watching = new Set<() => void>();
const set = (files: readonly PickedFile[]) => {
  waiting = files;
  watching.forEach((tell) => tell());
};
export const pile = {
  read: () => waiting,
  watch: (tell: () => void) => {
    watching.add(tell);
    return () => void watching.delete(tell);
  },
  add: (files: PickedFile[]) => set([...waiting, ...files]),
  remove: (file: PickedFile) => set(waiting.filter((one) => one !== file)),
  keep: (files: readonly PickedFile[]) => set(files),
};
