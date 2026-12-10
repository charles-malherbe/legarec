import type { Transaction } from '../platform/database/database';
import { GiveUp } from '../platform/queue/errors';
import { mayActOn, type JobDefinition } from '../platform/queue/jobs';
import { codesOfSender } from '../modules/debtor-access/code-out';
import type { Vault } from '../modules/vault/vault';
import { ask, debtOf, EMAIL_DRAFT_SETTING, identifier, type Kind, type Read } from './email.jobs';
import { SMS_DRAFT_SYSTEM, SMS_DRAFT_VERSION, smsDraftInput, smsDraftOutput, type SmsFacts } from './prompts/sms-draft';
import type { AiSetup } from './provider';

/** Paramètres › Assistant IA: « Brouillons de réponse », which names the e-mails and the SMS (question 376). */
export const SMS_DRAFT_SETTING = EMAIL_DRAFT_SETTING;

/**
 * The SMS received and the one sent just before it, with what its case says of the debt: never a name, nor a contact
 * detail (masked), nor anything of another case. Null when the SMS is unknown to whoever reads, or has no case.
 */
async function smsFacts(tx: Transaction, exchangeId: string): Promise<Read<SmsFacts> | null> {
  const message = await tx.exchange.findFirst({
    where: { id: exchangeId, direction: 'IN', channel: 'SMS' },
    select: { caseId: true, creditorId: true, text: true, counterpart: true, conversationId: true, occurredAt: true },
  });
  if (!message?.caseId || !message.creditorId || !message.conversationId) return null;
  const found = await debtOf(tx, message.caseId);
  if (!found) return null;
  const previous = await tx.exchange.findFirst({
    where: { conversationId: message.conversationId, direction: 'OUT', occurredAt: { lt: message.occurredAt } },
    orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
    select: { text: true },
  });
  return {
    caseId: message.caseId,
    creditorId: message.creditorId,
    open: found.open,
    known: [...found.known, message.counterpart].filter((value): value is string => !!value),
    facts: { text: message.text, previous: previous?.text ?? null, ...found.debt },
  };
}

/**
 * The draft of an answer to an SMS received (question 376, docs/ia.md, « SMS »): asked by a colleague who acts on its case,
 * written by the advanced model, kept in the journal whatever happens, shown marked « Proposé par l’IA, à vérifier », and
 * never sent: « Appliquer » puts it in the field, a colleague reads it, completes it and sends it through the confirmation.
 * The access codes of the debtor are taken out before anything leaves, and a proposal that holds one is refused.
 */
export const smsAiJobs = (setup: () => AiSetup | null, vault: Vault): Record<string, JobDefinition> => {
  const draft: Kind<SmsFacts> = {
    feature: 'SMS_DRAFT',
    setting: SMS_DRAFT_SETTING,
    version: SMS_DRAFT_VERSION,
    system: SMS_DRAFT_SYSTEM,
    input: smsDraftInput,
    model: (ai) => ai.advanced,
    maxTokens: 300,
    read: (answer) => {
      const parsed = smsDraftOutput.safeParse(answer);
      return parsed.success ? { output: parsed.data, texts: [parsed.data.text] } : null;
    },
    facts: smsFacts,
    summary: (facts, sent) =>
      `SMS de ${facts.text.length} caractères${facts.previous ? ', avec le SMS précédent' : ''}, ${facts.invoices.length} factures ouvertes, ${sent} caractères envoyés`,
    untilProposed: true,
    // The codes of the debtor of the case, and of every debtor this number is a contact of: opened here, kept nowhere.
    codes: async (tx, read, exchangeId) => {
      const message = await tx.exchange.findFirst({ where: { id: exchangeId }, select: { counterpart: true } });
      return codesOfSender(tx, vault, { caseId: read.caseId, kind: 'PHONE', value: message?.counterpart ?? '' });
    },
  };
  return {
    'sms-draft': {
      from: ['STAFF'],
      // A single try: a second one would be billed again, and the first one might already be.
      repeatable: false,
      run: async ({ payload, asAuthor, authorize }) => {
        const exchange = identifier(payload.exchange);
        const ai = setup();
        if (!ai) throw new GiveUp('AI_OFF');
        // The case of the SMS, as its author reads it; acting on it is checked again before anything leaves.
        const caseId = await asAuthor(
          async (tx) => (await tx.exchange.findFirst({ where: { id: exchange, channel: 'SMS' }, select: { caseId: true } }))?.caseId,
        );
        if (!caseId) throw new GiveUp('UNKNOWN_MESSAGE');
        const asApplication = await authorize(mayActOn(caseId));
        await ask(draft, { ai, vault, exchange, author: String(payload.by ?? '') || null, read: asAuthor, asApplication });
      },
    },
  };
};
