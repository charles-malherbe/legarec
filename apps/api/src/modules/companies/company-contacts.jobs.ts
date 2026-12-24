import type { ContactDirectory, PublishedContacts } from '../../companies/societe-contacts';
import { ProviderRefused } from '../../emails/resend';
import type { AppLogger } from '../../platform/logging/logger';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import { mayActOn, type JobDefinition, type Run } from '../../platform/queue/jobs';
import type { Vault } from '../vault/vault';

export interface CompanyContactParts {
  directory: ContactDirectory;
  vault: Vault;
  logger: AppLogger;
  /** Between two readings of a search that runs. */
  pauseMs?: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const SIREN = /^\d{9}$/u;
const SIRET = /^\d{14}$/u;
/** A search still running after that is given up: the screen says it failed. */
const SEARCH_HOURS = 24;
/** A search the provider never took: possible again after that. */
const START_MINUTES = 15;
/** Read a few times in a row, then every two minutes (`followContactSearches`): this queue has other work. */
const READINGS = 4;
/** Read at once in one sweep: two seconds each, at the pace of the provider. */
const FOLLOWED = 15;
/** Kept that long, then read again when somebody opens the tab: a reading counts in the subscription. */
export const CONTACTS_DAYS = 30;

const failureOf = (error: unknown) =>
  error instanceof ProviderRefused || (error instanceof Error && /^PROVIDER_[A-Z_]+$/u.test(error.message)) ? (error as Error).message : 'PROVIDER_FAILED';

/** Why a search failed, for the screen. */
const REASONS: Record<string, string> = { PROVIDER_KEY_REFUSED: 'KEY', PROVIDER_SUBSCRIPTION_ENDED: 'SUBSCRIPTION', PROVIDER_QUOTA_REACHED: 'QUOTA' };
/** Refused for good; a provider too busy is asked again. */
const isFinal = (error: unknown) => error instanceof ProviderRefused && error.code !== 'PROVIDER_BUSY';

type Tx = Parameters<Parameters<Run>[0]>[0];
const keyOf = async (tx: Tx) => {
  const [key] = await tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.societe_contacts_key()`;
  return key?.id && key.value_cipher ? { id: key.id, cipher: key.value_cipher } : null;
};
/** What the provider publishes for a company; nothing is left behind when it was anonymized or corrected meanwhile. */
const keepPublished = (tx: Tx, siren: string, read: PublishedContacts | null) =>
  tx.debtor.count({ where: { siren, kind: 'COMPANY', anonymizedAt: null } }).then(async (held) => {
    if (held === 0) return;
    const facts = { checkedAt: new Date(), emails: read?.emails ?? [], phones: read?.phones ?? [] };
    await tx.companyContact.upsert({ where: { siren }, create: { siren, ...facts }, update: facts, select: { siren: true } });
  });

/** A search that has ended. When it brings nothing by itself, what it added to the page of the company is read once. */
async function finish({ directory, logger }: CompanyContactParts, run: Run, siret: string, found: PublishedContacts, secret: string): Promise<void> {
  const siren = siret.slice(0, 9);
  if (found.emails.length + found.phones.length === 0) {
    try {
      const published = await directory.contacts(siren, secret);
      await run((tx) => keepPublished(tx, siren, published));
    } catch (error) {
      logger.warn({ kind: 'company-contacts-search', errorType: failureOf(error) }, 'contacts not read');
    }
  }
  await run((tx) => tx.companyContactSearch.updateMany({ where: { siret }, data: { outcome: 'READ', failure: null, ...found } }));
}

/**
 * The contacts a company publishes, read when a colleague opens the tab « Contacts » of its case (22/12/2026): its SIREN
 * alone leaves. Kept as proposals: nothing is added to the case.
 */
export const companyContactJobs = ({ directory, vault, logger, pauseMs = 5_000 }: CompanyContactParts): Record<string, JobDefinition> => ({
  'company-contacts': {
    from: ['STAFF'],
    // Read again, the provider answers the same, and the line is replaced: nothing reaches anyone.
    repeatable: true,
    run: async ({ payload, authorize }) => {
      const id = String(payload.debtor);
      if (!UUID.test(id)) throw new GiveUp('NOTHING_TO_CHECK');
      // Whoever asked still reads a case of this debtor.
      const asApplication = await authorize(async (tx) => (await tx.case.count({ where: { debtorId: id } })) > 0);
      const { siren, key } = await asApplication(async (tx) => ({
        siren: (await tx.debtor.findFirst({ where: { id, kind: 'COMPANY', anonymizedAt: null }, select: { siren: true } }))?.siren,
        key: await keyOf(tx),
      }));
      if (!siren || !SIREN.test(siren)) throw new GiveUp('NOTHING_TO_CHECK');
      if (!key) throw new GiveUp('NO_KEY');
      let read: PublishedContacts | null;
      try {
        read = await directory.contacts(siren, vault.open(key.id, key.cipher));
      } catch (error) {
        const errorType = failureOf(error);
        logger.warn({ kind: 'company-contacts', errorType }, 'contacts not read');
        throw isFinal(error) ? new GiveUp(errorType) : new TryLater(errorType);
      }
      await asApplication((tx) => keepPublished(tx, siren, read));
    },
  },
  /**
   * The search by SIRET (22/12/2026): the SIRET alone leaves, once. The number of the search is kept before
   * anything is read, so that another run reads the same one instead of asking, and paying, for a second.
   */
  'company-contacts-search': {
    from: ['STAFF'],
    repeatable: true,
    run: async ({ taskId, payload, authorize }) => {
      const id = String(payload.case);
      if (!UUID.test(id)) throw new GiveUp('NOTHING_TO_CHECK');
      const asApplication = await authorize(mayActOn(id));
      const { found, key } = await asApplication(async (tx) => ({
        found: await tx.case.findFirst({
          where: { id, anonymizedAt: null, debtor: { kind: 'COMPANY', anonymizedAt: null } },
          select: { debtorSiret: true },
        }),
        key: await keyOf(tx),
      }));
      const siret = found?.debtorSiret;
      if (!siret || !SIRET.test(siret)) throw new GiveUp('NOTHING_TO_CHECK');
      if (!key) throw new GiveUp('NO_KEY');
      const secret = vault.open(key.id, key.cipher);
      const recent = new Date(Date.now() - CONTACTS_DAYS * 86_400_000);
      let row = await asApplication((tx) => tx.companyContactSearch.findFirst({ where: { siret, askedAt: { gt: recent } } }));
      if (row?.outcome === 'READ') return;
      const keep = (facts: {
        askedAt?: Date;
        request?: number | null;
        outcome?: string | null;
        failure?: string | null;
        emails?: string[];
        phones?: string[];
      }) => asApplication((tx) => tx.companyContactSearch.upsert({ where: { siret }, create: { siret, ...facts }, update: facts }));
      const failed = async (error: unknown): Promise<never> => {
        const errorType = failureOf(error);
        logger.warn({ kind: 'company-contacts-search', errorType }, 'contacts not found');
        if (!isFinal(error)) throw new TryLater(errorType);
        await keep({ outcome: 'FAILED', failure: REASONS[errorType] ?? 'PROVIDER' });
        throw new GiveUp(errorType);
      };
      // Given up since this task was asked: another one starts by a click only, each counts.
      if (row?.outcome === 'FAILED' && row.askedAt.getTime() >= askedAtOf(taskId)) throw new GiveUp('PROVIDER_SEARCH_FAILED');
      if (!row || row.outcome === 'FAILED') row = await keep({ askedAt: new Date(), request: null, outcome: null, failure: null, emails: [], phones: [] });
      let request = row.request;
      if (request === null) {
        request = await directory.search(siret, secret).catch(failed);
        await keep({ request });
      }
      for (let reading = 0; reading < READINGS; reading += 1) {
        if (reading > 0) await new Promise((resolve) => setTimeout(resolve, pauseMs));
        const read = await directory.found(request, siret, secret).catch(failed);
        if (read) return finish({ directory, vault, logger }, asApplication, siret, read, secret);
      }
      // Still at work: `followContactSearches` reads it from now on.
    },
  },
});

/** When a task was asked: its number is a UUID of version 7, that begins with the time in milliseconds. */
const askedAtOf = (taskId: string) => Number.parseInt(taskId.replaceAll('-', '').slice(0, 12), 16);

/**
 * The searches under way (24/12/2026), read every two minutes until they end: reading one is never counted. Given up after
 * a day, or when the provider never took them. The number of those that ended.
 */
export async function followContactSearches(parts: CompanyContactParts, run: Run): Promise<number> {
  const { directory, vault, logger } = parts;
  await run((tx) =>
    tx.companyContactSearch.updateMany({
      where: { outcome: null, request: null, askedAt: { lt: new Date(Date.now() - START_MINUTES * 60_000) } },
      data: { outcome: 'FAILED', failure: 'PROVIDER' },
    }),
  );
  const { rows, key } = await run(async (tx) => ({
    rows: await tx.companyContactSearch.findMany({ where: { outcome: null, request: { not: null } }, orderBy: { askedAt: 'desc' }, take: FOLLOWED }),
    key: await keyOf(tx),
  }));
  if (rows.length === 0 || !key) return 0;
  const secret = vault.open(key.id, key.cipher);
  let ended = 0;
  for (const { siret, request, askedAt } of rows) {
    let failure = askedAt.getTime() < Date.now() - SEARCH_HOURS * 3_600_000 ? 'SLOW' : null;
    try {
      const read = await directory.found(request!, siret, secret);
      if (read) {
        await finish(parts, run, siret, read, secret);
        ended += 1;
        continue;
      }
    } catch (error) {
      const errorType = failureOf(error);
      logger.warn({ kind: 'company-contacts-search', errorType }, 'contacts not found');
      if (isFinal(error)) failure = REASONS[errorType] ?? 'PROVIDER';
    }
    if (!failure) continue;
    const reason = failure;
    await run((tx) => tx.companyContactSearch.updateMany({ where: { siret, outcome: null }, data: { outcome: 'FAILED', failure: reason } }));
    ended += 1;
  }
  return ended;
}

/** Too old, or of a company that is no longer a debtor: removed. */
export const purgeCompanyContacts = (run: Run): Promise<number> =>
  run(async (tx) => {
    await tx.$executeRaw`
      DELETE FROM company_contact_searches r
      WHERE r.asked_at < now() - make_interval(days => ${CONTACTS_DAYS})
        OR NOT EXISTS (
          SELECT 1 FROM cases c JOIN debtors d ON d.id = c.debtor_id
          WHERE c.debtor_siret = r.siret AND c.anonymized_at IS NULL AND d.kind = 'COMPANY' AND d.anonymized_at IS NULL)`;
    return tx.$executeRaw`
      DELETE FROM company_contacts r
      WHERE r.checked_at < now() - make_interval(days => ${CONTACTS_DAYS})
        OR NOT EXISTS (SELECT 1 FROM debtors d WHERE d.siren = r.siren AND d.kind = 'COMPANY' AND d.anonymized_at IS NULL)`;
  });
