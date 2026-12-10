import { CREDITOR_REQUEST_TOPICS } from '@legarec/contracts';
import type { AutomaticMessage, EmailsService } from '../../emails/emails.service';
import { allowedOutsideProduction, ProviderRefused, type ResendClient } from '../../emails/resend';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import { mayActOn, type JobDefinition, type Run } from '../../platform/queue/jobs';
import type { Vault } from '../vault/vault';

export interface CreditorRequestMailParts {
  /** The rights of the worker: the key of Resend is read by them alone. */
  asWorker: Run;
  vault: Pick<Vault, 'open'>;
  emails: Pick<EmailsService, 'composeCreditorRequest' | 'composeCreditorRequestContact' | 'firmIncomplete'>;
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
 * `creditor-request-auto`: the same notice, of a request the application asked when a letter came back (question 340),
 * queued by the worker itself. `creditor-request-contact`: the request itself, to the main contact of a creditor whose
 * space has no active account (question 351), in the name of the colleague who asked, without any link.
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
  /** By Resend with the key of the reminders; simulated without it outside production. */
  const send = async (compose: () => Promise<AutomaticMessage>, to: string, idempotency: string) => {
    if (await emails.firmIncomplete()) throw new GiveUp('FIRM_INCOMPLETE');
    let message: AutomaticMessage;
    try {
      message = await compose();
    } catch {
      throw new GiveUp('UNREADABLE_MESSAGE');
    }
    const [stored] = await asWorker(
      (tx) => tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.service_key('RESEND_API_KEY')`,
    );
    const key = stored?.id && stored.value_cipher ? vault.open(stored.id, stored.value_cipher) : null;
    if (!key && production) throw new TryLater('NO_KEY');
    if (key && !real() && !allowedOutsideProduction(to, devRecipients)) throw new GiveUp('DEV_RECIPIENT');
    if (!key) return simulate(message);
    try {
      await resend.send(key, message, idempotency);
    } catch (error) {
      if (error instanceof ProviderRefused) throw new GiveUp(error.code);
      throw new GiveUp('UNCERTAIN');
    }
  };
  const notice = (account: { email: string; firstName: string }) => () =>
    emails.composeCreditorRequest(account.email, { action_url: `${partnerPortal}/demandes`, recipient: { first_name: account.firstName } });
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
        await send(notice(account), account.email, `creditor-request/${taskId}`);
      },
    },
    'creditor-request-auto': {
      from: ['SYSTEM'],
      repeatable: false,
      run: async ({ taskId, payload, authorize }) => {
        const request = idOf(payload.request);
        const dossier = idOf(payload.case);
        const recipient = idOf(payload.recipient);
        if (!request || !dossier || !recipient) throw new GiveUp('UNKNOWN_TASK');
        // Queued by the application: no author to check, only a request of the application that still waits.
        const asApplication = await authorize(() => Promise.resolve(false));
        const account = await asApplication(async (tx) => {
          const asked = await tx.creditorRequest.findFirst({
            where: { id: request, caseId: dossier, state: 'OPEN', authorId: null },
            select: { creditorId: true },
          });
          if (!asked) return null;
          return tx.user.findFirst({
            where: { id: recipient, role: 'CREDITOR', status: 'ACTIVE', creditorId: asked.creditorId, creditor: { portalEnabled: true } },
            select: { email: true, firstName: true },
          });
        });
        // Withdrawn (the address settled meanwhile), answered, an account disabled, a space closed: nothing leaves.
        if (!account) throw new GiveUp('NOT_ALLOWED');
        await send(notice(account), account.email, `creditor-request-auto/${taskId}`);
      },
    },
    'creditor-request-contact': {
      from: ['STAFF'],
      repeatable: false,
      run: async ({ taskId, payload, asAuthor, authorize }) => {
        const request = idOf(payload.request);
        const dossier = idOf(payload.case);
        const contact = idOf(payload.contact);
        if (!request || !dossier || !contact) throw new GiveUp('UNKNOWN_TASK');
        await authorize(mayActOn(dossier));
        const found = await asAuthor(async (tx) => {
          const asked = await tx.creditorRequest.findFirst({
            where: { id: request, caseId: dossier, state: 'OPEN', channel: 'EMAIL' },
            select: { creditorId: true, topic: true, text: true, case: { select: { reference: true, externalReference: true } } },
          });
          if (!asked) return null;
          const to = await tx.creditorContact.findFirst({
            where: { id: contact, creditorId: asked.creditorId, isMain: true },
            select: { name: true, email: true },
          });
          return to ? { asked, to } : null;
        });
        // Cancelled meanwhile, or another main contact since: nothing leaves.
        if (!found) throw new GiveUp('NOT_ALLOWED');
        const { asked, to } = found;
        await send(
          () =>
            emails.composeCreditorRequestContact(to.email, {
              recipient: { name: to.name || undefined },
              request: {
                topic: CREDITOR_REQUEST_TOPICS[asked.topic],
                text: asked.text,
                reference: asked.case.reference,
                client_reference: asked.case.externalReference ?? undefined,
              },
            }),
          to.email,
          `creditor-request-contact/${taskId}`,
        );
      },
    },
  };
}
