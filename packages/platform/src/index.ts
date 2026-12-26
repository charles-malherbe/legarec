/** Only module allowed to open phone calls, system notifications, generated files and external links. */

import { nativeHost, type CallCase } from './host';

/** « 01 87 88 02 98 » → tel:+33187880298; « 0033 1… » and « +32 2 123 45 67 » keep their country. */
export const toTelHref = (phone: string): string =>
  `tel:${phone
    .replace(/\(0\)/g, '')
    .replace(/[^\d+]/g, '')
    .replace(/^00/, '+')
    .replace(/^0/, '+33')}`;

/** Copies a password or a key. The desktop application keeps it out of the clipboard history; a browser cannot. */
export function copySecret(value: string): Promise<void> {
  return nativeHost()?.copySecret(value) ?? navigator.clipboard.writeText(value);
}

/** Click-to-call through the 3CX client registered for tel: links. From a case, the desktop application follows the call. */
export function startCall(phone: string, from?: CallCase): void {
  const native = nativeHost();
  if (native) return native.startCall(phone, from);
  window.location.assign(toTelHref(phone));
}

export async function notify(title: string, body: string): Promise<boolean> {
  const native = nativeHost();
  if (native) return native.notify(title, body);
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
  const native = nativeHost();
  if (native) return native.saveFile(blob, fileName);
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
  const native = nativeHost();
  if (native) return native.openExternal(url);
  window.open(url, '_blank', 'noopener,noreferrer');
}
export * from './host';
export * from './http';
export * from './session';
export * from './simulation';
export * from './publicData';
