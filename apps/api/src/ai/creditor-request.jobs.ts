import type { AskedTopic } from '@legarec/contracts';
import type { Vault } from '../modules/vault/vault';
import type { JobDefinition } from '../platform/queue/jobs';
import { askedDraftJob } from './asked-draft';
import { CREDITOR_REQUEST_SYSTEM, CREDITOR_REQUEST_VERSION, creditorRequestDraft, creditorRequestInput } from './prompts/creditor-request';
import type { AiSetup } from './provider';

/** Paramètres › Assistant IA: « Demandes au créancier », off until the firm chooses it (22/12/2026). */
export const CREDITOR_REQUEST_FEATURE = 'ia11';

/** « Rédiger avec l'IA » in « Demander au créancier » (22/12/2026): from what the colleague noted and the debt of the case. */
export const creditorRequestAiJobs = (setup: () => AiSetup | null, vault: Vault): Record<string, JobDefinition> => ({
  'creditor-request-draft': askedDraftJob(setup, vault, {
    feature: 'CREDITOR_REQUEST_DRAFT',
    setting: CREDITOR_REQUEST_FEATURE,
    model: 'advanced',
    maxTokens: 600,
    version: CREDITOR_REQUEST_VERSION,
    system: CREDITOR_REQUEST_SYSTEM,
    output: creditorRequestDraft,
    caseOf: async (tx, id) => (await tx.creditorRequestAsk.findFirst({ where: { id }, select: { caseId: true } }))?.caseId,
    read: (tx, id) => tx.creditorRequestAsk.findUnique({ where: { id }, select: { topic: true, note: true, askedBy: true } }),
    drop: (tx, id) => tx.creditorRequestAsk.deleteMany({ where: { id } }),
    input: (debt, asked) => creditorRequestInput({ ...debt, topic: asked.topic as AskedTopic, note: asked.note }),
    summary: (debt, asked) => `Note de ${asked.note.length} caractères, ${debt.invoices.length} factures ouvertes`,
  }),
});
