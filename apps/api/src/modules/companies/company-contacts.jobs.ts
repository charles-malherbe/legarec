import type { ContactDirectory, PublishedContacts } from '../../companies/societe-contacts';
import { ProviderRefused } from '../../emails/resend';
import type { AppLogger } from '../../platform/logging/logger';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import type { JobDefinition, Run } from '../../platform/queue/jobs';
import type { Vault } from '../vault/vault';

export interface CompanyContactParts {
  directory: ContactDirectory;
  vault: Vault;
  logger: AppLogger;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const SIREN = /^\d{9}$/u;
/** Kept that long, then read again when somebody opens the tab: a reading counts in the subscription. */
export const CONTACTS_DAYS = 30;

const failureOf = (error: unknown) =>
  error instanceof ProviderRefused || (error instanceof Error && /^PROVIDER_[A-Z_]+$/u.test(error.message)) ? (error as Error).message : 'PROVIDER_FAILED';

/**
 * The contacts a company publishes, read when a colleague opens the tab « Contacts » of its case (22/12/2026): its SIREN
 * alone leaves. Kept as proposals: nothing is added to the case.
 */
export const companyContactJobs = ({ directory, vault, logger }: CompanyContactParts): Record<string, JobDefinition> => ({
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
});

/** Too old, or of a company that is no longer a debtor: removed. */
export const purgeCompanyContacts = (run: Run): Promise<number> =>
  run(
    (tx) => tx.$executeRaw`
      DELETE FROM company_contacts r
      WHERE r.checked_at < now() - make_interval(days => ${CONTACTS_DAYS})
        OR NOT EXISTS (SELECT 1 FROM debtors d WHERE d.siren = r.siren AND d.kind = 'COMPANY' AND d.anonymized_at IS NULL)`,
  );
