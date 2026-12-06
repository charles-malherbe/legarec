import { ProviderRefused } from '../emails/resend';
import type { LetterTrack, LetterUndelivered } from './mysendingbox';

/** What La Poste is asked through: `fetch`, or a fake in the tests. No test ever reaches La Poste. */
export type TrackingClient = (
  url: string,
  init: { method: 'GET'; headers: Record<string, string>; signal: AbortSignal },
) => Promise<{ status: number; json(): Promise<unknown> }>;

const ENDPOINT = 'https://api.laposte.fr/suivi/v2/idships/';
const TIMEOUT_MS = 10_000;
/** The number La Poste tracks an item by (API Suivi v2): 11 to 15 capital letters and digits, without spaces. */
export const TRACKING_NUMBER = /^[0-9A-Z]{11,15}$/u;
/** A number as it may be written (« 1A 012 345 6789 0 »), in the form La Poste reads; null when it cannot be one. */
export function trackingNumberOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const number = value.replace(/\s+/gu, '').toUpperCase();
  return TRACKING_NUMBER.test(number) ? number : null;
}

/**
 * The codes of the events of La Poste (API Suivi v2) that say a fact; any other code, and an unknown one, says nothing.
 * Taken in charge, on its way, awaiting its round, out for delivery, or any later fact: the letter was posted. A notice was
 * left and the letter waits at the post office (AG1). Delivered (DI1). Back to its sender (RE1, DI2), or undeliverable
 * (ND1). Declared only (DR1), a problem (PB1, PB2) and the customs (DO1 to DO3) say nothing of the letter for the firm.
 */
const POSTED = new Set(['PC1', 'PC2', 'ET1', 'ET2', 'ET3', 'ET4', 'EP1', 'MD2', 'AG1', 'DI1', 'DI2', 'RE1', 'ND1']);
const PRESENTED = new Set(['AG1']);
const DELIVERED = new Set(['DI1']);
const UNDELIVERED: Record<string, LetterUndelivered> = { RE1: 'RETURNED', DI2: 'RETURNED', ND1: 'WRONG_ADDRESS' };

/** The tracking of a letter from the events of La Poste: as `trackOf`, the earliest date of each fact. */
export function postalTrackOf(events: readonly { code: string; at: Date }[]): LetterTrack {
  const track: LetterTrack = {};
  const sorted = [...events].sort((a, b) => a.at.getTime() - b.at.getTime());
  for (const { code, at } of sorted) {
    if (POSTED.has(code)) track.posted ??= at;
    if (PRESENTED.has(code)) track.presented ??= at;
    if (DELIVERED.has(code)) track.delivered ??= at;
    const reason = UNDELIVERED[code];
    if (reason) track.undelivered ??= { at, reason };
  }
  if (track.delivered) delete track.undelivered;
  return track;
}

/** What MySendingBox and La Poste say of one letter, as one: each fact on its earliest date, a delivery winning over a return. */
export function mergedTrack(...tracks: readonly LetterTrack[]): LetterTrack {
  const first = (dates: (Date | undefined)[]) => dates.reduce<Date | undefined>((found, at) => (at && (!found || at < found) ? at : found), undefined);
  const track: LetterTrack = {};
  const posted = first(tracks.map((one) => one.posted));
  const presented = first(tracks.map((one) => one.presented));
  const delivered = first(tracks.map((one) => one.delivered));
  const undelivered = tracks
    .map((one) => one.undelivered)
    .reduce<LetterTrack['undelivered']>((found, fact) => (fact && (!found || fact.at < found.at) ? fact : found), undefined);
  if (posted) track.posted = posted;
  if (presented) track.presented = presented;
  if (delivered) track.delivered = delivered;
  else if (undelivered) track.undelivered = undelivered;
  return track;
}

/**
 * The tracking of La Poste (`GET /suivi/v2/idships/:number`, the key of the firm in `X-Okapi-Key`), for a registered
 * letter whose number MySendingBox gave. Only the code and the date of each event are read: neither its label, nor a
 * place, nor the rest of the answer. Neither the number, nor the key, nor what La Poste answers is logged or thrown.
 */
export class LaPosteClient {
  constructor(
    private readonly http: TrackingClient,
    private readonly timeoutMs = TIMEOUT_MS,
  ) {}

  /** Null when La Poste does not know the number yet (404), or refuses it as a number (400). */
  async read(key: string, number: string): Promise<{ events: { code: string; at: Date }[] } | null> {
    if (!TRACKING_NUMBER.test(number)) return null;
    let answer: Awaited<ReturnType<TrackingClient>>;
    try {
      answer = await this.http(`${ENDPOINT}${number}?lang=fr_FR`, {
        method: 'GET',
        headers: { 'x-okapi-key': key, accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      // The cause may quote the request: it stops here.
      throw new Error('PROVIDER_UNREACHABLE');
    }
    if (answer.status === 400 || answer.status === 404) return null;
    if (answer.status === 401 || answer.status === 403) throw new ProviderRefused('PROVIDER_KEY_REFUSED');
    if (answer.status === 429) throw new ProviderRefused('PROVIDER_BUSY');
    if (answer.status !== 200 && answer.status !== 207) throw new Error('PROVIDER_FAILED');
    const body = (await answer.json().catch(() => null)) as { shipment?: unknown } | null;
    const shipment = (body?.shipment ?? null) as { idShip?: unknown; event?: unknown } | null;
    if (!shipment || typeof shipment !== 'object') return null;
    // Another item than the one asked about: nothing of it is taken.
    if (shipment.idShip !== undefined && trackingNumberOf(shipment.idShip) !== number) return null;
    const events = (Array.isArray(shipment.event) ? shipment.event : []).flatMap((event: unknown) => {
      const { code, date } = (event ?? {}) as { code?: unknown; date?: unknown };
      const at = typeof date === 'string' ? new Date(date) : null;
      return typeof code === 'string' && /^[A-Z]{2}\d$/u.test(code) && at && !Number.isNaN(at.getTime()) ? [{ code, at }] : [];
    });
    return { events };
  }
}
