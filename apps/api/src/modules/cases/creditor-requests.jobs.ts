import type { AutomaticMessage, EmailsService } from '../../emails/emails.service';
import { allowedOutsideProduction, ProviderRefused, type ResendClient } from '../../emails/resend';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import { mayActOn, type JobDefinition, type Run } from '../../platform/queue/jobs';
import type { Vault } from '../vault/vault';

export interface CreditorRequestMailParts {
  /** The rights of the worker: the key of Resend is read by them alone. */
  asWorker: Run;
  vault: Pick<Vault, 'open'>;
  emails: Pick<EmailsService, 'composeCreditorRequest' | 'firmIncomplete'>;
  resend: Pick<ResendClient, 'send'>;
  /** Where « Voir la demande » leads: the tab « Demandes » of the creditors' space. */
  partnerPortal: string;
  production: boolean;
  /** « Production » in Paramètres techniques › E-mails (was RESEND_ENV), read again each minute: without it, a key only writes to the test addresses. */
  real: () => boolean;
  devRecipients: readonly string[];
  simulate(message: AutomaticMessage): Promise<void>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const idOf = (value: unknown) => (typeof value === 'string' && UUID.test(value) ? value : null);

/**
 * « Une demande du cabinet vous attend » to one account of the creditor's space (07/12/2026): queued with the request, in
 * the name of the colleague who asked; sent only while they may still act on the case, the request still waits and the
 * account is still active, by Resend with the key of the reminders. Without the key outside production, simulated. One
 * try: a message reaches a person. Nothing of the case is in it, and neither the address nor the request is logged.
 */
export function creditorRequestJobs({
  asWorker,
  vault,
  emails,
  resend,
  partnerPortal,
  production,
  real,
  devRecipients,
  simulate,
}: CreditorRequestMailParts): Record<string, JobDefinition> {
  return {
    'creditor-request': {
      from: ['STAFF'],
      repeatable: false,
      run: async ({ taskId, payload, asAuthor, authorize }) => {
        const request = idOf(payload.request);
        const dossier = idOf(payload.case);
        const recipient = idOf(payload.recipient);
        if (!request || !dossier || !recipient) throw new GiveUp('UNKNOWN_TASK');
        await authorize(mayActOn(dossier));
        const account = await asAuthor(async (tx) => {
          const asked = await tx.creditorRequest.findFirst({ where: { id: request, caseId: dossier, state: 'OPEN' }, select: { creditorId: true } });
          if (!asked) return null;
          return tx.user.findFirst({
            where: { id: recipient, role: 'CREDITOR', status: 'ACTIVE', creditorId: asked.creditorId, creditor: { portalEnabled: true } },
            select: { email: true, firstName: true },
          });
        });
        // Answered or cancelled meanwhile, an account disabled, a space closed: nothing leaves.
        if (!account) throw new GiveUp('NOT_ALLOWED');
        if (await emails.firmIncomplete()) throw new GiveUp('FIRM_INCOMPLETE');
        let message: AutomaticMessage;
        try {
          message = await emails.composeCreditorRequest(account.email, {
            action_url: `${partnerPortal}/demandes`,
            recipient: { first_name: account.firstName },
          });
        } catch {
          throw new GiveUp('UNREADABLE_MESSAGE');
        }
        const [stored] = await asWorker(
          (tx) => tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.service_key('RESEND_API_KEY')`,
        );
        const key = stored?.id && stored.value_cipher ? vault.open(stored.id, stored.value_cipher) : null;
        if (!key && production) throw new TryLater('NO_KEY');
        if (key && !real() && !allowedOutsideProduction(account.email, devRecipients)) throw new GiveUp('DEV_RECIPIENT');
        if (!key) return simulate(message);
        try {
          await resend.send(key, message, `creditor-request/${taskId}`);
        } catch (error) {
          if (error instanceof ProviderRefused) throw new GiveUp(error.code);
          throw new GiveUp('UNCERTAIN');
        }
      },
    },
  };
}
