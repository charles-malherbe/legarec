import { phoneText } from '@legarec/contracts';
import { setNativeHost, toTelHref } from '@legarec/platform';
import { native, type Saved } from './bridge';
import { WindowChannel } from './channel';
import { send } from './transport';

/** Told once a file is written; null when the disk refused it. Nothing is said when the person gave up. */
type SavedListener = (file: Saved | null) => void;
const saved = new Set<SavedListener>();
export function onSaved(listener: SavedListener): () => void {
  saved.add(listener);
  return () => void saved.delete(listener);
}

/** A file the native side wrote by itself: said as the others. Nothing for whoever gave up, `undefined` for a refusal of the disk. */
export function savedHere(file: Saved | null | undefined): void {
  if (file !== null) for (const tell of saved) tell(file ?? null);
}

/** To be called before the first screen: the network, the phone, the files and the links go through the system. */
export function installHost(known: string | null = null): void {
  let identifier = known;
  setNativeHost({
    send,
    identifier: () => identifier,
    keepIdentifier: (value) => {
      if (value === identifier) return;
      identifier = value;
      native.keepIdentifier(value);
    },
    portalOrigin: 'https://espace.legarec.fr',
    copySecret: async (value) => {
      if (!(await native.copySecret(value))) throw new Error('clipboard');
    },
    startCall: (phone, from) =>
      native.dial(toTelHref(phone).slice('tel:'.length), from ? { ...from, phone: phoneText(phone), last: '', source: 'placed' } : null),
    notify: (title, body) => native.notify(title, body).catch(() => false),
    openExternal: native.openExternal,
    saveFile: (blob, name) =>
      void blob
        .arrayBuffer()
        .then((content) => native.saveFile(name, new Uint8Array(content)))
        .then(savedHere, () => savedHere(undefined)),
    print: native.print,
    menu: (entries) => native.choose(entries).catch(() => null),
    openFile: async (blob, name) => {
      try {
        const file = await native.saveFile(name, new Uint8Array(await blob.arrayBuffer()));
        if (file) native.openFile(file.id);
      } catch {
        savedHere(undefined);
      }
    },
  });
  window.BroadcastChannel = WindowChannel as unknown as typeof BroadcastChannel;
}
