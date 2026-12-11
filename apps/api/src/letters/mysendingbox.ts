import { FILE_MAX_BYTES } from '@legarec/contracts';
import { ProviderRefused } from '../emails/resend';
import { trackingNumberOf } from './laposte';
import { ADDRESS_LINE_MAX } from './postal';

/** What MySendingBox is asked through: `fetch` with a form, or a fake in the tests. No test ever reaches a provider. */
export type FormClient = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: FormData; signal: AbortSignal },
) => Promise<{ status: number; json(): Promise<unknown> }>;

/** A postal address as MySendingBox reads it: one to three lines of street, of 45 characters at most (`streetLinesOf`). */
export interface PostalAddress {
  name: string;
  lines: readonly string[];
  postalCode: string;
  city: string;
}
export interface Letter {
  pdf: Uint8Array;
  to: PostalAddress;
  from: PostalAddress;
  /** `lrar`: registered, with an acknowledgement of receipt (« recommandé avec AR »); `prioritaire`: a plain letter. */
  postage: 'lrar' | 'prioritaire';
  /** An identifier of ours, given back with the letter: nothing of the debtor. */
  sending: string;
}

const ENDPOINT = 'https://api.mysendingbox.fr/letters';
const TIMEOUT_MS = 30_000;
const REF = /^[A-Za-z0-9_-]{1,100}$/u;
/**
 * Where MySendingBox keeps the proofs of its letters: Amazon S3 (`lifebot.s3.amazonaws.com`,
 * `seeuletter.s3-eu-west-1.amazonaws.com`…), or its own domain. Any other host is never asked.
 */
const PROOF_HOSTS = /^(?:(?:[a-z0-9-]+\.)*s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com|(?:[a-z0-9-]+\.)*mysendingbox\.fr)$/u;

/** What a proof of MySendingBox is downloaded through: `fetch`, never following a redirect, or a fake in the tests. */
export type ProofClient = (url: string, init: { method: 'GET'; signal: AbortSignal }) => Promise<Response>;

/**
 * The link of a proof as MySendingBox gives it (`{ url, _id, path… }`, a link signed for 30 days, made again at each reading
 * of the letter): https, on a host where MySendingBox keeps its files, without a name or a port. Null otherwise.
 */
export function proofLinkOf(value: unknown): string | null {
  const url = value && typeof value === 'object' ? (value as { url?: unknown }).url : undefined;
  if (typeof url !== 'string' || url.length > 4096) return null;
  let link: URL;
  try {
    link = new URL(url);
  } catch {
    return null;
  }
  if (link.protocol !== 'https:' || link.username || link.password || link.port || !PROOF_HOSTS.test(link.hostname)) return null;
  return link.href;
}

/**
 * The proofs of MySendingBox (question 316): the file a link names, read to the end within the time allowed, never beyond
 * the size of a file received (`FILE_MAX_BYTES`). Without the key: a signed link needs none, and the key never leaves for
 * a host of files. Neither the link, nor the file, nor what the host answered is logged or thrown.
 */
export class ProofDownloader {
  constructor(
    private readonly http: ProofClient,
    private readonly timeoutMs = TIMEOUT_MS,
  ) {}

  async get(link: string): Promise<Uint8Array> {
    let answer: Response;
    try {
      answer = await this.http(link, { method: 'GET', signal: AbortSignal.timeout(this.timeoutMs) });
    } catch {
      throw new Error('PROVIDER_UNREACHABLE');
    }
    const drop = () => answer.body?.cancel().catch(() => undefined);
    if (answer.status < 200 || answer.status >= 300) {
      await drop();
      throw new Error('PROVIDER_FAILED');
    }
    if (Number(answer.headers.get('content-length') ?? 0) > FILE_MAX_BYTES) {
      await drop();
      throw new Error('PROVIDER_FILE_TOO_LARGE');
    }
    const reader = answer.body?.getReader();
    if (!reader) throw new Error('PROVIDER_FAILED');
    const parts: Uint8Array[] = [];
    let size = 0;
    try {
      for (let read = await reader.read(); !read.done; read = await reader.read()) {
        size += read.value.byteLength;
        if (size > FILE_MAX_BYTES) break;
        parts.push(read.value);
      }
    } catch {
      throw new Error('PROVIDER_UNREACHABLE');
    }
    if (size > FILE_MAX_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new Error('PROVIDER_FILE_TOO_LARGE');
    }
    if (size === 0) throw new Error('PROVIDER_FAILED');
    return Buffer.concat(parts);
  }
}
/** Why a letter did not reach its address, as `sendings.undelivered_reason` keeps it. */
export type LetterUndelivered = 'RETURNED' | 'WRONG_ADDRESS' | 'LOST' | 'CANCELED' | 'PROVIDER_FAILED';
/** What the events of a letter say, each fact with the date of its first event; nothing when they say nothing of it. */
export interface LetterTrack {
  posted?: Date;
  /** A registered letter nobody signed for: the postman left a notice, and it waits at the post office. */
  presented?: Date;
  delivered?: Date;
  undelivered?: { at: Date; reason: LetterUndelivered };
}
/** Events that prove the letter was handed to La Poste. */
const POSTED = new Set([
  'letter.filing_proof',
  'letter.sent',
  'letter.in_transit',
  'letter.waiting_to_be_withdrawn',
  'letter.distributed',
  'letter.delivery_proof',
  'letter.returned_to_sender',
  'letter.return_to_sender_proof',
  'letter.wrong_address',
]);
const PRESENTED = new Set(['letter.waiting_to_be_withdrawn']);
const DELIVERED = new Set(['letter.distributed', 'letter.delivery_proof']);
const UNDELIVERED: Record<string, LetterUndelivered> = {
  'letter.returned_to_sender': 'RETURNED',
  'letter.return_to_sender_proof': 'RETURNED',
  'letter.wrong_address': 'WRONG_ADDRESS',
  'letter.lost': 'LOST',
  'letter.canceled': 'CANCELED',
  'letter.error': 'PROVIDER_FAILED',
  'letter.failed_internal': 'PROVIDER_FAILED',
};

/**
 * The tracking of a letter from its events (MySendingBox has no single status): the earliest date of each fact. Events
 * without a readable name or date are left aside. Delivered wins over undelivered: a letter once distributed has arrived.
 */
export function trackOf(events: readonly { name: string; at: Date }[]): LetterTrack {
  const track: LetterTrack = {};
  const sorted = [...events].sort((a, b) => a.at.getTime() - b.at.getTime());
  for (const { name, at } of sorted) {
    if (POSTED.has(name)) track.posted ??= at;
    if (PRESENTED.has(name)) track.presented ??= at;
    if (DELIVERED.has(name)) track.delivered ??= at;
    const reason = UNDELIVERED[name];
    if (reason) track.undelivered ??= { at, reason };
  }
  if (track.delivered) delete track.undelivered;
  return track;
}

/** The letter a webhook names (`event.letter`, or `letter._id`), when it looks like one; nothing else of the body is kept. */
export function letterNamed(body: Uint8Array): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
  } catch {
    return null;
  }
  const read = (value: unknown, key: string) => (value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined);
  for (const ref of [read(read(parsed, 'event'), 'letter'), read(read(parsed, 'letter'), '_id')]) if (typeof ref === 'string' && REF.test(ref)) return ref;
  return null;
}

const fit = (text: string) => text.replace(/\s+/gu, ' ').trim().slice(0, ADDRESS_LINE_MAX);

/**
 * Letters by MySendingBox (`POST /letters`, HTTP Basic with the key as user name). A `test_` key renders the letter and
 * sends nothing; a `live_` key posts it. The key is given for each letter and kept nowhere; neither the address, nor the
 * file, nor what MySendingBox answers is logged or thrown. An answer that is not a clear refusal, a cut or a timeout says
 * nothing of what has left: the caller keeps the sending « uncertain ».
 */
export class MySendingBoxClient {
  constructor(
    private readonly http: FormClient,
    private readonly timeoutMs = TIMEOUT_MS,
  ) {}

  /** `once`: the same key never creates two letters (MySendingBox keeps it 24 hours, per mode). */
  async send(key: string, letter: Letter, once: string): Promise<{ ref: string; test: boolean }> {
    const form = new FormData();
    const address = (prefix: string, value: PostalAddress) => {
      form.set(`${prefix}.name`, fit(value.name));
      value.lines.slice(0, 3).forEach((line, index) => form.set(`${prefix}.address_line${index + 1}`, fit(line)));
      form.set(`${prefix}.address_postalcode`, value.postalCode.trim());
      form.set(`${prefix}.address_city`, fit(value.city));
      form.set(`${prefix}.address_country`, 'France');
    };
    address('to', letter.to);
    address('from', letter.from);
    form.set('color', 'bw');
    form.set('postage_type', letter.postage);
    form.set('postage_speed', 'D1');
    form.set('both_sides', 'false');
    // A page of its own for the address: the text of the letter never has to leave room for the window.
    form.set('address_placement', 'insert_blank_page');
    form.set('metadata[sending_id]', letter.sending);
    form.set('source_file_type', 'file');
    form.set('source_file', new Blob([new Uint8Array(letter.pdf)], { type: 'application/pdf' }), 'courrier.pdf');
    let answer: Awaited<ReturnType<FormClient>>;
    try {
      answer = await this.http(ENDPOINT, {
        method: 'POST',
        headers: { authorization: `Basic ${Buffer.from(`${key}:`).toString('base64')}`, 'idempotency-key': once },
        body: form,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      // The cause may quote the request: it stops here.
      throw new Error('PROVIDER_UNREACHABLE');
    }
    if (answer.status === 401 || answer.status === 403) throw new ProviderRefused('PROVIDER_KEY_REFUSED');
    if (answer.status === 429) throw new ProviderRefused('PROVIDER_BUSY');
    if (answer.status >= 400 && answer.status < 500 && answer.status !== 408 && answer.status !== 409) throw new ProviderRefused('PROVIDER_REFUSED');
    if (answer.status < 200 || answer.status >= 300) throw new Error('PROVIDER_FAILED');
    const body = (await answer.json().catch(() => null)) as { _id?: unknown; mode?: unknown } | null;
    return { ref: typeof body?._id === 'string' && REF.test(body._id) ? body._id : 'unknown', test: body?.mode !== 'live' };
  }

  /**
   * What MySendingBox says of a letter now (`GET /letters/:id`): what is believed, never the body of a webhook. Null when it
   * does not know it (404). Its mode, its events by name and date, the number La Poste tracks it by once it is known
   * (`tracking_number`, a registered letter), and the link of its proof of delivery once La Poste gave it (`delivery_proof`:
   * the signed acknowledgment of a registered letter, question 316), as that of its proof of posting (`filing_proof`, 11/12/2026);
   * the rest (address, file, other proofs) is not read.
   */
  async read(
    key: string,
    ref: string,
  ): Promise<{
    live: boolean;
    events: { name: string; at: Date }[];
    trackingNumber: string | null;
    deliveryProof: string | null;
    filingProof: string | null;
  } | null> {
    if (!REF.test(ref)) return null;
    let answer: Awaited<ReturnType<FormClient>>;
    try {
      answer = await this.http(`${ENDPOINT}/${ref}`, {
        method: 'GET',
        headers: { authorization: `Basic ${Buffer.from(`${key}:`).toString('base64')}` },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new Error('PROVIDER_UNREACHABLE');
    }
    if (answer.status === 404) return null;
    if (answer.status === 401 || answer.status === 403) throw new ProviderRefused('PROVIDER_KEY_REFUSED');
    if (answer.status < 200 || answer.status >= 300) throw new Error('PROVIDER_FAILED');
    const body = (await answer.json().catch(() => null)) as {
      _id?: unknown;
      mode?: unknown;
      events?: unknown;
      tracking_number?: unknown;
      delivery_proof?: unknown;
      filing_proof?: unknown;
    } | null;
    if (body?._id !== ref) return null;
    const events = (Array.isArray(body.events) ? body.events : []).flatMap((event: unknown) => {
      const { name, created_at: created } = (event ?? {}) as { name?: unknown; created_at?: unknown };
      const at = typeof created === 'string' ? new Date(created) : null;
      return typeof name === 'string' && at && !Number.isNaN(at.getTime()) ? [{ name: name.startsWith('letter.') ? name : `letter.${name}`, at }] : [];
    });
    return {
      live: body.mode === 'live',
      events,
      trackingNumber: trackingNumberOf(body.tracking_number),
      deliveryProof: proofLinkOf(body.delivery_proof),
      filingProof: proofLinkOf(body.filing_proof),
    };
  }
}
