import type { reportPdfBody } from '@legarec/contracts';
import { formatCents } from '@legarec/contracts';
import type { z } from 'zod';
import { REPORT_RECIPIENT_ROLES, readReports } from '../modules/reports/reports.service';
import { SettingValues } from '../modules/settings/values';
import type { Vault } from '../modules/vault/vault';
import { ApiError } from '../platform/errors/api-error';
import { dayOf } from '../platform/format';
import { GiveUp } from '../platform/queue/errors';
import type { JobDefinition } from '../platform/queue/jobs';
import { aiSettings } from './ai.jobs';
import { minimize, refusedByGuard } from './guards';
import { REPORT_COMMENT_SYSTEM, REPORT_COMMENT_VERSION, reportCommentInput, reportCommentOutput, type ReportFacts } from './prompts/report-comment';
import { costOf, type AiSetup } from './provider';

type Period = z.infer<typeof reportPdfBody>['period'];
/** Paramètres › Assistant IA: « Commentaire des rapports », off until the firm chooses it. */
export const REPORT_COMMENT_FEATURE = 'ia8';
const MAX_TOKENS = 700;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
/** The period of the screen, carried by the task as its number of months. */
const PERIODS: Record<number, Period | undefined> = { 1: 'month', 3: 'quarter', 12: 'year' };
const SCOPES = { GLOBAL: 'tous les dossiers du cabinet', TEAM: 'les dossiers de l’équipe', PERSONAL: 'les dossiers d’un gestionnaire' } as const;

/**
 * What the period says, as figures only: the amounts, counts and rates of the screen. Neither the name of the creditor,
 * nor that of a colleague, nor anything of a debtor leaves.
 */
export function reportFacts(data: Awaited<ReturnType<typeof readReports>>, period: Period, oneCreditor: boolean): ReportFacts {
  const current = data.periods[period];
  const money = (cents: number) => formatCents(cents, { decimals: 'always' });
  return {
    period: current.text,
    scope: `${oneCreditor ? 'un créancier' : 'tous les créanciers'}, ${SCOPES[data.scope]}`,
    figures: current.kpis.map((item) => ({ label: item.label, value: item.cents === undefined ? item.value : money(item.cents), detail: item.delta })),
    weeks: current.bars.map((item) => ({ label: item.label, entrusted: money(item.entrusted), recovered: money(item.recovered) })),
    outcomes: data.outcomes.map((item) => ({ label: item.label, value: `${item.percent} %` })),
    openCases: data.team.reduce((sum, item) => sum + item.cases, 0),
  };
}

/**
 * The comment of a report (DECISIONS.md, 06/12/2026): asked by whoever reads the reports, from the figures of their own
 * screen; written in the journal whatever happens; shown « Proposé par l’IA » until they apply or ignore it. Applied, it
 * goes into their PDF of the period; nothing else ever uses it.
 */
export const reportCommentJobs = (setup: () => AiSetup | null, vault: Pick<Vault, 'open'>): Record<string, JobDefinition> => ({
  'report-comment': {
    from: ['STAFF'],
    // A single try: a second one would be billed again, and the first one might already be.
    repeatable: false,
    run: async ({ payload, asAuthor, authorize }) => {
      const creditor = payload.creditor === undefined ? 'all' : String(payload.creditor);
      const period = PERIODS[Number(payload.months)];
      const by = String(payload.by ?? '');
      if ((creditor !== 'all' && !UUID.test(creditor)) || !period || !UUID.test(by)) throw new GiveUp('UNKNOWN_TASK');
      const ai = setup();
      if (!ai) throw new GiveUp('AI_OFF');
      // Still a member who reads the reports, and still reads this creditor.
      const asApplication = await authorize(async (tx) => {
        const [row] = await tx.$queryRaw<{ role: string | null; me: string | null }[]>`SELECT app.staff_role()::text AS role, app.user_id()::text AS me`;
        if (!(REPORT_RECIPIENT_ROLES as readonly string[]).includes(row?.role ?? '') || row?.me !== by) return false;
        return creditor === 'all' || (await tx.creditor.count({ where: { id: creditor } })) === 1;
      });
      const today = dayOf(new Date());
      const data = await asAuthor(async (tx) => {
        try {
          return await readReports(tx, creditor, today);
        } catch (error) {
          if (error instanceof ApiError) return null;
          throw error;
        }
      });
      if (!data) throw new GiveUp('NOT_ALLOWED');
      const facts = reportFacts(data, period, creditor !== 'all');
      // No name is in the facts; the masks stay as a second line.
      const user = minimize(reportCommentInput(facts));
      const summary = `${facts.figures.length} indicateurs, ${facts.weeks.length} sous-périodes, ${user.length} caractères`;
      let budgetMicro = 0;
      const record = (row: {
        outcome: 'SUGGESTED' | 'REFUSED_BY_GUARD' | 'FAILED' | 'OVER_BUDGET';
        output?: object;
        inputTokens?: number;
        outputTokens?: number;
        costMicro?: number;
      }) =>
        asApplication(async (tx) => {
          await tx.aiReportComment.create({
            data: {
              creditorId: creditor === 'all' ? null : creditor,
              period,
              askedBy: by,
              outcome: row.outcome,
              output: row.output,
              inputSummary: summary,
              model: ai.fast,
              promptVersion: REPORT_COMMENT_VERSION,
              inputTokens: row.inputTokens ?? 0,
              outputTokens: row.outputTokens ?? 0,
              costMicro: BigInt(row.costMicro ?? 0),
            },
            select: { id: true },
          });
          // At 80 % of the budget, the Director is told, once a month.
          await tx.$executeRaw`SELECT app.ai_budget_alert(${BigInt(budgetMicro)}::bigint)`;
        });
      const state = await asApplication(async (tx) => {
        const values = await SettingValues.read(tx);
        const [spent] = await tx.$queryRaw<{ micro: bigint }[]>`SELECT app.ai_spent() AS micro`;
        const [key] = await tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.ai_key()`;
        return { settings: aiSettings(values, REPORT_COMMENT_FEATURE), spent: Number(spent?.micro ?? 0n), key };
      });
      if (!state.settings.on) throw new GiveUp('AI_FEATURE_OFF');
      budgetMicro = state.settings.budgetMicro;
      // The budget is checked before the call (docs/ia.md): over it, nothing leaves until next month.
      if (state.spent >= state.settings.budgetMicro) return record({ outcome: 'OVER_BUDGET' });
      if (!state.key?.id || !state.key.value_cipher) throw new GiveUp('NO_KEY');
      const key = vault.open(state.key.id, state.key.value_cipher);
      let completion;
      try {
        completion = await ai.provider.complete({ model: ai.fast, system: REPORT_COMMENT_SYSTEM, user, maxTokens: MAX_TOKENS }, key);
      } catch {
        // The provider may have billed it all the same: counted at the most it could cost.
        const estimate = { inputTokens: Math.ceil((REPORT_COMMENT_SYSTEM.length + user.length) / 3), outputTokens: MAX_TOKENS };
        return record({ outcome: 'FAILED', ...estimate, costMicro: costOf(ai.price, { text: '', ...estimate }) });
      }
      const cost = { inputTokens: completion.inputTokens, outputTokens: completion.outputTokens, costMicro: costOf(ai.price, completion) };
      let parsed;
      try {
        parsed = reportCommentOutput.safeParse(JSON.parse(completion.text));
      } catch {
        parsed = null;
      }
      if (!parsed?.success) return record({ outcome: 'FAILED', ...cost });
      // A contact detail in the answer is refused as a threat would be: nothing of the kind was sent.
      if (refusedByGuard(parsed.data.paragraphs) || parsed.data.paragraphs.some((text) => minimize(text) !== text))
        return record({ outcome: 'REFUSED_BY_GUARD', ...cost });
      return record({ outcome: 'SUGGESTED', output: parsed.data, ...cost });
    },
  },
});
