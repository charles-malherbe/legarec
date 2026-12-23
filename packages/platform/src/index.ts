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

/** The application for phones (apps/mobile, 24/12/2026): what its native side adds to the page, absent from a browser. */
interface NativeFiles {
  share: (file: { name: string; type: string; data: string }) => Promise<unknown>;
}
const nativeFiles = (): NativeFiles | undefined => (window as { Capacitor?: { Plugins?: { Files?: NativeFiles } } }).Capacitor?.Plugins?.Files;

async function shareFile(files: NativeFiles, blob: Blob, fileName: string): Promise<void> {
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Unreadable file'));
    reader.readAsDataURL(blob);
  });
  await files.share({ name: fileName, type: blob.type.split(';')[0] || 'application/octet-stream', data: url.slice(url.indexOf(',') + 1) });
}

/** How long a browser has to start saving a file. */
const SAVED_MS = 60_000;
/** File names must be generated identifiers: no personal data, no access code. */
export function saveFile(blob: Blob, fileName: string): void {
  const files = nativeFiles();
  if (files) {
    // The application cannot download: the phone offers to open, keep or send the file, and says itself when it cannot.
    void shareFile(files, blob, fileName).catch(() => undefined);
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  // Safari and Firefox read the file after the click: revoked at once, the download fails or is empty.
  setTimeout(() => URL.revokeObjectURL(url), SAVED_MS);
}

/** A sound received from the API, ready to play. */
export interface Sound {
  play: () => Promise<void>;
  pause: () => void;
  /** To that second. */
  seek: (seconds: number) => void;
  setRate: (rate: number) => void;
  /** Stops it and forgets it. */
  close: () => void;
}

/**
 * A sound received from the API (the recording of a call), kept in memory only: never a link to it. The policy of the site
 * must allow it (`media-src blob:`, infra/caddy/Caddyfile). Played to its end, it goes back to its start, paused.
 */
export function openSound(
  blob: Blob,
  on: { onPlaying: (playing: boolean) => void; onTime: (seconds: number) => void; onLength: (seconds: number) => void },
): Sound {
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  const events = new AbortController();
  const listen = (name: string, act: () => void) => audio.addEventListener(name, act, { signal: events.signal });
  listen('play', () => on.onPlaying(true));
  listen('pause', () => on.onPlaying(false));
  listen('timeupdate', () => on.onTime(audio.currentTime));
  listen('durationchange', () => on.onLength(Number.isFinite(audio.duration) ? audio.duration : 0));
  listen('ended', () => {
    audio.currentTime = 0;
    on.onPlaying(false);
    on.onTime(0);
  });
  return {
    play: () => audio.play(),
    pause: () => audio.pause(),
    seek: (seconds) => {
      audio.currentTime = seconds;
    },
    setRate: (rate) => {
      audio.playbackRate = rate;
    },
    close: () => {
      events.abort();
      audio.pause();
      URL.revokeObjectURL(url);
    },
  };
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
