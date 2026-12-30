import type { NewPayment } from '@legarec/contracts';
import type { Config } from '../../platform/config/config';
import { deriveKey, digest } from '../../platform/crypto/keyring';
import { ApiError } from '../../platform/errors/api-error';
import { databaseCode } from '../../platform/database/codes';
import type { Transaction } from '../../platform/database/database';
import { dayOf } from '../../platform/format';
import type { AppLogger } from '../../platform/logging/logger';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import type { Check, JobDefinition, Run } from '../../platform/queue/jobs';
import type { Ledgers } from '../payments/ledger';
import type { Vault } from '../vault/vault';
import { readBankMatching } from '../settings/services';
import { BankFeedError, type BankFeed, type FeedKeys, type FeedLine } from './bank-feed';
import { decide, groupInputs, type RuleInputRow } from './rules';

/**
 * Comptabilité (17/12/2026), the worker side: the commission drafts of each month, the dedicated account read through
 * the provider, the sure credits associated by the application, and those a colleague associated, applied in their name
 * through the same code as the page of the case (`Ledgers`). No call to a bank ever happens in a request.
 */
export interface AccountingParts {
  vault: Pick<Vault, 'open'>;
  /** « Production » of Paramètres techniques › Banque, read again each minute: GoCardless; otherwise simulated. */
  real: () => boolean;
  gocardless: BankFeed;
  simulated: BankFeed;
  ledgers: Pick<Ledgers, 'record' | 'change'>;
  /** Keyed digest of an IBAN (hex): an IBAN itself is never kept. */
  ibanDigest: (iban: string) => string;
  /** Where the bank sends the Director back, once the consent is given. */
  redirect: string;
  /** In the name of the application, without any author: the clock. */
  asWorker: Run;
  logger: AppLogger;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
/** The consent asked of the bank, in days: the 90 of DSP2, renewed by the Director. */
export const CONSENT_DAYS = 90;
/** GoCardless allows about four readings a day for an account: one every six hours. */
export const READ_EVERY_HOURS = 6;
/** Read again a little before the last reading: a line may be booked a few days after it happened. */
const OVERLAP_DAYS = 5;
/** « Synchroniser maintenant »: not again within half an hour (GoCardless allows a few readings a day). */
export const READ_NOW_AFTER_MINUTES = 30;

/** The keyed digest of an IBAN, as the worker computes it: two credits from one account are recognised, the IBAN never kept. */
export const ibanDigester = (config: Pick<Config, 'VAULT_MASTER_KEY'>) => {
  const key = deriveKey(Buffer.from(config.VAULT_MASTER_KEY, 'base64'), 'bank-counterparty');
  return (iban: string) => digest(key, iban.replace(/\s/gu, '').toUpperCase()).toString('hex');
};

/** The author still manages the accounting: the Director, or a holder of the administrative delegation. */
export const mayManageAccounting: Check = async (tx) => {
  const [row] = await tx.$queryRaw<{ may: boolean }[]>`SELECT coalesce(app.acts_as_director('ADMINISTRATIVE'), false) AS may`;
  return row?.may === true;
};

/** The last day of the month before `today` (Paris): what a draft covers. */
export function lastDayOfPreviousMonth(today: string): string {
  const first = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  return new Date(first.getTime() - 86_400_000).toISOString().slice(0, 10);
}
const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The two keys of GoCardless, read in the vault by the worker: without them, nothing is asked. */
async function keysOf(parts: AccountingParts): Promise<FeedKeys> {
  const rows = await parts.asWorker((tx) => tx.$queryRaw<{ name: string; id: string; value_cipher: Uint8Array }[]>`SELECT * FROM app.gocardless_keys()`);
  const value = (name: string) => {
    const row = rows.find((item) => item.name === name);
    return row ? parts.vault.open(row.id, row.value_cipher) : null;
  };
  const secretId = value('GOCARDLESS_SECRET_ID');
  const secretKey = value('GOCARDLESS_SECRET_KEY');
  if (!secretId || !secretKey) throw new GiveUp('NO_KEY');
  return { secretId, secretKey };
}
const feedOf = (parts: AccountingParts, provider: string) => (provider === 'GOCARDLESS' ? parts.gocardless : parts.simulated);
const keysFor = async (parts: AccountingParts, provider: string): Promise<FeedKeys> =>
  provider === 'GOCARDLESS' ? keysOf(parts) : { secretId: '', secretKey: '' };

const update = (tx: Transaction, connection: string, change: Record<string, unknown>) =>
  tx.$executeRaw`SELECT app.bank_connection_update(${connection}::uuid, ${JSON.stringify(change)}::jsonb)`;

/** The lines of the provider, as `app.bank_insert` takes them: the IBAN replaced by its digest. */
export const rowsOf = (lines: readonly FeedLine[], ibanDigest: (iban: string) => string) =>
  lines.map((line) => ({
    fingerprint: line.fingerprint,
    bookedOn: line.bookedOn,
    amount: line.amount,
    counterparty: line.counterparty,
    text: line.text,
    key: line.iban ? ibanDigest(line.iban) : null,
  }));

/** Why an association could not be applied, as the page says it. */
function reasonOf(error: unknown): string {
  if (error instanceof ApiError) return error.status === 403 || error.status === 404 ? 'NOT_ALLOWED' : 'CHANGED';
  const code = databaseCode(error);
  if (code === '42501') return 'NOT_ALLOWED';
  if (code === 'LG409' || code === '40001') return 'CHANGED';
  if (code === '22023' || code === 'LG422') return 'CHANGED';
  throw error;
}

interface Pending {
  caseId: string;
  paymentId: string | null;
  mode: 'RECONCILE' | 'RECORD';
  amount: number;
  bookedOn: string;
  label: string;
  version: number;
  paymentVersion: number | null;
}

export const accountingJobs = (parts: AccountingParts): Record<string, JobDefinition> => ({
  /**
   * « Connecter la banque »: the consent asked of the provider, its link written on the connection for the Director. Once:
   * asked again, the provider would open a second request.
   */
  'bank-connect': {
    from: ['STAFF'],
    repeatable: false,
    run: async ({ payload, authorize }) => {
      const connectionId = String(payload.connection);
      if (!UUID.test(connectionId)) throw new GiveUp('UNKNOWN_CONNECTION');
      const asApplication = await authorize(mayManageAccounting);
      const [connection] = await asApplication(
        (tx) =>
          tx.$queryRaw<{ id: string; provider: string; institution: string; status: string; requisition_ref: string | null }[]>`
          SELECT id, provider, institution, status, requisition_ref FROM app.bank_connections_to_follow() WHERE id = ${connectionId}::uuid`,
      );
      if (connection?.status !== 'PENDING' || connection.requisition_ref) throw new GiveUp('NOTHING_TO_CONNECT');
      if (connection.provider === 'GOCARDLESS' && !parts.real()) {
        await asApplication((tx) => update(tx, connectionId, { status: 'FAILED', failure: 'BANK_FEED_OFF' }));
        throw new GiveUp('BANK_FEED_OFF');
      }
      try {
        const keys = await keysFor(parts, connection.provider);
        const made = await feedOf(parts, connection.provider).connect(keys, {
          institution: connection.institution,
          redirect: parts.redirect,
          reference: connectionId,
          days: CONSENT_DAYS,
        });
        await asApplication((tx) => update(tx, connectionId, { requisitionRef: made.requisitionRef, link: made.link, failure: null }));
      } catch (error) {
        const code = error instanceof BankFeedError ? `BANK_${error.code}` : error instanceof GiveUp ? error.code : null;
        if (!code) throw error;
        await asApplication((tx) => update(tx, connectionId, { status: 'FAILED', failure: code }));
        throw new GiveUp(code);
      }
    },
  },
  /**
   * « Synchroniser maintenant » (18/12/2026): the account read at once, outside the six hours, by the same code as the clock;
   * the author still manages the accounting. Repeatable: reading twice adds nothing (each line once).
   */
  'bank-read-now': {
    from: ['STAFF'],
    repeatable: true,
    run: async ({ authorize }) => {
      await authorize(mayManageAccounting);
      const done = await syncBank(parts, new Date(), { now: true });
      if (done.added || done.matched || done.applied) parts.logger.info(done, 'bank synchronised');
    },
  },
  /**
   * « Associer », a minute later (« Annuler » until then): the payment of the case reconciled, or a transfer recorded and
   * reconciled, in the name of who associated, through the same code as « Rapprocher (virement) » of the case: the receipt
   * follows. Once: a second run would record a second transfer.
   */
  'bank-apply': {
    from: ['STAFF'],
    repeatable: false,
    run: async ({ payload, asAuthor }) => {
      const transactionId = String(payload.transaction);
      if (!UUID.test(transactionId)) throw new GiveUp('UNKNOWN_TRANSACTION');
      try {
        await asAuthor(async (tx) => {
          const [row] = await tx.$queryRaw<{ pending: Pending | null }[]>`SELECT app.bank_pending(${transactionId}::uuid) AS pending`;
          const pending = row?.pending;
          // Cancelled meanwhile, or already applied.
          if (!pending) return;
          let paymentId: string;
          if (pending.mode === 'RECONCILE') {
            if (!pending.paymentId || pending.paymentVersion === null) throw new ApiError(409, 'CHANGED');
            await parts.ledgers.change(pending.caseId, pending.paymentId, 'RECONCILED', '', pending.paymentVersion);
            paymentId = pending.paymentId;
          } else {
            const transfer: NewPayment = {
              method: 'TRANSFER',
              amount: pending.amount,
              receivedOn: pending.bookedOn,
              label: pending.label,
              reconciled: true,
              collectedBy: 'FIRM',
            };
            paymentId = await parts.ledgers.record(pending.caseId, transfer, dayOf(new Date()));
          }
          await tx.$executeRaw`SELECT app.bank_applied(${transactionId}::uuid, ${paymentId}::uuid, ${pending.version}::integer)`;
        });
      } catch (error) {
        if (error instanceof GiveUp) throw error;
        const reason = reasonOf(error);
        await parts.asWorker((tx) => tx.$executeRaw`SELECT app.bank_not_applied(${transactionId}::uuid, ${reason})`);
        throw new GiveUp(reason);
      }
    },
  },
});

/** The drafts of commission of the month before: each day, so that a day missed is caught up. Returns the lines added. */
export async function prepareCommissions(asWorker: Run, now = new Date()): Promise<number> {
  const until = lastDayOfPreviousMonth(dayOf(now));
  const [row] = await asWorker((tx) => tx.$queryRaw<{ added: number }[]>`SELECT app.prepare_commissions(${until}::date) AS added`);
  return row?.added ?? 0;
}

interface Followed {
  id: string;
  provider: string;
  status: string;
  requisition_ref: string | null;
  account_ref: string | null;
  consent_until: Date | null;
  last_synced_at: Date | null;
  created_at: Date;
}

/**
 * Every five minutes: the connections followed at the provider (consent given, account read every six hours, consent
 * expired, consent withdrawn after « Déconnecter »), then the sure credits associated, and those whose ten minutes are
 * over applied. A provider that fails stops nothing else: it is tried again at the next turn.
 */
export async function syncBank(
  parts: AccountingParts,
  now = new Date(),
  options: { now?: boolean } = {},
): Promise<{ added: number; matched: number; applied: number }> {
  let added = 0;
  const today = dayOf(now);
  const followed = await parts.asWorker((tx) => tx.$queryRaw<Followed[]>`SELECT * FROM app.bank_connections_to_follow()`);
  for (const connection of followed) {
    try {
      added += await follow(parts, connection, today, now, options.now === true);
    } catch (error) {
      if (!(error instanceof BankFeedError || error instanceof GiveUp || error instanceof TryLater)) throw error;
      const code = error instanceof BankFeedError ? `BANK_${error.code}` : error.code;
      // A constant message and a code: never a line, a name nor an IBAN.
      parts.logger.warn({ kind: 'bank', code }, 'bank feed not read');
      // The consent is no longer given: the connection ends, the Director connects again.
      const ended = error instanceof BankFeedError && error.code === 'CONSENT' && connection.status === 'ACTIVE';
      // The Directors are told once, until a reading succeeds again (`app.tell_bank_failure`), by notification and e-mail.
      await parts.asWorker((tx) => tx.$queryRaw`SELECT app.tell_bank_failure(${connection.id}::uuid, ${code}) AS told`);
      await parts.asWorker((tx) => update(tx, connection.id, ended ? { status: 'EXPIRED', failure: code } : { failure: code }));
    }
  }
  const [matched] = await parts.asWorker((tx) => tx.$queryRaw<{ count: number }[]>`SELECT app.bank_auto_match() AS count`);
  const ruled = await pointByRules(parts);
  const [applied] = await parts.asWorker((tx) => tx.$queryRaw<{ count: number }[]>`SELECT app.bank_apply_auto() AS count`);
  return { added, matched: (matched?.count ?? 0) + ruled, applied: applied?.count ?? 0 };
}

/**
 * « Pointage des virements » in « Automatique » (18/12/2026): each credit never tried, through the rules (`rules.ts`); a
 * sure one (one invoice only) whose transfer « À rapprocher » waits on the case is associated by the application and
 * reconciled ten minutes later, as `app.bank_auto_match`. Anything else is left to the proposals of the page. Returns how
 * many were associated.
 */
export async function pointByRules(parts: Pick<AccountingParts, 'asWorker'>): Promise<number> {
  const setup = await parts.asWorker((tx) => readBankMatching(tx));
  if (setup.mode !== 'AUTO') return 0;
  const [taken] = await parts.asWorker((tx) => tx.$queryRaw<{ ids: string[] }[]>`SELECT app.bank_rules_to_try() AS ids`);
  const ids = taken?.ids ?? [];
  if (!ids.length) return 0;
  const rows = await parts.asWorker((tx) => tx.$queryRaw<RuleInputRow[]>`SELECT * FROM app.bank_rule_inputs(${ids}::uuid[])`);
  let pointed = 0;
  for (const { credit, invoices } of groupInputs(rows).values()) {
    const decision = decide(credit, invoices, setup.tolerance);
    if (decision.kind !== 'AUTO' || !decision.announced) continue;
    const [row] = await parts.asWorker(
      (tx) =>
        tx.$queryRaw<
          { done: boolean }[]
        >`SELECT app.bank_rule_match(${credit.id}::uuid, ${decision.caseId}::uuid, ${decision.invoiceIds}::uuid[], ${decision.rule}) AS done`,
    );
    if (row?.done === true) pointed += 1;
  }
  return pointed;
}

async function follow(parts: AccountingParts, connection: Followed, today: string, now: Date, readNow = false): Promise<number> {
  const feed = feedOf(parts, connection.provider);
  // « Déconnecter »: the consent withdrawn at the provider, then forgotten here.
  if (connection.status === 'REVOKED') {
    if (connection.requisition_ref && (connection.provider !== 'GOCARDLESS' || parts.real()))
      await feed.revoke(await keysFor(parts, connection.provider), connection.requisition_ref);
    await parts.asWorker((tx) => update(tx, connection.id, { forgotten: true }));
    return 0;
  }
  if (connection.provider === 'GOCARDLESS' && !parts.real()) return 0;
  // The link is asked by the task of the Director (`bank-connect`).
  if (!connection.requisition_ref) return 0;
  const keys = await keysFor(parts, connection.provider);
  if (connection.status === 'PENDING') {
    const state = await feed.requisition(keys, connection.requisition_ref);
    if (state.state === 'GONE') {
      await parts.asWorker((tx) => update(tx, connection.id, { status: 'FAILED', failure: 'BANK_REFUSED', link: null }));
      return 0;
    }
    if (state.state === 'WAITING') return 0;
    // Only the dedicated account is read: another account of the consent is never.
    const dedicated = await parts.asWorker(async (tx) => (await tx.$queryRaw<{ iban: string | null }[]>`SELECT app.dedicated_iban() AS iban`)[0]?.iban ?? null);
    let account: string | null = null;
    for (const candidate of state.accounts) {
      const iban = await feed.iban(keys, candidate);
      // The simulated provider says nothing of its account: it is the dedicated one.
      if (iban === null ? connection.provider !== 'GOCARDLESS' : iban === dedicated) {
        account = candidate;
        break;
      }
    }
    if (!account) {
      await parts.asWorker((tx) => update(tx, connection.id, { status: 'FAILED', failure: 'BANK_NO_DEDICATED_ACCOUNT', link: null }));
      return 0;
    }
    await parts.asWorker((tx) =>
      update(tx, connection.id, { status: 'ACTIVE', accountRef: account, link: null, consentUntil: addDays(today, CONSENT_DAYS), failure: null }),
    );
    connection.status = 'ACTIVE';
    connection.account_ref = account;
    connection.consent_until = new Date(`${addDays(today, CONSENT_DAYS)}T00:00:00Z`);
  }
  if (connection.status !== 'ACTIVE' || !connection.account_ref) return 0;
  const until = connection.consent_until ? connection.consent_until.toISOString().slice(0, 10) : null;
  if (until && until < today) {
    // To give again: the Directors are told (the notice ten days before may have been missed).
    await parts.asWorker((tx) => tx.$queryRaw`SELECT app.tell_bank_failure(${connection.id}::uuid, 'BANK_CONSENT') AS told`);
    await parts.asWorker((tx) => update(tx, connection.id, { status: 'EXPIRED', failure: null }));
    return 0;
  }
  // Ten days before its end, the Directors are told once: they renew the consent.
  await parts.asWorker((tx) => tx.$queryRaw`SELECT app.tell_bank_consent(${connection.id}::uuid) AS told`);
  const wait = readNow ? READ_NOW_AFTER_MINUTES * 60_000 : READ_EVERY_HOURS * 3_600_000;
  if (connection.last_synced_at && now.getTime() - connection.last_synced_at.getTime() < wait) return 0;
  const from = connection.last_synced_at ? addDays(dayOf(connection.last_synced_at), -OVERLAP_DAYS) : addDays(today, -CONSENT_DAYS);
  const lines = await feed.transactions(keys, connection.account_ref, from);
  const rows = rowsOf(lines, parts.ibanDigest);
  let added = 0;
  for (let start = 0; start < rows.length; start += 5000) {
    const slice = rows.slice(start, start + 5000);
    const [row] = await parts.asWorker(
      (tx) => tx.$queryRaw<{ added: number }[]>`SELECT app.bank_insert(${connection.id}::uuid, NULL::uuid, ${JSON.stringify(slice)}::jsonb) AS added`,
    );
    added += row?.added ?? 0;
  }
  await parts.asWorker((tx) => update(tx, connection.id, { synced: true, failure: null }));
  return added;
}
