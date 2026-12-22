import { checkCoordinate } from '@legarec/contracts';
import { z } from 'zod';
import { ProviderRefused } from '../emails/resend';

/**
 * Société Contacts (https://api.societe-contacts.com/doc), asked with a SIREN alone for the e-mails and phones a company
 * publishes (22/12/2026). The provider wants its key in the address: the address is never logged nor thrown, a code only.
 */
const COMPANIES = 'https://api.societe-contacts.com/api/v2/unites-legales/';
const TIMEOUT_MS = 10_000;
/** The provider allows a reading every two seconds. */
const GAP_MS = 2_000;
export const CONTACTS_KEPT = 5;

export interface PublishedContacts {
  emails: string[];
  phones: string[];
}
/** The provider in production, made up elsewhere. Null: it does not know the SIREN. */
export interface ContactDirectory {
  contacts(siren: string, key: string): Promise<PublishedContacts | null>;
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

export type ContactsFetch = (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<Pick<Response, 'status' | 'json'>>;

export class SocieteContactsClient implements ContactDirectory {
  private next = 0;

  constructor(
    private readonly http: ContactsFetch,
    private readonly gapMs = GAP_MS,
  ) {}

  async contacts(siren: string, key: string): Promise<PublishedContacts | null> {
    if (!/^\d{9}$/u.test(siren)) throw new Error('INVALID_SIREN');
    const now = Date.now();
    const at = Math.max(now, this.next);
    this.next = at + this.gapMs;
    if (at > now) await new Promise((resolve) => setTimeout(resolve, at - now));
    let response: Awaited<ReturnType<ContactsFetch>>;
    try {
      response = await this.http(`${COMPANIES}${siren}?${new URLSearchParams({ key }).toString()}`, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { Accept: 'application/json' },
      });
    } catch {
      throw new Error('PROVIDER_UNREACHABLE');
    }
    if (response.status === 404) return null;
    if (response.status === 429) throw new ProviderRefused('PROVIDER_BUSY');
    // A key refused, or the subscription used up: asking again changes nothing.
    if ([400, 401, 402, 403].includes(response.status)) throw new ProviderRefused('PROVIDER_REFUSED');
    if (response.status !== 200) throw new Error('PROVIDER_FAILED');
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new Error('PROVIDER_FAILED');
    }
    return publishedContacts(body, siren);
  }
}

/** Outside production and in every test: no call. The fictitious SIREN of the samples alone are known. */
export class SimulatedContacts implements ContactDirectory {
  constructor(
    private readonly samples: Readonly<Record<string, PublishedContacts>> = {
      '900100001': { emails: ['compta@societe-exemple.example', 'contact@societe-exemple.example'], phones: ['0142000001'] },
    },
  ) {}

  contacts(siren: string): Promise<PublishedContacts | null> {
    return Promise.resolve(this.samples[siren] ?? null);
  }
}
