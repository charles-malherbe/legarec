import { createHash } from 'node:crypto';
import { z } from 'zod';
import { centsOf } from './bank-files';

/**
 * The layer of the providers that read the dedicated account (Comptabilité › Banque, 17/12/2026). Read-only: nothing here
 * can start a payment. A first adapter, GoCardless Bank Account Data (DSP2, information on the accounts), and a simulated
 * one for the tests and development. Called by the worker alone, never in a request nor in a transaction; the keys are
 * given for each call (Secrets et clés) and kept nowhere but in the token of the moment.
 */
export interface FeedLine {
  fingerprint: string;
  bookedOn: string;
  amount: number;
  counterparty: string;
  text: string;
  iban: string | null;
}
export interface FeedKeys {
  secretId: string;
  secretKey: string;
}
export type RequisitionState = 'WAITING' | 'LINKED' | 'GONE';
export interface BankFeed {
  /** A consent asked of the bank: the page where the Director gives it, and the identifier of the request. */
  connect(keys: FeedKeys, input: { institution: string; redirect: string; reference: string; days: number }): Promise<{ requisitionRef: string; link: string }>;
  requisition(keys: FeedKeys, requisitionRef: string): Promise<{ state: RequisitionState; accounts: string[] }>;
  /** The IBAN of an account of the consent: only the dedicated one is kept. */
  iban(keys: FeedKeys, accountRef: string): Promise<string | null>;
  /** The booked lines since `from` (a day). */
  transactions(keys: FeedKeys, accountRef: string, from: string): Promise<FeedLine[]>;
  /** The consent withdrawn at the provider. */
  revoke(keys: FeedKeys, requisitionRef: string): Promise<void>;
}

/**
 * Why a call failed, in our words. CONSENT: the bank no longer gives access (expired, withdrawn) — the connection ends.
 * KEYS: the keys are refused. LIMIT: too many calls for now (GoCardless allows a few readings a day). UNREACHABLE,
 * FAILED: anything else; tried again later.
 */
export class BankFeedError extends Error {
  constructor(readonly code: 'CONSENT' | 'KEYS' | 'LIMIT' | 'UNREACHABLE' | 'FAILED') {
    super(code);
  }
}

export type FeedFetch = (
  url: string,
  init: { method: 'GET' | 'POST' | 'DELETE'; headers: Record<string, string>; body?: string; signal: AbortSignal },
) => Promise<{ status: number; json(): Promise<unknown> }>;

const BASE = 'https://bankaccountdata.gocardless.com/api/v2';
const TIMEOUT_MS = 30_000;
const token = z.object({ access: z.string().min(1).max(4000), access_expires: z.number().int().optional() });
const created = z.object({ id: z.string().min(1).max(100), link: z.string().url().max(2000).optional() });
const requisition = z.object({ id: z.string(), status: z.string().max(10), accounts: z.array(z.string().max(100)).max(50).default([]) });
const details = z.object({ account: z.object({ iban: z.string().max(40).optional() }).optional() });
const line = z.object({
  transactionId: z.string().max(200).optional(),
  internalTransactionId: z.string().max(200).optional(),
  entryReference: z.string().max(200).optional(),
  bookingDate: z.string().max(10).optional(),
  valueDate: z.string().max(10).optional(),
  transactionAmount: z.object({ amount: z.string().max(30), currency: z.string().max(3) }),
  debtorName: z.string().max(500).optional(),
  creditorName: z.string().max(500).optional(),
  debtorAccount: z.object({ iban: z.string().max(40).optional() }).optional(),
  creditorAccount: z.object({ iban: z.string().max(40).optional() }).optional(),
  remittanceInformationUnstructured: z.string().max(2000).optional(),
  remittanceInformationUnstructuredArray: z.array(z.string().max(500)).max(20).optional(),
  additionalInformation: z.string().max(2000).optional(),
});
const transactions = z.object({ transactions: z.object({ booked: z.array(z.unknown()).max(20_000) }) });

const oneLine = (text: string, max: number) =>
  text
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, max);

/** A line of GoCardless in our words; null when it cannot be read (another currency, no day, no amount). */
export function feedLineOf(raw: unknown): FeedLine | null {
  const read = line.safeParse(raw);
  if (!read.success || read.data.transactionAmount.currency !== 'EUR') return null;
  const item = read.data;
  const amount = centsOf(item.transactionAmount.amount);
  const day = item.bookingDate ?? item.valueDate ?? '';
  if (amount === null || amount === 0 || !/^\d{4}-\d{2}-\d{2}$/u.test(day)) return null;
  const credit = amount > 0;
  const text = [item.remittanceInformationUnstructured, ...(item.remittanceInformationUnstructuredArray ?? []), item.additionalInformation]
    .filter((part): part is string => Boolean(part))
    .join(' ');
  const id =
    item.transactionId ??
    item.internalTransactionId ??
    createHash('sha256')
      .update([day, item.transactionAmount.amount, item.entryReference ?? '', text].join('\u001f'))
      .digest('hex')
      .slice(0, 40);
  const iban = (credit ? item.debtorAccount?.iban : item.creditorAccount?.iban)?.replace(/\s/gu, '').toUpperCase() ?? null;
  return {
    fingerprint: `GC:${id}`.slice(0, 200),
    bookedOn: day,
    amount,
    counterparty: oneLine((credit ? item.debtorName : item.creditorName) ?? '', 140),
    text: oneLine(text, 500),
    iban: iban && /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/u.test(iban) ? iban : null,
  };
}

/**
 * GoCardless Bank Account Data: a token from the two keys, an agreement (90 days of history, 90 days of access, read
 * only), a requisition whose `link` opens the page of the bank. Never redirected; nothing of an answer is logged.
 */
export class GoCardlessFeed implements BankFeed {
  private access: { value: string; until: number; keys: string } | null = null;

  constructor(
    private readonly http: FeedFetch,
    private readonly timeoutMs = TIMEOUT_MS,
  ) {}

  private async call(keys: FeedKeys | null, method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<unknown> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (keys) headers.authorization = `Bearer ${await this.token(keys)}`;
    let reply: Awaited<ReturnType<FeedFetch>>;
    try {
      reply = await this.http(`${BASE}${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new BankFeedError('UNREACHABLE');
    }
    const json = await reply.json().catch(() => null);
    if (reply.status >= 200 && reply.status < 300) return json;
    if (reply.status === 401) {
      this.access = null;
      throw new BankFeedError(keys ? 'CONSENT' : 'KEYS');
    }
    if (reply.status === 403 || reply.status === 409) throw new BankFeedError('CONSENT');
    if (reply.status === 429) throw new BankFeedError('LIMIT');
    throw new BankFeedError('FAILED');
  }

  private async token(keys: FeedKeys): Promise<string> {
    const fingerprint = createHash('sha256').update(`${keys.secretId}\u001f${keys.secretKey}`).digest('hex');
    if (this.access && this.access.keys === fingerprint && this.access.until > Date.now()) return this.access.value;
    let answer: unknown;
    try {
      answer = await this.call(null, 'POST', '/token/new/', { secret_id: keys.secretId, secret_key: keys.secretKey });
    } catch (error) {
      throw error instanceof BankFeedError && error.code === 'FAILED' ? new BankFeedError('KEYS') : error;
    }
    const read = token.safeParse(answer);
    if (!read.success) throw new BankFeedError('KEYS');
    // A minute of margin before the end announced (a day by default).
    this.access = { value: read.data.access, until: Date.now() + Math.max((read.data.access_expires ?? 3600) - 60, 60) * 1000, keys: fingerprint };
    return read.data.access;
  }

  async connect(keys: FeedKeys, input: { institution: string; redirect: string; reference: string; days: number }) {
    const agreement = created.safeParse(
      await this.call(keys, 'POST', '/agreements/enduser/', {
        institution_id: input.institution,
        max_historical_days: input.days,
        access_valid_for_days: input.days,
        access_scope: ['details', 'transactions'],
      }),
    );
    if (!agreement.success) throw new BankFeedError('FAILED');
    const made = created.safeParse(
      await this.call(keys, 'POST', '/requisitions/', {
        redirect: input.redirect,
        institution_id: input.institution,
        reference: input.reference,
        agreement: agreement.data.id,
        user_language: 'FR',
      }),
    );
    if (!made.success || !made.data.link?.startsWith('https://')) throw new BankFeedError('FAILED');
    return { requisitionRef: made.data.id, link: made.data.link };
  }

  async requisition(keys: FeedKeys, requisitionRef: string) {
    const read = requisition.safeParse(await this.call(keys, 'GET', `/requisitions/${encodeURIComponent(requisitionRef)}/`));
    if (!read.success) throw new BankFeedError('FAILED');
    // LN: linked. EX (expired), RJ (rejected), SU (suspended), GC/UA/GA/SA: under way, CR: created.
    const state: RequisitionState = read.data.status === 'LN' ? 'LINKED' : ['EX', 'RJ', 'SU'].includes(read.data.status) ? 'GONE' : 'WAITING';
    return { state, accounts: read.data.accounts };
  }

  async iban(keys: FeedKeys, accountRef: string) {
    const read = details.safeParse(await this.call(keys, 'GET', `/accounts/${encodeURIComponent(accountRef)}/details/`));
    const iban = read.success ? read.data.account?.iban?.replace(/\s/gu, '').toUpperCase() : undefined;
    return iban ?? null;
  }

  async transactions(keys: FeedKeys, accountRef: string, from: string) {
    const read = transactions.safeParse(
      await this.call(keys, 'GET', `/accounts/${encodeURIComponent(accountRef)}/transactions/?${new URLSearchParams({ date_from: from }).toString()}`),
    );
    if (!read.success) throw new BankFeedError('FAILED');
    return read.data.transactions.booked.map(feedLineOf).filter((item): item is FeedLine => item !== null);
  }

  async revoke(keys: FeedKeys, requisitionRef: string) {
    try {
      await this.call(keys, 'DELETE', `/requisitions/${encodeURIComponent(requisitionRef)}/`);
    } catch (error) {
      // Already gone at the provider: nothing more to withdraw.
      if (!(error instanceof BankFeedError && error.code === 'CONSENT')) throw error;
    }
  }
}

/**
 * Outside « Production » of Paramètres techniques › Banque, and in every test: no bank is reached. The consent is given at
 * once (the link goes back to the page), the account is the dedicated one, and the lines are those a test puts in `lines`.
 */
export class SimulatedBankFeed implements BankFeed {
  readonly lines: FeedLine[] = [];
  readonly revoked: string[] = [];
  /** Set by a test: the next readings fail as the provider would (consent withdrawn, provider down). */
  failure: BankFeedError['code'] | null = null;
  private count = 0;

  connect(_keys: FeedKeys, input: { redirect: string }) {
    this.count += 1;
    return Promise.resolve({ requisitionRef: `simulated-${this.count}`, link: input.redirect });
  }

  requisition() {
    return Promise.resolve({ state: 'LINKED' as const, accounts: ['simulated-account'] });
  }

  /** The dedicated account, whatever it is: `null` says « the one asked ». */
  iban() {
    return Promise.resolve(null);
  }

  transactions(_keys: FeedKeys, _accountRef: string, from: string) {
    if (this.failure) return Promise.reject(new BankFeedError(this.failure));
    return Promise.resolve(this.lines.filter((item) => item.bookedOn >= from));
  }

  revoke(_keys: FeedKeys, requisitionRef: string) {
    this.revoked.push(requisitionRef);
    return Promise.resolve();
  }
}
