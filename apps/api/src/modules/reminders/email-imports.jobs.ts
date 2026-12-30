import { ProviderRefused } from '../../emails/resend';
import type { SentList, SentPage } from '../../emails/resend-list';
import type { Transaction } from '../../platform/database/database';
import { startOfDay } from '../../platform/format';
import type { AppLogger } from '../../platform/logging/logger';
import { GiveUp } from '../../platform/queue/errors';
import type { Check, JobDefinition } from '../../platform/queue/jobs';
import type { Vault } from '../vault/vault';

export interface EmailImportParts {
  vault: Vault;
  /** The account itself, in production. Reading what was sent sends nothing. */
  resend: SentList;
  /** Outside production: e-mails made up. */
  simulated: SentList;
  production: boolean;
  logger: AppLogger;
}

/** Pages one import reads at most: 50 000 e-mails. */
const MAX_PAGES = 500;
const DAY = /^\d{4}-\d{2}-\d{2}$/u;
type Follow = { status: 'RUNNING' } | { status: 'DONE' } | { status: 'FAILED'; failure: string };

/** The Director, the manager, the Developer for the Director: as PostgreSQL knows the author now. */
const importsEmails: Check = async (tx) => {
  const [row] = await tx.$queryRaw<{ may: boolean | null }[]>`
    SELECT app.staff_role() IN ('DIRECTOR', 'COLLECTION_MANAGER') OR app.reads_as_delegate(NULL) AS may`;
  return row?.may === true;
};
async function resendKey(tx: Transaction, vault: Vault): Promise<string | null> {
  const [stored] = await tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.service_key('RESEND_API_KEY')`;
  return stored?.id && stored.value_cipher ? vault.open(stored.id, stored.value_cipher) : null;
}
const codeOf = (error: unknown) =>
  error instanceof ProviderRefused || (error instanceof Error && /^PROVIDER_[A-Z_]+$/u.test(error.message)) ? (error as Error).message : 'PROVIDER_FAILED';

/**
 * « Importer depuis Resend » (request of the user, 30/12/2026): the e-mails sent by the account from the day asked, the most
 * recent first, a page at a time, in the name of who asked. `app.add_email_import` decides what becomes of each. Run again,
 * it adds nothing twice. Counts only in the journal: neither an address nor a subject.
 */
export function emailImportJobs(parts: EmailImportParts): Record<string, JobDefinition> {
  return {
    'import-emails': {
      from: ['STAFF'],
      repeatable: false,
      run: async ({ payload, asAuthor, authorize }) => {
        const { since, run } = payload;
        if (typeof run !== 'string') throw new GiveUp('NO_IDENTIFIER');
        const counts = { READ: 0, ADDED: 0, KNOWN: 0, SEVERAL: 0, NONE: 0 };
        const follow = (state: Follow) =>
          asAuthor(
            (tx) => tx.$executeRaw`
              UPDATE email_import_runs SET status = ${state.status}::letter_import_run_status,
                failure = ${state.status === 'FAILED' ? state.failure : null}, read_count = ${counts.READ}, added_count = ${counts.ADDED},
                known_count = ${counts.KNOWN}, several_count = ${counts.SEVERAL}, finished_at = CASE WHEN ${state.status !== 'RUNNING'} THEN now() END
              WHERE id = ${run}::uuid AND status IN ('ASKED', 'RUNNING')`,
          );
        try {
          if (typeof since !== 'string' || !DAY.test(since)) throw new GiveUp('NO_DAY');
          const asApplication = await authorize(importsEmails);
          await follow({ status: 'RUNNING' });
          const key = parts.production ? await asApplication((tx) => resendKey(tx, parts.vault)) : '';
          if (key === null) throw new GiveUp('NO_PROVIDER_KEY');
          const source = parts.production ? parts.resend : parts.simulated;
          const from = startOfDay(since);
          let after: string | null = null;
          for (let page = 0; page < MAX_PAGES; page += 1) {
            let read: SentPage;
            try {
              read = await source.list(key, after);
            } catch (error) {
              // What was added stays: asked again, the import adds the rest.
              throw new GiveUp(codeOf(error));
            }
            const wanted = read.emails.filter((email) => email.sentAt >= from);
            if (wanted.length) {
              const outcomes = await asAuthor(async (tx) => {
                const done: ('ADDED' | 'KNOWN' | 'SEVERAL' | 'NONE')[] = [];
                for (const email of wanted) {
                  if (!email.to) {
                    done.push('NONE');
                    continue;
                  }
                  const [row] = await tx.$queryRaw<{ outcome: (typeof done)[number] }[]>`
                    SELECT app.add_email_import(${email.ref}, ${email.to}, ${email.sentAt}::timestamptz, ${email.subject}, ${email.state}, ${!parts.production}) AS outcome`;
                  done.push(row!.outcome);
                }
                return done;
              });
              counts.READ += outcomes.length;
              for (const outcome of outcomes) counts[outcome] += 1;
            }
            await follow({ status: 'RUNNING' });
            if (!read.next || read.next === after || (read.oldest && read.oldest < from)) break;
            after = read.next;
            if (page === MAX_PAGES - 1) parts.logger.warn({ kind: 'email-import', count: MAX_PAGES }, 'e-mail import stopped at its last page');
          }
          await follow({ status: 'DONE' });
          parts.logger.info({ kind: 'email-import', count: counts.ADDED }, 'e-mails imported');
        } catch (error) {
          await follow({ status: 'FAILED', failure: error instanceof GiveUp ? error.code : 'UNEXPECTED' }).catch(() => undefined);
          throw error;
        }
      },
    },
  };
}
