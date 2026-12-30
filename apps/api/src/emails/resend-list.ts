import { ProviderRefused } from './resend';

/** `fetch`, or a fake in the tests: no test ever reaches Resend. */
export type ListClient = (
  url: string,
  init: { method: 'GET'; headers: Record<string, string>; signal: AbortSignal },
) => Promise<{ status: number; json(): Promise<unknown> }>;

/** What an import needs of an e-mail sent by Resend: never its message, which this list does not give. */
export interface SentEmail {
  ref: string;
  /** Its only recipient; null when it had several. */
  to: string | null;
  sentAt: Date;
  subject: string | null;
  state: 'SENT' | 'DELIVERED' | 'UNDELIVERED' | 'COMPLAINED';
}
export interface SentPage {
  /** Those that left; one cancelled, planned or failed did not. */
  emails: SentEmail[];
  /** Where the next page starts; null at the end of the list. */
  next: string | null;
  /** When the last one held was written: the list goes from the most recent to the oldest. */
  oldest: Date | null;
}
export interface SentList {
  list(key: string, after: string | null): Promise<SentPage>;
}

const ENDPOINT = 'https://api.resend.com/emails';
const PAGE = 100;
const TIMEOUT_MS = 20_000;
const REF = /^[A-Za-z0-9_-]{1,100}$/u;
const NOT_SENT = new Set(['scheduled', 'canceled', 'cancelled', 'failed']);
const STATES: Record<string, SentEmail['state']> = {
  delivered: 'DELIVERED',
  opened: 'DELIVERED',
  clicked: 'DELIVERED',
  bounced: 'UNDELIVERED',
  suppressed: 'UNDELIVERED',
  complained: 'COMPLAINED',
};
/** `2026-04-03 22:13:42.674981+00`, as Resend writes it. */
const dateOf = (value: unknown) => {
  const at = typeof value === 'string' ? new Date(value.replace(' ', 'T').replace(/([+-]\d{2})$/u, '$1:00')) : null;
  return at && !Number.isNaN(at.getTime()) ? at : null;
};
const subjectOf = (value: unknown) =>
  (typeof value === 'string' ? value : '')
    .replace(/\p{Cc}+/gu, ' ')
    .trim()
    .slice(0, 300)
    .trim() || null;

/** The e-mails sent by the account of Resend, a page at a time. Nothing it answers is logged nor thrown. */
export class ResendList implements SentList {
  constructor(private readonly http: ListClient) {}

  async list(key: string, after: string | null): Promise<SentPage> {
    const url = `${ENDPOINT}?${new URLSearchParams({ limit: String(PAGE), ...(after ? { after } : {}) })}`;
    let answer: Awaited<ReturnType<ListClient>>;
    try {
      answer = await this.http(url, { method: 'GET', headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new Error('PROVIDER_UNREACHABLE');
    }
    const body = (await answer.json().catch(() => null)) as { name?: unknown; data?: unknown; has_more?: unknown } | null;
    // A key that may only send: it reads nothing.
    if (answer.status === 401 && body?.name === 'restricted_api_key') throw new ProviderRefused('PROVIDER_KEY_RESTRICTED');
    if (answer.status === 401 || answer.status === 403) throw new ProviderRefused('PROVIDER_KEY_REFUSED');
    if (answer.status === 429) throw new ProviderRefused('PROVIDER_BUSY');
    if (answer.status < 200 || answer.status >= 300 || !Array.isArray(body?.data)) throw new Error('PROVIDER_FAILED');
    const rows = (body.data as Record<string, unknown>[]).filter((row) => typeof row?.id === 'string' && REF.test(row.id));
    const emails = rows.flatMap((row): SentEmail[] => {
      const sentAt = dateOf(row.created_at);
      const event = typeof row.last_event === 'string' ? row.last_event : '';
      if (!sentAt || NOT_SENT.has(event)) return [];
      const to = Array.isArray(row.to) && row.to.length === 1 && typeof row.to[0] === 'string' ? row.to[0] : null;
      // « Nom <adresse> »: the address alone.
      const address = to ? (/<([^<>]+)>\s*$/u.exec(to)?.[1] ?? to).trim() : null;
      return [{ ref: row.id as string, to: address, sentAt, subject: subjectOf(row.subject), state: STATES[event] ?? 'SENT' }];
    });
    const last = rows.at(-1);
    return { emails, next: body.has_more === true && last ? (last.id as string) : null, oldest: last ? dateOf(last.created_at) : null };
  }
}

/** Resend outside production: two e-mails made up, nothing leaves the machine. */
export class SimulatedSentList implements SentList {
  constructor(private readonly now: () => Date = () => new Date()) {}

  list(): Promise<SentPage> {
    const day = (days: number) => new Date(this.now().getTime() - days * 86_400_000);
    return Promise.resolve({
      emails: [
        { ref: 'sim_email_batiplus', to: 'compta@batiplus.example', sentAt: day(20), subject: 'Votre dossier en cours', state: 'DELIVERED' },
        { ref: 'sim_email_unknown', to: 'personne@inconnu.example', sentAt: day(30), subject: 'Bienvenue', state: 'SENT' },
      ],
      next: null,
      oldest: day(30),
    });
  }
}
