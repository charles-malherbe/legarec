import { checkCoordinate, type SecretTestOutcome } from '@legarec/contracts';
import { z } from 'zod';
import { ProviderRefused } from '../emails/resend';

/**
 * Société Contacts (https://api.societe-contacts.com/doc), asked with a SIREN alone for the e-mails and phones a company
 * publishes (22/12/2026). The provider wants its key in the address: the address is never logged nor thrown, a code only.
 */
const COMPANIES = 'https://api.societe-contacts.com/api/v2/unites-legales/';
/** The search on the web of one company, by its SIRET (22/12/2026): counted in the subscription, then read until it ends. */
const SEARCHES = 'https://api.societe-contacts.com/api/v2/scraping';
/** The quotas of the subscription: « Never consumes quota » (its documentation, 30/12/2026). */
const USAGE = 'https://api.societe-contacts.com/api/v2/usage';
const TIMEOUT_MS = 10_000;
/** The provider allows a reading every two seconds. */
const GAP_MS = 2_000;
/** And a search every ten seconds: they start by themselves since 23/12/2026, so they may come close together. */
const SEARCH_GAP_MS = 10_000;
export const CONTACTS_KEPT = 5;

export interface PublishedContacts {
  emails: string[];
  phones: string[];
}
/** The provider in production, made up elsewhere. Null: it does not know the SIREN. */
export interface ContactDirectory {
  contacts(siren: string, key: string): Promise<PublishedContacts | null>;
  /** Starts a search by SIRET, counted in the subscription: its number. */
  search(siret: string, key: string): Promise<number>;
  /** What it found; null while it runs. Never counted. */
  found(request: number, siret: string, key: string): Promise<PublishedContacts | null>;
  /** « Tester » the key, by the reading of the quotas, never counted. Never throws what it was asked with. */
  keyState(key: string): Promise<KeyState>;
}
export type KeyState = Exclude<SecretTestOutcome, 'RUNNING'>;

/** Read whatever its shape: only the words that are an e-mail or a phone are kept. */
const list = z.unknown();
/** « 900100001 » or 900100001. */
const digits = z.union([z.string(), z.number()]).transform((value) => String(value).replace(/\s/gu, ''));
const answer = z.object({
  data: z.object({
    fiche: z.object({ siren: digits }),
    contacts: z
      .object({ emails: list, phones: list, notSeenOnSite: z.object({ emails: list, phones: list }).partial().nullable() })
      .partial()
      .nullable()
      .optional(),
  }),
});

/** The words of an answer, in its order: « 01 42… », a list of them, or lists of objects that hold them. */
const wordsOf = (value: unknown, depth = 0): string[] => {
  if (typeof value === 'string' || typeof value === 'number') return String(value).split(/[,;|]/u);
  if (value === null || typeof value !== 'object' || depth > 3) return [];
  return Object.values(value).flatMap((item) => wordsOf(item, depth + 1));
};

/** The valid ones, once each; those the provider no longer sees on the website of the company come last. */
function kept(kind: 'EMAIL' | 'PHONE', all: unknown, gone: unknown): string[] {
  const read = (values: unknown) =>
    wordsOf(values).flatMap((value) => {
      if (value.length > 254) return [];
      const text =
        kind === 'EMAIL'
          ? value
              .trim()
              .toLowerCase()
              .replace(/^mailto:/u, '')
          : value
              .replace(/^\s*tel:/iu, '')
              .replace(/\(0\)|[\s./()-]/gu, '')
              .replace(/^(?:\+33|0033|33(?=\d{9}$))0?/u, '0');
      return checkCoordinate(kind, text, [], null) === '' ? [text] : [];
    });
  const old = new Set(read(gone));
  const found = [...new Set(read(all))];
  return [...found.filter((value) => !old.has(value)), ...found.filter((value) => old.has(value))].slice(0, CONTACTS_KEPT);
}

/** What the provider answers for this SIREN; another company, or another shape, is a failure. */
export function publishedContacts(body: unknown, siren: string): PublishedContacts {
  const read = answer.safeParse(body);
  if (!read.success || read.data.data.fiche.siren !== siren) throw new Error('PROVIDER_FAILED');
  const { contacts } = read.data.data;
  return {
    emails: kept('EMAIL', contacts?.emails, contacts?.notSeenOnSite?.emails),
    phones: kept('PHONE', contacts?.phones, contacts?.notSeenOnSite?.phones),
  };
}

const started = z.object({ data: z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) }) });
const search = z.object({
  data: z.object({
    siren: digits,
    /** `completed` or `error`; any other word: still at work. */
    status: z.string(),
    result: z.object({ phone: z.unknown(), phones: z.unknown(), email: z.unknown(), emails: z.unknown() }).partial().nullable().optional(),
  }),
});

/** What a search answers: null while it runs; another company, an error or another shape is a failure. */
export function searchedContacts(body: unknown, siret: string): PublishedContacts | null {
  const read = search.safeParse(body);
  if (!read.success || read.data.data.siren.slice(0, 9) !== siret.slice(0, 9)) throw new Error('PROVIDER_FAILED');
  const { status, result } = read.data.data;
  if (status === 'error') throw new ProviderRefused('PROVIDER_SEARCH_FAILED');
  if (status !== 'completed') return null;
  return { emails: kept('EMAIL', [result?.email, result?.emails], []), phones: kept('PHONE', [result?.phone, result?.phones], []) };
}

const pool = z.object({ used: z.number(), max: z.number().nullable() });
const usage = z.object({ data: z.object({ read: pool, scraping: pool }) });
/** What the quotas say of a key the provider has let in: null, no subscription; the readings and the searches both serve here. */
function stateOf(body: unknown): KeyState {
  const read = usage.safeParse(body);
  if (!read.success) return 'ACCEPTED';
  const pools = [read.data.data.read, read.data.data.scraping];
  if (pools.some(({ max }) => max === null)) return 'SUBSCRIPTION';
  return pools.some(({ used, max }) => max !== null && used >= max) ? 'QUOTA' : 'ACCEPTED';
}
const REFUSALS: Record<string, KeyState> = {
  PROVIDER_KEY_REFUSED: 'REFUSED',
  PROVIDER_SUBSCRIPTION_ENDED: 'SUBSCRIPTION',
  PROVIDER_QUOTA_REACHED: 'QUOTA',
};

export type ContactsFetch = (
  url: string,
  init: { signal: AbortSignal; headers: Record<string, string>; method?: 'POST'; body?: string },
) => Promise<Pick<Response, 'status' | 'json'>>;

export class SocieteContactsClient implements ContactDirectory {
  private next = 0;
  private nextSearch = 0;

  constructor(
    private readonly http: ContactsFetch,
    private readonly gapMs = GAP_MS,
    private readonly searchGapMs = SEARCH_GAP_MS,
  ) {}

  async contacts(siren: string, key: string): Promise<PublishedContacts | null> {
    if (!/^\d{9}$/u.test(siren)) throw new Error('INVALID_SIREN');
    const body = await this.ask(`${COMPANIES}${siren}`, key);
    return body === null ? null : publishedContacts(body, siren);
  }

  async search(siret: string, key: string): Promise<number> {
    if (!/^\d{14}$/u.test(siret)) throw new Error('INVALID_SIRET');
    const now = Date.now();
    const at = Math.max(now, this.nextSearch);
    this.nextSearch = at + this.searchGapMs;
    if (at > now) await new Promise((resolve) => setTimeout(resolve, at - now));
    const read = started.safeParse(await this.ask(SEARCHES, key, { siren: siret }));
    if (!read.success) throw new Error('PROVIDER_FAILED');
    return read.data.data.id;
  }

  async found(request: number, siret: string, key: string): Promise<PublishedContacts | null> {
    const body = await this.ask(`${SEARCHES}/${String(request)}`, key);
    if (body === null) throw new ProviderRefused('PROVIDER_SEARCH_FAILED');
    return searchedContacts(body, siret);
  }

  async keyState(key: string): Promise<KeyState> {
    try {
      const body = await this.ask(USAGE, key);
      return body === null ? 'UNKNOWN' : stateOf(body);
    } catch (error) {
      return (error instanceof ProviderRefused && REFUSALS[error.code]) || 'UNKNOWN';
    }
  }

  /** One call at a time; null: unknown to the provider. */
  private async ask(address: string, key: string, sent?: object): Promise<unknown> {
    const now = Date.now();
    const at = Math.max(now, this.next);
    this.next = at + this.gapMs;
    if (at > now) await new Promise((resolve) => setTimeout(resolve, at - now));
    let response: Awaited<ReturnType<ContactsFetch>>;
    try {
      response = await this.http(`${address}?${new URLSearchParams({ key }).toString()}`, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { Accept: 'application/json', ...(sent ? { 'Content-Type': 'application/json' } : {}) },
        ...(sent ? { method: 'POST' as const, body: JSON.stringify(sent) } : {}),
      });
    } catch {
      throw new Error('PROVIDER_UNREACHABLE');
    }
    if (response.status === 404) return null;
    if (response.status === 429) throw new ProviderRefused('PROVIDER_BUSY');
    // Asking again changes nothing: the key, the subscription, its quota (a 400 whose message says so), or the request.
    if (response.status === 401) throw new ProviderRefused('PROVIDER_KEY_REFUSED');
    if (response.status === 402 || response.status === 403) throw new ProviderRefused('PROVIDER_SUBSCRIPTION_ENDED');
    if (response.status === 400) {
      const said = z.object({ message: z.string() }).safeParse(await response.json().catch(() => null));
      throw new ProviderRefused(said.success && /quota|limit|exceed/iu.test(said.data.message) ? 'PROVIDER_QUOTA_REACHED' : 'PROVIDER_REFUSED');
    }
    if (response.status < 200 || response.status > 299) throw new Error('PROVIDER_FAILED');
    try {
      return ((await response.json()) as unknown) ?? {};
    } catch {
      throw new Error('PROVIDER_FAILED');
    }
  }
}

/** Outside production and in every test: no call. The fictitious SIREN of the samples alone are known. */
export class SimulatedContacts implements ContactDirectory {
  constructor(
    private readonly samples: Readonly<Record<string, PublishedContacts>> = {
      '900100001': { emails: ['compta@societe-exemple.example', 'contact@societe-exemple.example'], phones: ['0142000001'] },
      '900100020': { emails: ['contact@autre-exemple.example'], phones: ['0142000001'] },
    },
  ) {}

  contacts(siren: string): Promise<PublishedContacts | null> {
    return Promise.resolve(this.samples[siren] ?? null);
  }

  search(): Promise<number> {
    return Promise.resolve(1);
  }

  keyState(): Promise<KeyState> {
    return Promise.resolve('ACCEPTED');
  }

  /** Every establishment of a sample answers; the others have nothing on the web. */
  found(_request: number, siret: string): Promise<PublishedContacts | null> {
    return Promise.resolve(this.samples[siret.slice(0, 9)] ? { emails: [], phones: ['0142000002'] } : { emails: [], phones: [] });
  }
}
