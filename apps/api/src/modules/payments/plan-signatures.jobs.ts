import { formatCents, PLAN_CODE_MINUTES } from '@legarec/contracts';
import { randomInt } from 'node:crypto';
import type { AutomaticMessage, EmailsService } from '../../emails/emails.service';
import { allowedOutsideProduction, ProviderRefused, type Attachment, type ResendClient } from '../../emails/resend';
import type { Transaction } from '../../platform/database/database';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import type { JobDefinition, Run } from '../../platform/queue/jobs';
import type { Storage } from '../../platform/storage/storage';
import { keysIn } from '../vault/internal-keys';
import type { Vault } from '../vault/vault';
import { codeDigest } from './plan-seal';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
export const idOf = (value: unknown) => (typeof value === 'string' && UUID.test(value) ? value : null);

/** The name of the signed PDF, in the e-mail as in the debtor space: neutral, nothing of the debtor. */
export const SIGNED_FILE_NAME = 'echeancier-signe.pdf';

const paris = (value: Date, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', { ...options, timeZone: 'Europe/Paris' }).format(value);
/** « 12/12/2026 à 10:42:17 », at Paris. */
export const signedAtText = (value: Date) =>
  `${paris(value, { day: '2-digit', month: '2-digit', year: 'numeric' })} à ${paris(value, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;

/** The SMS of a code of signature (question 449): one SMS of the GSM alphabet, nothing of the case. */
export const planCodeText = (code: string) =>
  `Legarec : votre code de signature de l'échéancier est ${code}. Il est valable ${PLAN_CODE_MINUTES} minutes. Ne le communiquez à personne.`;

/**
 * Draws the code of signature when it leaves (question 449): six digits, kept only as their digest bound to the case, under
 * the current value of PLAN_SEAL_KEY. Null when it is no longer to send: closed by a newer one, used, expired, already sent.
 */
export async function drawPlanCode(
  asApplication: Run,
  vault: Pick<Vault, 'open'>,
  codeId: string,
  channel: 'SMS' | 'EMAIL',
): Promise<{ code: string; to: string; reference: string; caseId: string } | null> {
  return asApplication(async (tx: Transaction) => {
    const row = await tx.planSignatureCode.findFirst({
      where: { id: codeId, channel, codeHmac: null, sentAt: null, usedAt: null, closedAt: null, expiresAt: { gt: new Date() } },
      select: { caseId: true, contactId: true, case: { select: { reference: true } } },
    });
    if (!row) return null;
    const contact = await tx.caseContact.findFirst({
      where: { id: row.contactId, caseId: row.caseId, invalidatedAt: null, status: { not: 'INVALID' } },
      select: { value: true, valueNormalized: true },
    });
    if (!contact) return null;
    const [key] = await keysIn(tx, vault as Vault, 'PLAN_SEAL_KEY');
    if (!key) throw new TryLater('NO_KEY');
    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const { count } = await tx.planSignatureCode.updateMany({
      where: { id: codeId, codeHmac: null, sentAt: null },
      data: { codeHmac: new Uint8Array(codeDigest(key, row.caseId, code)), sentAt: new Date() },
    });
    // A mobile as the contacts keep it (0612345678); an address as typed.
    return count ? { code, to: channel === 'SMS' ? contact.valueNormalized : contact.value, reference: row.case.reference, caseId: row.caseId } : null;
  });
}

/** The history of the case says that an automatic e-mail left for the debtor (02/01/2027); never the code it held. */
const mailNote = (asApplication: Run, caseId: string, what: string) =>
  asApplication(
    (tx) =>
      tx.$executeRaw`SELECT app.add_case_event(${caseId}::uuid, 'EMAIL_SENT', 'E-mail automatique envoyé', ${`E-mail · ${what}`}, 'info'::event_tone, false) WHERE app.case_writable(${caseId}::uuid)`,
  );

export interface PlanMailParts {
  asWorker: Run;
  vault: Pick<Vault, 'open'>;
  emails: Pick<EmailsService, 'composePlanSignatureCode' | 'composePlanSigned' | 'firmIncomplete'>;
  resend: Pick<ResendClient, 'send'>;
  storage: Pick<Storage, 'read'>;
  /** The debtor space, named in the confirmation. */
  debtorPortal: string;
  production: boolean;
  real: () => boolean;
  devRecipients: readonly string[];
  simulate(message: AutomaticMessage, attachments: readonly Attachment[]): Promise<void>;
}

/**
 * The e-mails of a signature (question 449), by Resend with the key of the reminders; simulated without it outside
 * production. One try each: they reach a person. `plan-code-email`: the code a debtor asked, drawn when it leaves.
 * `plan-signed-email`: the confirmation, the signed PDF joined, to the address the code went to, or else to the best
 * address of the case; nothing leaves without one. Neither is held by the caps on contacts: a code asked, a receipt.
 */
export function planMailJobs({
  asWorker,
  vault,
  emails,
  resend,
  storage,
  debtorPortal,
  production,
  real,
  devRecipients,
  simulate,
}: PlanMailParts): Record<string, JobDefinition> {
  const send = async (compose: () => Promise<AutomaticMessage>, to: string, idempotency: string, attachments: readonly Attachment[] = []) => {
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
    if (!key) return simulate(message, attachments);
    try {
      await resend.send(key, message, idempotency, undefined, attachments);
    } catch (error) {
      if (error instanceof ProviderRefused) throw new GiveUp(error.code);
      throw new GiveUp('UNCERTAIN');
    }
  };
  return {
    'plan-code-email': {
      from: ['DEBTOR'],
      repeatable: false,
      run: async ({ taskId, payload, authorize }) => {
        const codeId = idOf(payload.code);
        if (!codeId) throw new GiveUp('UNKNOWN_TASK');
        // The debtor is still somebody (read again by the runner); the code itself is checked below.
        const asApplication = await authorize(() => Promise.resolve(true));
        // Before anything leaves: a value of the firm still between brackets, and the code is not drawn.
        if (await emails.firmIncomplete()) throw new GiveUp('FIRM_INCOMPLETE');
        const drawn = await drawPlanCode(asApplication, vault, codeId, 'EMAIL');
        if (!drawn) return;
        await send(
          () => emails.composePlanSignatureCode(drawn.to, { code: drawn.code, minutes: PLAN_CODE_MINUTES, case: { reference: drawn.reference } }),
          drawn.to,
          `plan-code-email/${taskId}`,
        );
        await mailNote(asApplication, drawn.caseId, 'code de signature de l’échéancier');
      },
    },
    'plan-signed-email': {
      from: ['SYSTEM'],
      repeatable: false,
      run: async ({ taskId, payload, authorize }) => {
        const signatureId = idOf(payload.signature);
        if (!signatureId) throw new GiveUp('UNKNOWN_TASK');
        const asApplication = await authorize(() => Promise.resolve(false));
        const found = await asApplication(async (tx) => {
          const signature = await tx.planSignature.findUnique({
            where: { id: signatureId },
            select: {
              caseId: true,
              planId: true,
              signerName: true,
              signedAt: true,
              codeChannel: true,
              signedDocumentId: true,
              plan: {
                select: {
                  totalCents: true,
                  installments: { orderBy: { number: 'asc' }, select: { dueOn: true } },
                  case: { select: { reference: true, creditor: { select: { name: true } } } },
                },
              },
            },
          });
          if (!signature?.signedDocumentId) return null;
          const document = await tx.document.findFirst({ where: { id: signature.signedDocumentId, purgedAt: null }, select: { storageKey: true } });
          if (!document) return null;
          // The address the code went to; or else the best address of the case.
          const used = await tx.planSignatureCode.findFirst({
            where: { planId: signature.planId, usedAt: { not: null }, channel: 'EMAIL' },
            select: { contactId: true },
          });
          const contact = await tx.caseContact.findFirst({
            where: {
              caseId: signature.caseId,
              kind: 'EMAIL',
              invalidatedAt: null,
              status: { not: 'INVALID' },
              ...(used ? { id: used.contactId } : {}),
            },
            // uuid v7: the latest written last.
            orderBy: [{ isPrimary: 'desc' }, { id: 'desc' }],
            select: { value: true },
          });
          return contact ? { signature, storageKey: document.storageKey, to: contact.value } : null;
        });
        // No address for the case, or the signed PDF gone: the debtor finds it in its space.
        if (!found) return;
        const { signature, to } = found;
        const bytes = await storage.read(found.storageKey);
        const { plan } = signature;
        const first = plan.installments[0]?.dueOn;
        await send(
          () =>
            emails.composePlanSigned(to, {
              action_url: debtorPortal,
              case: { reference: plan.case.reference },
              creditor: { name: plan.case.creditor.name },
              plan: {
                total: formatCents(plan.totalCents, { decimals: 'always' }),
                count: plan.installments.length,
                first_due: first ? new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC' }).format(first) : '',
              },
              signature: {
                signer: signature.signerName,
                signed_at: signedAtText(signature.signedAt),
                channel_label: signature.codeChannel === 'SMS' ? 'par SMS' : 'par e-mail',
              },
              attachment_name: SIGNED_FILE_NAME,
            }),
          to,
          `plan-signed-email/${taskId}`,
          [{ filename: SIGNED_FILE_NAME, content: bytes }],
        );
        await mailNote(asApplication, signature.caseId, 'confirmation de l’échéancier signé');
      },
    },
  };
}
