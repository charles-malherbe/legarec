import { setNativeHost, toTelHref } from '@legarec/platform';
import { native } from './bridge';
import { WindowChannel } from './channel';
import { send } from './transport';

/** Told once a file is written in « Téléchargements », under the name it took; null when the disk refused it. */
type SavedListener = (name: string | null) => void;
const saved = new Set<SavedListener>();
export function onSaved(listener: SavedListener): () => void {
  saved.add(listener);
  return () => void saved.delete(listener);
}

/** To be called before the first screen: the network, the phone, the files and the links go through the system. */
export function installHost(): void {
  setNativeHost({
    send,
    portalOrigin: 'https://espace.legarec.fr',
    startCall: (phone) => native.openExternal(toTelHref(phone)),
    notify: (title, body) => native.notify(title, body).catch(() => false),
    openExternal: native.openExternal,
    saveFile: (blob, name) =>
      void blob
        .arrayBuffer()
        .then((content) => native.saveFile(name, new Uint8Array(content)))
        .catch(() => null)
        .then((taken) => {
          for (const tell of saved) tell(taken);
        }),
  });
  window.BroadcastChannel = WindowChannel as unknown as typeof BroadcastChannel;
}
