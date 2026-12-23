import { checkCoordinate } from '@legarec/contracts';
import { z } from 'zod';
import { ProviderRefused } from '../emails/resend';

/**
 * Société Contacts (https://api.societe-contacts.com/doc), asked with a SIREN alone for the e-mails and phones a company
 * publishes (22/12/2026). The provider wants its key in the address: the address is never logged nor thrown, a code only.
 */
const COMPANIES = 'https://api.societe-contacts.com/api/v2/unites-legales/';
/** The search on the web of one company, by its SIRET (22/12/2026): counted in the subscription, then read until it ends. */
const SEARCHES = 'https://api.societe-contacts.com/api/v2/scraping';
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
}

const list = z.array(z.unknown()).nullable().optional();
const answer = z.object({
  data: z.object({
    fiche: z.object({ siren: z.string() }),
    contacts: z
      .object({ emails: list, phones: list, notSeenOnSite: z.object({ emails: list, phones: list }).nullable().optional() })
      .nullable()
      .optional(),
  }),
});

/** The valid ones, once each; those the provider no longer sees on the website of the company come last. */
function kept(kind: 'EMAIL' | 'PHONE', all: z.infer<typeof list>, gone: z.infer<typeof list>): string[] {
  const read = (values: z.infer<typeof list>) =>
    (values ?? []).flatMap((value) => {
      if (typeof value !== 'string' || value.length > 254) return [];
      const text = kind === 'EMAIL' ? value.trim().toLowerCase() : value.replace(/[\s.()-]/gu, '').replace(/^(?:\+33|0033)0?/u, '0');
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

const started = z.object({ data: z.object({ id: z.number().int().positive().max(2_147_483_647) }) });
const some = z
  .union([z.string(), z.array(z.unknown())])
  .nullable()
  .optional();
const search = z.object({
  data: z.object({
    siren: z.string(),
    status: z.enum(['pending', 'processing', 'completed', 'error']),
    result: z.object({ phone: some, phones: some, emails: some }).nullable().optional(),
  }),
});

/** What a search answers: null while it runs; another company, an error or another shape is a failure. */
export function searchedContacts(body: unknown, siret: string): PublishedContacts | null {
  const read = search.safeParse(body);
  if (!read.success || read.data.data.siren.slice(0, 9) !== siret.slice(0, 9)) throw new Error('PROVIDER_FAILED');
  const { status, result } = read.data.data;
  if (status === 'error') throw new ProviderRefused('PROVIDER_SEARCH_FAILED');
  if (status !== 'completed') return null;
  const values = (...all: z.infer<typeof some>[]) => all.flatMap((value) => value ?? []);
  return { emails: kept('EMAIL', values(result?.emails), []), phones: kept('PHONE', values(result?.phone, result?.phones), []) };
}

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
    // A key refused, or the subscription used up: asking again changes nothing.
    if ([400, 401, 402, 403].includes(response.status)) throw new ProviderRefused('PROVIDER_REFUSED');
    if (response.status !== 200) throw new Error('PROVIDER_FAILED');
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

  /** Every establishment of a sample answers; the others have nothing on the web. */
  found(_request: number, siret: string): Promise<PublishedContacts | null> {
    return Promise.resolve(this.samples[siret.slice(0, 9)] ? { emails: [], phones: ['0142000002'] } : { emails: [], phones: [] });
  }
}
