import {
  CONTACT_CLAIM_AGES,
  CONTACT_DEBTOR_KINDS,
  CONTACT_REASONS,
  formatCents,
  phoneE164,
  SITE_CONTACT_EMAIL,
  type ContactMessageEmailData,
} from '@legarec/contracts';
import type { AutomaticMessage, EmailsService } from '../../emails/emails.service';
import { allowedOutsideProduction, ProviderRefused, type ResendClient } from '../../emails/resend';
import { longMoment } from '../../platform/format';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import type { JobContext, JobDefinition, Run } from '../../platform/queue/jobs';
import { codesOfSender, withoutCodes } from '../debtor-access/code-out';
import { SettingValues } from '../settings/values';
import type { Vault } from '../vault/vault';

export interface ContactMailParts {
  /** The rights of the worker: the key of Resend is read by them alone. */
  asWorker: Run;
  vault: Vault;
  emails: Pick<EmailsService, 'composeContactMessage'>;
  resend: Pick<ResendClient, 'send'>;
  production: boolean;
  /** « Production » in Paramètres techniques › E-mails, read again each minute. */
  real: () => boolean;
  devRecipients: readonly string[];
  /** Tells the Developer that a message waits (`CONTACT_EMAIL_FAILED`, once a day). */
  failed: () => Promise<void>;
  simulate(message: AutomaticMessage): Promise<void>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const labelOf = (labels: Record<string, string>, code: string | null) => (code && Object.hasOwn(labels, code) ? labels[code] : undefined);

/**
 * A message of the form of the public site (26/12/2026), to the address of Paramètres techniques › Site vitrine, by Resend
 * with the key of the reminders; its answer goes to the visitor. It is written to the firm itself: a message lost would be a
 * creditor lost, and one received twice harms nobody. So whatever fails is tried again an hour later, with the same key for
 * Resend (which sends it once within 24 hours), until the row goes, 30 days later. Removed as soon as it is sent.
 */
export function contactMessageJobs(parts: ContactMailParts): Record<string, JobDefinition> {
  const { asWorker, vault, emails, resend, production, real, devRecipients, failed, simulate } = parts;
  /** Still waiting: said once a day, and the task comes back an hour later. */
  const later = async (code: string): Promise<never> => {
    await failed();
    throw new TryLater(code);
  };
  const send = async ({ taskId, payload, authorize }: JobContext): Promise<void> => {
    const id = typeof payload.message === 'string' && UUID.test(payload.message) ? payload.message : null;
    if (!id) throw new GiveUp('UNKNOWN_TASK');
    // Nobody had signed in: no author to check.
    const asApplication = await authorize(() => Promise.resolve(false));
    const found = await asApplication(async (tx) => {
      const row = await tx.contactMessage.findUnique({ where: { id } });
      if (!row) return null;
      const phone = row.phone ? phoneE164(row.phone) : null;
      // The codes of the debtors known by this address or this number, however they were written.
      const codes = [
        ...(await codesOfSender(tx, vault, { caseId: null, kind: 'EMAIL', value: row.email.toLowerCase() })),
        ...(phone ? await codesOfSender(tx, vault, { caseId: null, kind: 'PHONE', value: phone }) : []),
      ];
      const to = (await SettingValues.read(tx)).text('technical', 'site', 'recipient') || SITE_CONTACT_EMAIL;
      return { row, codes, to };
    });
    // Gone with its 30 days.
    if (!found) throw new GiveUp('MESSAGE_GONE');
    const { row, codes, to } = found;
    const data: ContactMessageEmailData = {
      contact: {
        title: row.profile === 'CREDITOR' ? 'nouveau dossier à confier' : 'message d’un débiteur',
        name: withoutCodes(row.name, codes),
        company: row.company === null ? undefined : withoutCodes(row.company, codes),
        email: row.email,
        phone: row.phone ?? undefined,
        amount: row.amountCents === null ? undefined : formatCents(Number(row.amountCents), { decimals: 'always' }),
        claim_age: labelOf(CONTACT_CLAIM_AGES, row.claimAge),
        debtor: labelOf(CONTACT_DEBTOR_KINDS, row.debtorKind),
        reason: labelOf(CONTACT_REASONS, row.reason),
        reference: row.reference === null ? undefined : withoutCodes(row.reference, codes),
        received_at: longMoment(row.receivedAt),
        message: withoutCodes(row.message, codes),
      },
    };
    const [stored] = await asWorker(
      (tx) => tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.service_key('RESEND_API_KEY')`,
    );
    const key = stored?.id && stored.value_cipher ? vault.open(stored.id, stored.value_cipher) : null;
    if (!key && production) return later('NO_KEY');
    if (key && !real() && !allowedOutsideProduction(to, devRecipients)) {
      if (production) return later('TEST_MODE');
      throw new GiveUp('DEV_RECIPIENT');
    }
    let message: AutomaticMessage;
    try {
      message = await emails.composeContactMessage(to, data);
    } catch {
      // A version published by the firm that no longer renders: what it refuses may quote the message.
      return later('UNREADABLE_MESSAGE');
    }
    if (!key) await simulate(message);
    else {
      try {
        await resend.send(key, message, `contact-message/${taskId}`);
      } catch (error) {
        return later(error instanceof ProviderRefused ? error.code : 'UNCERTAIN');
      }
    }
    await asApplication((tx) => tx.contactMessage.deleteMany({ where: { id } }));
  };
  return {
    'contact-message': {
      from: ['ANONYMOUS'],
      repeatable: false,
      run: async (context) => {
        try {
          await send(context);
        } catch (error) {
          if (error instanceof GiveUp || error instanceof TryLater) throw error;
          // The database, the vault or the end of the task: said and tried again, never given up. If the message had left,
          // the key of Resend keeps it from leaving twice.
          return later('UNCERTAIN');
        }
      },
    },
  };
}

/**
 * The messages whose task stopped halfway (the worker killed while it sent, a failure given up): queued again an hour
 * later, with the same key for Resend. Those given up on purpose outside production stay so. Says how many.
 */
export async function requeueContactMessages(asWorker: Run): Promise<number> {
  return asWorker(
    (tx) => tx.$executeRaw`
      UPDATE outbox SET started_at = NULL, failed_at = NULL, failure = NULL, published_at = NULL, claimed_at = NULL
      WHERE queue = 'email' AND name = 'contact-message' AND done_at IS NULL
        AND coalesce(failed_at, started_at) < now() - interval '1 hour' AND failure IS DISTINCT FROM 'DEV_RECIPIENT'
        AND EXISTS (SELECT 1 FROM contact_messages m WHERE m.id::text = outbox.payload ->> 'message')`,
  );
}
