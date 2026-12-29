import { FILE_MAX_BYTES } from '@legarec/contracts';
import { ProviderRefused } from '../emails/resend';
import { trackingNumberOf } from './laposte';
import { ADDRESS_LINE_MAX } from './postal';

/** What MySendingBox is asked through: `fetch` with a form, or a fake in the tests. No test ever reaches a provider. */
export type FormClient = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: FormData | string; signal: AbortSignal },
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
/** A text MySendingBox gives, as a line of address holds it: one line, no control character, cut to `max` characters. */
const lineOf = (value: unknown, max = ADDRESS_LINE_MAX): string | null => {
  if (typeof value !== 'string') return null;
  const text = Array.from(value.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim())
    .slice(0, max)
    .join('')
    .trim();
  return text || null;
};
/** The events of a letter by name and date, those without a readable name or date left aside. */
const eventsOf = (value: unknown): { name: string; at: Date }[] =>
  (Array.isArray(value) ? value : []).flatMap((event: unknown) => {
    const { name, created_at: created } = (event ?? {}) as { name?: unknown; created_at?: unknown };
    const at = typeof created === 'string' ? new Date(created) : null;
    return typeof name === 'string' && at && !Number.isNaN(at.getTime()) ? [{ name: name.startsWith('letter.') ? name : `letter.${name}`, at }] : [];
  });
/** The file of a letter, as MySendingBox gives it once the letter is read alone: `{ url… }`, or its link; an identifier is none. */
const fileLinkOf = (value: unknown) => proofLinkOf(typeof value === 'string' ? { url: value } : value);

/** The postage of a letter, as a line of `sendings` names it; the electronic ones (`ere`, `lre`, `email`) are none. */
const POSTAGES: Partial<Record<string, 'LETTER' | 'REGISTERED_LETTER'>> = {
  lr: 'REGISTERED_LETTER',
  lrar: 'REGISTERED_LETTER',
  prioritaire: 'LETTER',
  ecopli: 'LETTER',
};
/** Letters asked at once: the most MySendingBox gives on a page. */
export const LETTERS_PAGE = 100;
/**
 * A letter of the account as an import reads it (13/12/2026): to whom it went, cut to the room of an address line, how it
 * left, and what MySendingBox already said of it. Nothing else of the letter is kept.
 */
export interface ListedLetter {
  ref: string;
  live: boolean;
  createdAt: Date;
  postage: 'LETTER' | 'REGISTERED_LETTER';
  /**
   * To whom it went: the name of the address (else its company), and its company besides when MySendingBox kept both
   * (« M. Jean Martin », « Bâtiplus SAS »): the import compares each one with the debtors (14/12/2026).
   */
  recipient: { name: string | null; company: string | null; line: string | null; postalCode: string | null; city: string | null };
  /** The number La Poste tracks a registered letter by. */
  trackingNumber: string | null;
  deliveredAt: Date | null;
  /** Sent by Legarec itself: it names its line (`metadata[sending_id]`). */
  fromLegarec: boolean;
}
/**
 * One page of the letters of the account, from a day: those an import keeps, how many the page held (the next page is
 * asked from there: MySendingBox does not say how many it gives at most), and the first of them, to see a page given twice.
 */
export interface LetterPage {
  letters: ListedLetter[];
  read: number;
  first: string | null;
}
export interface LetterList {
  list(key: string, page: { since: Date; offset: number; limit: number }): Promise<LetterPage>;
}

/** A letter of the list as an import keeps it; null for an electronic one, or one whose name, date or kind cannot be read. */
function listedOf(value: unknown): ListedLetter | null {
  if (!value || typeof value !== 'object') return null;
  const letter = value as Record<string, unknown>;
  const postage = typeof letter.postage_type === 'string' ? POSTAGES[letter.postage_type] : undefined;
  const createdAt = typeof letter.created_at === 'string' ? new Date(letter.created_at) : null;
  if (typeof letter._id !== 'string' || !REF.test(letter._id) || !postage || !createdAt || Number.isNaN(createdAt.getTime())) return null;
  const to = (letter.to && typeof letter.to === 'object' ? letter.to : {}) as Record<string, unknown>;
  const metadata = (letter.metadata && typeof letter.metadata === 'object' ? letter.metadata : {}) as Record<string, unknown>;
  return {
    ref: letter._id,
    live: letter.mode === 'live',
    createdAt,
    postage,
    recipient: {
      name: lineOf(to.name) ?? lineOf(to.company),
      company: lineOf(to.name) ? lineOf(to.company) : null,
      line: lineOf(to.address_line1),
      postalCode: lineOf(to.address_postalcode, 10),
      city: lineOf(to.address_city),
    },
    trackingNumber: postage === 'REGISTERED_LETTER' ? trackingNumberOf(letter.tracking_number) : null,
    deliveredAt: trackOf(eventsOf(letter.events)).delivered ?? null,
    fromLegarec: typeof metadata.sending_id === 'string' && metadata.sending_id.trim() !== '',
  };
}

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
   * What a letter of so many pages costs, in cents (`POST /letters/price`, 29/12/2026), at the volume of the account and
   * printed as `send` asks. Null when the answer holds no amount. Nothing is created, whatever the key.
   */
  async price(key: string, postage: Letter['postage'], pages: number): Promise<number | null> {
    let answer: Awaited<ReturnType<FormClient>>;
    try {
      answer = await this.http(`${ENDPOINT}/price`, {
        method: 'POST',
        headers: { authorization: `Basic ${Buffer.from(`${key}:`).toString('base64')}`, 'content-type': 'application/json' },
        body: JSON.stringify({ postage_type: postage, page_count: pages, channel: 'paper', color: 'bw', both_sides: false, postage_speed: 'D1' }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new Error('PROVIDER_UNREACHABLE');
    }
    if (answer.status === 401 || answer.status === 403) throw new ProviderRefused('PROVIDER_KEY_REFUSED');
    if (answer.status < 200 || answer.status >= 300) throw new Error('PROVIDER_FAILED');
    const total = ((await answer.json().catch(() => null)) as { total?: unknown } | null)?.total;
    const cents = typeof total === 'number' ? Math.round(total * 100) : 0;
    // A letter costs a few euros: anything else is no price.
    return cents > 0 && cents < 100_000 ? cents : null;
  }

  /**
   * What MySendingBox says of a letter now (`GET /letters/:id`): what is believed, never the body of a webhook. Null when it
   * does not know it (404). Its mode, its events by name and date, the number La Poste tracks it by once it is known
   * (`tracking_number`, a registered letter), and the link of its proof of delivery once La Poste gave it (`delivery_proof`:
   * the signed acknowledgment of a registered letter, question 316), as that of its proof of posting (`filing_proof`, 11/12/2026),
   * and that of the letter itself (`file`), kept for a letter imported (13/12/2026); the rest (address, other proofs) is not read.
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
    /** The signed link of the PDF of the letter (13/12/2026), for an imported one. */
    file: string | null;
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
      file?: unknown;
    } | null;
    if (body?._id !== ref) return null;
    return {
      live: body.mode === 'live',
      events: eventsOf(body.events),
      trackingNumber: trackingNumberOf(body.tracking_number),
      deliveryProof: proofLinkOf(body.delivery_proof),
      filingProof: proofLinkOf(body.filing_proof),
      file: fileLinkOf(body.file),
    };
  }

  /**
   * The letters of the account from a day (`GET /letters`, 13/12/2026), a page at a time: the live ones on paper only
   * (`mode=live`, `channel=paper`), each as `ListedLetter` keeps it, those of the dashboard of MySendingBox as those of its
   * API. Neither the list nor anything of a letter is logged or thrown; an answer that cannot be read is a failure, never an
   * empty page.
   */
  async list(key: string, { since, offset, limit }: { since: Date; offset: number; limit: number }): Promise<LetterPage> {
    const query = new URLSearchParams({
      offset: String(offset),
      limit: String(limit),
      mode: 'live',
      channel: 'paper',
      'created_at[gte]': since.toISOString(),
    });
    let answer: Awaited<ReturnType<FormClient>>;
    try {
      answer = await this.http(`${ENDPOINT}?${query}`, {
        method: 'GET',
        headers: { authorization: `Basic ${Buffer.from(`${key}:`).toString('base64')}` },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new Error('PROVIDER_UNREACHABLE');
    }
    if (answer.status === 401 || answer.status === 403) throw new ProviderRefused('PROVIDER_KEY_REFUSED');
    if (answer.status === 429) throw new ProviderRefused('PROVIDER_BUSY');
    if (answer.status < 200 || answer.status >= 300) throw new Error('PROVIDER_FAILED');
    const body = (await answer.json().catch(() => null)) as { letters?: unknown; data?: unknown } | unknown[] | null;
    const raw = Array.isArray(body) ? body : Array.isArray(body?.letters) ? body.letters : Array.isArray(body?.data) ? body.data : null;
    if (!raw) throw new Error('PROVIDER_FAILED');
    const [head] = raw as { _id?: unknown }[];
    return {
      letters: raw.flatMap((value: unknown) => listedOf(value) ?? []),
      read: raw.length,
      first: head && typeof head === 'object' && typeof head._id === 'string' ? head._id : null,
    };
  }
}

/**
 * MySendingBox as an import sees it outside production (`NODE_ENV`), like the simulations of the
 * other providers: a few letters made up, always the same, so that an import run again finds them known. Nothing leaves
 * this machine and no key is read.
 */
export class SimulatedLetterList implements LetterList {
  constructor(private readonly now: () => Date = () => new Date()) {}

  list(_key: string, { since, offset }: { since: Date; offset: number; limit: number }): Promise<LetterPage> {
    // At ten o'clock UTC, `days` days ago.
    const day = (days: number) => new Date(Math.floor(this.now().getTime() / 86_400_000) * 86_400_000 - days * 86_400_000 + 10 * 3_600_000);
    const letter = (ref: string, sent: number, postage: ListedLetter['postage'], recipient: ListedLetter['recipient'], delivered: number | null) => ({
      ref,
      live: true,
      createdAt: day(sent),
      postage,
      recipient,
      trackingNumber: null,
      deliveredAt: delivered === null ? null : day(delivered),
      fromLegarec: false,
    });
    const made: ListedLetter[] = [
      letter(
        'sim_import_batiplus',
        25,
        'REGISTERED_LETTER',
        { name: 'BATIPLUS SAS', company: null, line: '12 rue des Artisans', postalCode: '69007', city: 'Lyon' },
        22,
      ),
      letter('sim_import_valmont', 39, 'LETTER', { name: 'Ets Valmont', company: null, line: '8 avenue Jean Jaurès', postalCode: '69007', city: 'Lyon' }, null),
      letter(
        'sim_import_transports',
        82,
        'REGISTERED_LETTER',
        { name: 'Société Nouvelle de Transports', company: null, line: '27 quai de la Loire', postalCode: '75019', city: 'Paris' },
        78,
      ),
    ];
    const letters = offset === 0 ? made.filter((one) => one.createdAt >= since) : [];
    return Promise.resolve({ letters, read: letters.length, first: letters[0]?.ref ?? null });
  }
}
