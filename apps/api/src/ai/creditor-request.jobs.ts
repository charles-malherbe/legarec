import type { AskedTopic } from '@legarec/contracts';
import { codesOfSender, withoutCodes } from '../modules/debtor-access/code-out';
import { SettingValues } from '../modules/settings/values';
import type { Vault } from '../modules/vault/vault';
import type { Transaction } from '../platform/database/database';
import { GiveUp } from '../platform/queue/errors';
import { mayActOn, type JobDefinition } from '../platform/queue/jobs';
import { aiSettings } from './ai.jobs';
import { debtOf, identifier } from './email.jobs';
import { minimize, refusedByGuard } from './guards';
import { CREDITOR_REQUEST_SYSTEM, CREDITOR_REQUEST_VERSION, creditorRequestDraft, creditorRequestInput } from './prompts/creditor-request';
import { costOf, type AiSetup } from './provider';
import { maskNames } from './report-template.jobs';

/** Paramètres › Assistant IA: « Demandes au créancier », off until the firm chooses it (22/12/2026). */
export const CREDITOR_REQUEST_FEATURE = 'ia11';
const MAX_TOKENS = 600;

/**
 * « Rédiger avec l'IA » in « Demander au créancier » (22/12/2026, docs/ia.md): asked by a colleague who acts on the case,
 * from what they noted. Only the note, masked, and the debt leave: never the name of the debtor, of the creditor or of a
 * colleague, a contact detail nor an access code. The note is removed once read, the draft written in the journal whatever
 * happens. Nothing is sent: the colleague applies the draft, changes it and sends it through the confirmation.
 */
export const creditorRequestAiJobs = (setup: () => AiSetup | null, vault: Vault): Record<string, JobDefinition> => ({
  'creditor-request-draft': {
    from: ['STAFF'],
    // A single try: a second one would be billed again, and the first one might already be.
    repeatable: false,
    run: async ({ payload, asAuthor, authorize }) => {
      const ask = identifier(payload.ask);
      const by = identifier(payload.by);
      // The case of the request, as its author reads it; acting on it is checked again before anything leaves.
      const caseId = await asAuthor(async (tx) => (await tx.creditorRequestAsk.findFirst({ where: { id: ask }, select: { caseId: true } }))?.caseId);
      if (!caseId) throw new GiveUp('NOT_FOUND');
      const asApplication = await authorize(mayActOn(caseId));
      const drop = (tx: Transaction) => tx.creditorRequestAsk.deleteMany({ where: { id: ask } });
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
          asked: await tx.creditorRequestAsk.findUnique({ where: { id: ask }, select: { topic: true, note: true, askedBy: true } }),
          settings: aiSettings(values, CREDITOR_REQUEST_FEATURE),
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
      const facts = { ...read.debt, topic: asked.topic as AskedTopic, note: asked.note };
      const user = withoutCodes(maskNames(minimize(creditorRequestInput(facts), read.known), state.names), state.codes);
      const summary = `Note de ${asked.note.length} caractères, ${facts.invoices.length} factures ouvertes, ${user.length} caractères envoyés`;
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
              feature: 'CREDITOR_REQUEST_DRAFT',
              caseId,
              creditorId,
              askId: ask,
              askedBy: by,
              inputSummary: summary,
              model: ai.advanced,
              promptVersion: CREDITOR_REQUEST_VERSION,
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
        completion = await ai.provider.complete({ model: ai.advanced, system: CREDITOR_REQUEST_SYSTEM, user, maxTokens: MAX_TOKENS }, key);
      } catch {
        // The provider may have billed it all the same: counted at the most it could cost.
        const estimate = { inputTokens: Math.ceil((CREDITOR_REQUEST_SYSTEM.length + user.length) / 3), outputTokens: MAX_TOKENS };
        return record({ outcome: 'FAILED', ...estimate, costMicro: costOf(ai.price, { text: '', ...estimate }) });
      }
      const cost = { inputTokens: completion.inputTokens, outputTokens: completion.outputTokens, costMicro: costOf(ai.price, completion) };
      let parsed;
      try {
        parsed = creditorRequestDraft.safeParse(JSON.parse(completion.text));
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
  },
});
