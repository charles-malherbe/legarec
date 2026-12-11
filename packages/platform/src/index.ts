/** Only module allowed to open phone calls, system notifications, generated files and external links. */

/** « 01 87 88 02 98 » → tel:+33187880298; « 0033 1… » and « +32 2 123 45 67 » keep their country. */
export const toTelHref = (phone: string): string =>
  `tel:${phone
    .replace(/\(0\)/g, '')
    .replace(/[^\d+]/g, '')
    .replace(/^00/, '+')
    .replace(/^0/, '+33')}`;

/** Click-to-call through the 3CX client registered for tel: links. */
export function startCall(phone: string): void {
  window.location.assign(toTelHref(phone));
}

export async function notify(title: string, body: string): Promise<boolean> {
  if (!('Notification' in window)) return false;
  const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
  if (permission !== 'granted') return false;
  new Notification(title, { body });
  return true;
}

/** How long a browser has to start saving a file. */
const SAVED_MS = 60_000;
/** File names must be generated identifiers: no personal data, no access code. */
export function saveFile(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  // Safari and Firefox read the file after the click: revoked at once, the download fails or is empty.
  setTimeout(() => URL.revokeObjectURL(url), SAVED_MS);
}

/**
 * Plays a sound received from the API (the recording of a call), kept in memory only: never a link to it. Gives what stops
 * it; `ended` is told when it has played to its end.
 */
export async function playSound(blob: Blob, ended: () => void): Promise<() => void> {
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  const stop = () => {
    audio.pause();
    URL.revokeObjectURL(url);
  };
  audio.addEventListener(
    'ended',
    () => {
      stop();
      ended();
    },
    { once: true },
  );
  try {
    await audio.play();
  } catch (error) {
    stop();
    throw error;
  }
  return stop;
}

export function openExternal(url: string): void {
  const { protocol, hostname } = new URL(url);
  // The other portal of a development machine.
  const local = import.meta.env.DEV && protocol === 'http:' && hostname === 'localhost';
  if (protocol !== 'https:' && !local) throw new Error('Only https links can be opened');
  window.open(url, '_blank', 'noopener,noreferrer');
}
export * from './http';
export * from './session';
export * from './simulation';
export * from './publicData';
