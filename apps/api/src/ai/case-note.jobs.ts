import type { Vault } from '../modules/vault/vault';
import type { Transaction } from '../platform/database/database';
import { dayOf } from '../platform/format';
import type { JobDefinition } from '../platform/queue/jobs';
import { askedDraftJob } from './asked-draft';
import { CASE_NOTE_SYSTEM, CASE_NOTE_VERSION, caseNoteDraft, caseNoteInput, CONVERSATION_LINES, type ConversationLine } from './prompts/case-note';
import type { AiSetup } from './provider';

/** Paramètres › Assistant IA: « Notes de suivi », off until the firm chooses it (29/12/2026). */
export const CASE_NOTE_FEATURE = 'ia13';

const day = (at: Date) => dayOf(at).split('-').reverse().join('/');

/**
 * The last messages (e-mails, SMS, space of the debtor) and calls of a case, as whoever asks reads them, the oldest first.
 * Neither a message that did not leave, nor the internal comments of the team, nor the transcript of a call.
 */
export async function conversationOf(tx: Transaction, caseId: string): Promise<ConversationLine[]> {
  const last = { take: CONVERSATION_LINES };
  const exchanges = await tx.exchange.findMany({
    where: { caseId, state: { not: 'FAILED' }, text: { not: '' } },
    orderBy: { occurredAt: 'desc' },
    select: { occurredAt: true, channel: true, direction: true, text: true },
    ...last,
  });
  const messages = await tx.portalMessage.findMany({
    where: { caseId, text: { not: '' } },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true, side: true, text: true },
    ...last,
  });
  const calls = await tx.call.findMany({
    where: { caseId, qualifiedAt: { not: null } },
    orderBy: { startedAt: 'desc' },
    select: { startedAt: true, direction: true, outcome: true, notes: true },
    ...last,
  });
  return [
    ...exchanges.map((item) => ({
      at: item.occurredAt,
      kind: item.channel === 'SMS' ? ('SMS' as const) : ('e-mail' as const),
      from: item.direction === 'IN' ? ('débiteur' as const) : ('cabinet' as const),
      text: item.text,
    })),
    ...messages.map((item) => ({
      at: item.createdAt,
      kind: 'espace paiement' as const,
      from: item.side === 'DEBTOR' ? ('débiteur' as const) : ('cabinet' as const),
      text: item.text,
    })),
    ...calls.map((item) => ({
      at: item.startedAt,
      kind: 'appel' as const,
      from: item.direction === 'INBOUND' ? ('débiteur' as const) : ('cabinet' as const),
      text: item.notes ?? '',
      ...(item.outcome ? { outcome: item.outcome } : {}),
    })),
  ]
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(-CONVERSATION_LINES)
    .map(({ at, ...line }) => ({ on: day(at), ...line }));
}

/** « Résumer la conversation avec l'IA » in « Ajouter une note » (29/12/2026): proposed, read again and kept by a colleague. */
export const caseNoteAiJobs = (setup: () => AiSetup | null, vault: Vault): Record<string, JobDefinition> => ({
  'case-note-draft': askedDraftJob<{ askedBy: string }, ConversationLine[]>(setup, vault, {
    feature: 'CASE_NOTE_DRAFT',
    setting: CASE_NOTE_FEATURE,
    model: 'fast',
    maxTokens: 400,
    version: CASE_NOTE_VERSION,
    system: CASE_NOTE_SYSTEM,
    output: caseNoteDraft,
    caseOf: async (tx, id) => (await tx.caseNoteAsk.findFirst({ where: { id }, select: { caseId: true } }))?.caseId,
    read: (tx, id) => tx.caseNoteAsk.findUnique({ where: { id }, select: { askedBy: true } }),
    drop: (tx, id) => tx.caseNoteAsk.deleteMany({ where: { id } }),
    asAuthor: async (tx, caseId) => {
      const lines = await conversationOf(tx, caseId);
      return lines.length ? lines : null;
    },
    input: (debt, _asked, lines) => caseNoteInput(debt, lines),
    summary: (_debt, _asked, lines) => `${lines.length} échanges`,
  }),
});
