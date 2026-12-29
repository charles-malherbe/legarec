import type { z } from 'zod';
import { codesOfSender, withoutCodes } from '../modules/debtor-access/code-out';
import { SettingValues } from '../modules/settings/values';
import type { Vault } from '../modules/vault/vault';
import type { Transaction } from '../platform/database/database';
import { GiveUp } from '../platform/queue/errors';
import { mayActOn, type JobDefinition } from '../platform/queue/jobs';
import { aiSettings } from './ai.jobs';
import { debtOf, identifier, type Debt } from './email.jobs';
import { minimize, refusedByGuard } from './guards';
import { costOf, type AiSetup } from './provider';
import { maskNames } from './report-template.jobs';

/** A short text asked for a case by a colleague, from what they typed: kept in a table of its own until the worker read it. */
export interface AskedDraft<Asked extends { askedBy: string }, Found = undefined> {
  feature: 'CREDITOR_REQUEST_DRAFT' | 'EMAIL_SUBJECT' | 'CASE_NOTE_DRAFT';
  /** Its switch in Paramètres › Assistant IA. */
  setting: string;
  model: 'fast' | 'advanced';
  maxTokens: number;
  version: string;
  system: string;
  output: z.ZodType<{ text: string }>;
  /** The case of what was asked, as its author reads it. */
  caseOf: (tx: Transaction, id: string) => Promise<string | undefined>;
  read: (tx: Transaction, id: string) => Promise<Asked | null>;
  drop: (tx: Transaction, id: string) => Promise<unknown>;
  /** What else is read of the case, with the rights of whoever asked; null, there is nothing to ask about. */
  asAuthor?: (tx: Transaction, caseId: string) => Promise<Found | null>;
  input: (debt: Debt, asked: Asked, found: Found) => string;
  /** For the journal: counts only, never the text. */
  summary: (debt: Debt, asked: Asked, found: Found) => string;
}

/**
 * Asked by a colleague who acts on the case (docs/ia.md). What leaves is masked: never the name of the debtor, of the
 * creditor or of a colleague, a contact detail nor an access code. What was typed is removed once read, the proposal written
 * in the journal whatever happens. Nothing is sent: the colleague applies the proposal, changes it and sends it themselves.
 */
export function askedDraftJob<Asked extends { askedBy: string }, Found = undefined>(
  setup: () => AiSetup | null,
  vault: Vault,
  draft: AskedDraft<Asked, Found>,
): JobDefinition {
  return {
    from: ['STAFF'],
    // A single try: a second one would be billed again, and the first one might already be.
    repeatable: false,
    run: async ({ payload, asAuthor, authorize }) => {
      const ask = identifier(payload.ask);
      const by = identifier(payload.by);
      // The case of the request, as its author reads it; acting on it is checked again before anything leaves.
      const caseId = await asAuthor((tx) => draft.caseOf(tx, ask));
      if (!caseId) throw new GiveUp('NOT_FOUND');
      const asApplication = await authorize(mayActOn(caseId));
      const drop = (tx: Transaction) => draft.drop(tx, ask);
      const giveUp = async (reason: string): Promise<never> => {
        await asApplication(drop);
        throw new GiveUp(reason);
      };
      const ai = setup();
      if (!ai) return giveUp('AI_OFF');
      const read = await asAuthor((tx) => debtOf(tx, caseId));
      const state = await asApplication(async (tx) => {
        const values = await SettingValues.read(tx);
        const [spent] = await tx.$queryRaw<{ micro: bigint }[]>`SELECT app.ai_spent() AS micro`;
        const [key] = await tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.ai_key()`;
        const members = await tx.user.findMany({ where: { role: { not: 'CREDITOR' } }, select: { firstName: true, lastName: true }, take: 500 });
        const row = await tx.case.findFirst({ where: { id: caseId }, select: { creditorId: true, creditor: { select: { name: true } } } });
        return {
          asked: await draft.read(tx, ask),
          settings: aiSettings(values, draft.setting),
          spent: Number(spent?.micro ?? 0n),
          key,
          creditorId: row?.creditorId ?? null,
          names: [
            ...(row ? [row.creditor.name] : []),
            ...members.flatMap((item) => [`${item.firstName} ${item.lastName}`, ...(item.lastName.length >= 4 ? [item.lastName] : [])]),
          ],
          codes: await codesOfSender(tx, vault, { caseId, kind: 'EMAIL', value: '' }),
        };
      });
      const { asked, creditorId } = state;
      if (!read || !creditorId || asked?.askedBy !== by) return giveUp('NOT_FOUND');
      // Closed or anonymized since: nothing leaves.
      if (!read.open) return giveUp('CASE_CLOSED');
      if (!state.settings.on) return giveUp('AI_FEATURE_OFF');
      const more = draft.asAuthor ? await asAuthor((tx) => draft.asAuthor!(tx, caseId)) : undefined;
      if (more === null) return giveUp('NOTHING_TO_READ');
      const found = more as Found;
      const user = withoutCodes(maskNames(minimize(draft.input(read.debt, asked, found), read.known), state.names), state.codes);
      const summary = `${draft.summary(read.debt, asked, found)}, ${user.length} caractères envoyés`;
      const budgetMicro = state.settings.budgetMicro;
      // The draft in the journal and the note removed: one transaction, so the screen always finds one or the other.
      const record = (row: {
        outcome: 'SUGGESTED' | 'REFUSED_BY_GUARD' | 'FAILED' | 'OVER_BUDGET';
        output?: object;
        inputTokens?: number;
        outputTokens?: number;
        costMicro?: number;
      }) =>
        asApplication(async (tx) => {
          await tx.aiSuggestion.create({
            data: {
              feature: draft.feature,
              caseId,
              creditorId,
              askId: ask,
              askedBy: by,
              inputSummary: summary,
              model: ai[draft.model],
              promptVersion: draft.version,
              outcome: row.outcome,
              output: row.output,
              inputTokens: row.inputTokens ?? 0,
              outputTokens: row.outputTokens ?? 0,
              costMicro: BigInt(row.costMicro ?? 0),
            },
            select: { id: true },
          });
          await drop(tx);
          // At 80 % of the budget, the Director is told, once a month.
          await tx.$executeRaw`SELECT app.ai_budget_alert(${BigInt(budgetMicro)}::bigint)`;
        });
      // The budget is checked before the call (docs/ia.md): over it, nothing leaves until next month.
      if (state.spent >= budgetMicro) return record({ outcome: 'OVER_BUDGET' });
      if (!state.key?.id || !state.key.value_cipher) return giveUp('NO_KEY');
      const key = vault.open(state.key.id, state.key.value_cipher);
      let completion;
      try {
        completion = await ai.provider.complete({ model: ai[draft.model], system: draft.system, user, maxTokens: draft.maxTokens }, key);
      } catch {
        // The provider may have billed it all the same: counted at the most it could cost.
        const estimate = { inputTokens: Math.ceil((draft.system.length + user.length) / 3), outputTokens: draft.maxTokens };
        return record({ outcome: 'FAILED', ...estimate, costMicro: costOf(ai.price, { text: '', ...estimate }) });
      }
      const cost = { inputTokens: completion.inputTokens, outputTokens: completion.outputTokens, costMicro: costOf(ai.price, completion) };
      let parsed;
      try {
        parsed = draft.output.safeParse(JSON.parse(completion.text));
      } catch {
        parsed = null;
      }
      if (!parsed?.success) return record({ outcome: 'FAILED', ...cost });
      const { text } = parsed.data;
      // A threat, a name, a contact detail or a code in it, and the draft is not shown.
      const clean = withoutCodes(maskNames(minimize(text, read.known), state.names), state.codes);
      if (refusedByGuard([text]) || clean !== text) return record({ outcome: 'REFUSED_BY_GUARD', ...cost });
      return record({ outcome: 'SUGGESTED', output: parsed.data, ...cost });
    },
  };
}
