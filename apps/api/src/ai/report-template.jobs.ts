import { reportTemplateProposal, type ReportTemplateProposal } from '@legarec/contracts';
import { REPORT_RECIPIENT_ROLES } from '../modules/reports/reports.service';
import { SettingValues } from '../modules/settings/values';
import type { Vault } from '../modules/vault/vault';
import type { Transaction } from '../platform/database/database';
import { GiveUp } from '../platform/queue/errors';
import type { JobDefinition } from '../platform/queue/jobs';
import { aiSettings } from './ai.jobs';
import { minimize, refusedByGuard } from './guards';
import { REPORT_TEMPLATE_SYSTEM, REPORT_TEMPLATE_VERSION, reportTemplateInput } from './prompts/report-template';
import { costOf, type AiSetup } from './provider';

/** Paramètres › Assistant IA: « Modèles de rapport », off until the firm chooses it (17/12/2026). */
export const REPORT_TEMPLATE_FEATURE = 'ia10';
const MAX_TOKENS = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

/** The names whoever asked knows of, as whole words, whatever their case: masked before anything leaves. */
export function maskNames(text: string, names: string[]): string {
  let masked = text;
  for (const name of [...new Set(names.map((item) => item.trim()).filter((item) => item.length >= 3))].sort((a, b) => b.length - a.length))
    masked = masked.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(name)}(?![\\p{L}\\p{N}])`, 'giu'), '[NOM MASQUÉ]');
  return masked;
}

/**
 * The template of a report proposed from one sentence (17/12/2026): asked by whoever reads the reports; only the sentence,
 * masked, and the catalogue of the blocks leave; never a figure, a name or a case. The sentence is removed once read, the
 * proposal written in the journal whatever happens. Never saved: whoever asked applies it to the form, changes it, and
 * saves it, or ignores it.
 */
export const reportTemplateJobs = (setup: () => AiSetup | null, vault: Pick<Vault, 'open'>): Record<string, JobDefinition> => ({
  'report-template': {
    from: ['STAFF'],
    // A single try: a second one would be billed again, and the first one might already be.
    repeatable: false,
    run: async ({ payload, asAuthor, authorize }) => {
      const ask = String(payload.ask ?? '');
      const by = String(payload.by ?? '');
      if (!UUID.test(ask) || !UUID.test(by)) throw new GiveUp('UNKNOWN_TASK');
      // Still a member who reads the reports, and the request still theirs.
      const asApplication = await authorize(async (tx) => {
        const [row] = await tx.$queryRaw<{ role: string | null; me: string | null }[]>`SELECT app.staff_role()::text AS role, app.user_id()::text AS me`;
        if (!(REPORT_RECIPIENT_ROLES as readonly string[]).includes(row?.role ?? '') || row?.me !== by) return false;
        return (await tx.reportTemplateAsk.count({ where: { id: ask } })) === 1;
      });
      const drop = (tx: Transaction) => tx.reportTemplateAsk.deleteMany({ where: { id: ask } });
      const ai = setup();
      if (!ai) {
        await asApplication(drop);
        throw new GiveUp('AI_OFF');
      }
      // What whoever asked may have typed and must not leave: the names of the creditors they read, and of the team.
      const known = await asAuthor(async (tx) => {
        const [creditors, members] = await Promise.all([
          tx.creditor.findMany({ select: { name: true }, take: 2_000 }),
          tx.user.findMany({ where: { role: { not: 'CREDITOR' } }, select: { firstName: true, lastName: true }, take: 500 }),
        ]);
        return [
          ...creditors.map((item) => item.name),
          ...members.flatMap((item) => [`${item.firstName} ${item.lastName}`, ...(item.lastName.length >= 4 ? [item.lastName] : [])]),
        ];
      });
      const state = await asApplication(async (tx) => {
        const found = await tx.reportTemplateAsk.findUnique({ where: { id: ask }, select: { request: true, askedBy: true } });
        const values = await SettingValues.read(tx);
        const [spent] = await tx.$queryRaw<{ micro: bigint }[]>`SELECT app.ai_spent() AS micro`;
        const [key] = await tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.ai_key()`;
        return {
          request: found?.askedBy === by ? found.request : null,
          settings: aiSettings(values, REPORT_TEMPLATE_FEATURE),
          spent: Number(spent?.micro ?? 0n),
          key,
        };
      });
      if (state.request === null) throw new GiveUp('NOT_FOUND');
      if (!state.settings.on || !state.key?.id || !state.key.value_cipher) {
        await asApplication(drop);
        throw new GiveUp(state.settings.on ? 'NO_KEY' : 'AI_FEATURE_OFF');
      }
      const user = reportTemplateInput(maskNames(minimize(state.request), known));
      const summary = `Une phrase de ${state.request.length} caractères, ${user.length} caractères envoyés`;
      const budgetMicro = state.settings.budgetMicro;
      // The proposal in the journal and the sentence removed: one transaction, so the screen always finds one or the other.
      const record = (row: {
        outcome: 'SUGGESTED' | 'REFUSED_BY_GUARD' | 'FAILED' | 'OVER_BUDGET';
        output?: ReportTemplateProposal;
        inputTokens?: number;
        outputTokens?: number;
        costMicro?: number;
      }) =>
        asApplication(async (tx) => {
          await tx.aiReportComment.create({
            data: {
              askId: ask,
              creditorId: null,
              period: row.output?.period ?? null,
              askedBy: by,
              outcome: row.outcome,
              output: row.output,
              inputSummary: summary,
              model: ai.fast,
              promptVersion: REPORT_TEMPLATE_VERSION,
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
      const key = vault.open(state.key.id, state.key.value_cipher);
      let completion;
      try {
        completion = await ai.provider.complete({ model: ai.fast, system: REPORT_TEMPLATE_SYSTEM, user, maxTokens: MAX_TOKENS }, key);
      } catch {
        // The provider may have billed it all the same: counted at the most it could cost.
        const estimate = { inputTokens: Math.ceil((REPORT_TEMPLATE_SYSTEM.length + user.length) / 3), outputTokens: MAX_TOKENS };
        return record({ outcome: 'FAILED', ...estimate, costMicro: costOf(ai.price, { text: '', ...estimate }) });
      }
      const cost = { inputTokens: completion.inputTokens, outputTokens: completion.outputTokens, costMicro: costOf(ai.price, completion) };
      let parsed;
      try {
        parsed = reportTemplateProposal.safeParse(JSON.parse(completion.text));
      } catch {
        parsed = null;
      }
      // Anything outside the catalogue refuses the whole answer.
      if (!parsed?.success) return record({ outcome: 'FAILED', ...cost });
      // The name is the only text: a name, a contact detail or a threat in it, and the proposal is not shown.
      const name = parsed.data.name;
      if (refusedByGuard([name]) || minimize(name) !== name || maskNames(name, known) !== name) return record({ outcome: 'REFUSED_BY_GUARD', ...cost });
      return record({ outcome: 'SUGGESTED', output: parsed.data, ...cost });
    },
  },
});
