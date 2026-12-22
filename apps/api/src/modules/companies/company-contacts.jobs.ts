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
export const SEARCH_MINUTES = 60;
/** Read a few times in a row, then later: this queue has other work. */
const READINGS = 4;
/** Kept that long, then read again when somebody opens the tab: a reading counts in the subscription. */
export const CONTACTS_DAYS = 30;

const failureOf = (error: unknown) =>
  error instanceof ProviderRefused || (error instanceof Error && /^PROVIDER_[A-Z_]+$/u.test(error.message)) ? (error as Error).message : 'PROVIDER_FAILED';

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
        key: (await tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.societe_contacts_key()`)[0],
      }));
      if (!siren || !SIREN.test(siren)) throw new GiveUp('NOTHING_TO_CHECK');
      if (!key?.id || !key.value_cipher) throw new GiveUp('NO_KEY');
      let read: PublishedContacts | null;
      try {
        read = await directory.contacts(siren, vault.open(key.id, key.value_cipher));
      } catch (error) {
        const errorType = failureOf(error);
        logger.warn({ kind: 'company-contacts', errorType }, 'contacts not read');
        throw errorType === 'PROVIDER_REFUSED' ? new GiveUp(errorType) : new TryLater(errorType);
      }
      await asApplication(async (tx) => {
        // Anonymized or corrected meanwhile: nothing is left behind.
        if ((await tx.debtor.count({ where: { siren, kind: 'COMPANY', anonymizedAt: null } })) === 0) return;
        const facts = { checkedAt: new Date(), emails: read?.emails ?? [], phones: read?.phones ?? [] };
        await tx.companyContact.upsert({ where: { siren }, create: { siren, ...facts }, update: facts, select: { siren: true } });
      });
    },
  },
  /**
   * « Chercher le numéro par SIRET » (22/12/2026): the SIRET alone leaves, once. The number of the search is kept before
   * anything is read, so that another run reads the same one instead of asking, and paying, for a second.
   */
  'company-contacts-search': {
    from: ['STAFF'],
    repeatable: true,
    run: async ({ payload, authorize }) => {
      const id = String(payload.case);
      if (!UUID.test(id)) throw new GiveUp('NOTHING_TO_CHECK');
      const asApplication = await authorize(mayActOn(id));
      const { found, key } = await asApplication(async (tx) => ({
        found: await tx.case.findFirst({
          where: { id, anonymizedAt: null, debtor: { kind: 'COMPANY', anonymizedAt: null } },
          select: { debtorSiret: true },
        }),
        key: (await tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.societe_contacts_key()`)[0],
      }));
      const siret = found?.debtorSiret;
      if (!siret || !SIRET.test(siret)) throw new GiveUp('NOTHING_TO_CHECK');
      if (!key?.id || !key.value_cipher) throw new GiveUp('NO_KEY');
      const secret = vault.open(key.id, key.value_cipher);
      const recent = new Date(Date.now() - CONTACTS_DAYS * 86_400_000);
      let row = await asApplication((tx) => tx.companyContactSearch.findFirst({ where: { siret, askedAt: { gt: recent } } }));
      if (row?.outcome === 'READ') return;
      const keep = (facts: { askedAt?: Date; request?: number | null; outcome?: string | null; emails?: string[]; phones?: string[] }) =>
        asApplication((tx) => tx.companyContactSearch.upsert({ where: { siret }, create: { siret, ...facts }, update: facts }));
      const failed = async (error: unknown): Promise<never> => {
        const errorType = failureOf(error);
        logger.warn({ kind: 'company-contacts-search', errorType }, 'contacts not found');
        if (!(error instanceof ProviderRefused) || errorType === 'PROVIDER_BUSY') throw new TryLater(errorType);
        await keep({ outcome: 'FAILED' });
        throw new GiveUp(errorType);
      };
      if (!row || row.outcome === 'FAILED') {
        row = await keep({ askedAt: new Date(), request: null, outcome: null, emails: [], phones: [] });
      } else if (row.askedAt.getTime() < Date.now() - SEARCH_MINUTES * 60_000) {
        await keep({ outcome: 'FAILED' });
        throw new GiveUp('PROVIDER_SEARCH_FAILED');
      }
      let request = row.request;
      if (request === null) {
        request = await directory.search(siret, secret).catch(failed);
        await keep({ request });
      }
      for (let reading = 0; reading < READINGS; reading += 1) {
        if (reading > 0) await new Promise((resolve) => setTimeout(resolve, pauseMs));
        const read = await directory.found(request, siret, secret).catch(failed);
        if (!read) continue;
        await keep({ outcome: 'READ', emails: read.emails, phones: read.phones });
        return;
      }
      throw new TryLater('PROVIDER_BUSY');
    },
  },
});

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
