import type { Vault } from '../modules/vault/vault';
import type { JobDefinition } from '../platform/queue/jobs';
import { askedDraftJob } from './asked-draft';
import { EMAIL_SUBJECT_SYSTEM, EMAIL_SUBJECT_VERSION, emailSubjectDraft, emailSubjectInput } from './prompts/email-subject';
import type { AiSetup } from './provider';

/** Paramètres › Assistant IA: « Objet des e-mails », off until the firm chooses it (22/12/2026). */
export const EMAIL_SUBJECT_FEATURE = 'ia12';

/** « Proposer un objet » in « Nouveau message » (22/12/2026): from the text of a message to a debtor and the reference of the case. */
export const emailSubjectAiJobs = (setup: () => AiSetup | null, vault: Vault): Record<string, JobDefinition> => ({
  'email-subject': askedDraftJob(setup, vault, {
    feature: 'EMAIL_SUBJECT',
    setting: EMAIL_SUBJECT_FEATURE,
    model: 'fast',
    maxTokens: 80,
    version: EMAIL_SUBJECT_VERSION,
    system: EMAIL_SUBJECT_SYSTEM,
    output: emailSubjectDraft,
    caseOf: async (tx, id) => (await tx.emailSubjectAsk.findFirst({ where: { id }, select: { caseId: true } }))?.caseId,
    read: (tx, id) => tx.emailSubjectAsk.findUnique({ where: { id }, select: { text: true, askedBy: true } }),
    drop: (tx, id) => tx.emailSubjectAsk.deleteMany({ where: { id } }),
    input: (debt, asked) => emailSubjectInput(debt.reference, asked.text),
    summary: (_debt, asked) => `Message de ${asked.text.length} caractères`,
  }),
});
