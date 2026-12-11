import { formatCents } from '@legarec/contracts';
import { portalStatusLabel, readStatementPrint, type StatementPrint } from '../modules/partners/statement-pdf';
import { SettingValues } from '../modules/settings/values';
import type { Vault } from '../modules/vault/vault';
import type { Transaction } from '../platform/database/database';
import { ApiError } from '../platform/errors/api-error';
import { startOfDay } from '../platform/format';
import { GiveUp } from '../platform/queue/errors';
import type { JobDefinition } from '../platform/queue/jobs';
import { aiSettings } from './ai.jobs';
import { minimize, refusedByGuard } from './guards';
import {
  CREDITOR_REPORT_SYSTEM,
  CREDITOR_REPORT_VERSION,
  creditorReportInput,
  creditorReportOutput,
  type CreditorReportFacts,
} from './prompts/creditor-report';
import { costOf, type AiSetup } from './provider';

/** Paramètres › Assistant IA: « Rapport rédigé au créancier » (question 313), off until the firm chooses it. */
export const CREDITOR_REPORT_FEATURE = 'ia9';
const MAX_TOKENS = 800;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
/** At most this many cases leave, by their rank: the rest is counted. */
const CASES_MAX = 40;
const money = (cents: number) => formatCents(cents, { decimals: 'always' });
const day = (value: string) => value.slice(0, 10).split('-').reverse().join('/');

/** The first and the last day of a month `2026-11-01`. */
export function monthSpan(first: string): { from: string; to: string; label: string } {
  const year = Number(first.slice(0, 4));
  const month = Number(first.slice(5, 7));
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const label = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.UTC(year, month - 1, 1));
  return { from: first.slice(0, 10), to: `${first.slice(0, 8)}${String(last).padStart(2, '0')}`, label };
}

/**
 * What the month says, without a person: cases by their rank (« Dossier 1 »), never their reference, the debtor nor the
 * creditor; payments and remittances as amounts; the actions of the firm as counts of the kinds of events the creditor sees.
 */
export function creditorReportFacts(print: StatementPrint, label: string, actions: { kind: string; count: number }[]): CreditorReportFacts {
  const kept = print.payments.filter((item) => !item.bounced);
  return {
    month: label,
    cases: print.cases.slice(0, CASES_MAX).map((item, index) => ({
      label: `Dossier ${index + 1}`,
      status: portalStatusLabel(item.status),
      openedOn: day(item.openedOn),
      entrusted: money(item.confided),
      recovered: money(item.recovered),
    })),
    payments: { count: kept.length, total: money(kept.reduce((sum, item) => sum + item.amount, 0)), bounced: print.payments.length - kept.length },
    remittances: print.remittances.map((item) => ({ on: day(item.on), collected: money(item.collected), fee: money(item.fee), net: money(item.net) })),
    actions,
  };
}

/** The kinds of events of the month the creditor sees on its cases, counted: never their title nor their detail. */
async function actionsOf(tx: Transaction, creditor: string, from: string, to: string) {
  const next = new Date(Date.parse(`${to}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const groups = await tx.caseEvent.groupBy({
    by: ['kind'],
    where: { creditorId: creditor, visibleToCreditor: true, occurredAt: { gte: startOfDay(from), lt: startOfDay(next) } },
    _count: { _all: true },
  });
  return groups.map((group) => ({ kind: group.kind, count: group._count._all })).sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind));
}

/**
 * The written report of a month (question 313): asked by the Director (or the manager under the administrative
 * delegation, question 431) for a draft; the month read with their rights,
 * minimized, sent once to the advanced model, and written in the journal whatever happens. Shown « Proposé par l’IA »
 * until they apply or ignore it; applied, it fills the draft they still read, change and send themselves.
 */
export const creditorReportJobs = (setup: () => AiSetup | null, vault: Pick<Vault, 'open'>): Record<string, JobDefinition> => ({
  'creditor-report': {
    from: ['STAFF'],
    // A single try: a second one would be billed again, and the first one might already be.
    repeatable: false,
    run: async ({ payload, asAuthor, authorize }) => {
      const report = String(payload.report ?? '');
      const by = String(payload.by ?? '');
      if (!UUID.test(report) || !UUID.test(by)) throw new GiveUp('UNKNOWN_TASK');
      const ai = setup();
      if (!ai) throw new GiveUp('AI_OFF');
      // Still the one who asked, still allowed to write it (the Director, or the manager under the administrative
      // delegation, question 431), and the report still a draft they read.
      const asApplication = await authorize(async (tx) => {
        const [row] = await tx.$queryRaw<
          { writes: boolean | null; me: string | null }[]
        >`SELECT app.writes_creditor_reports() AS writes, app.user_id()::text AS me`;
        if (!row?.writes || row.me !== by) return false;
        return (await tx.creditorReport.count({ where: { id: report, status: 'DRAFT' } })) === 1;
      });
      const read = await asAuthor(async (tx) => {
        const row = await tx.creditorReport.findUnique({ where: { id: report }, select: { creditorId: true, month: true } });
        if (!row) return null;
        const span = monthSpan(row.month.toISOString().slice(0, 10));
        try {
          const print = await readStatementPrint(tx, row.creditorId, span.from, span.to);
          return { creditor: row.creditorId, facts: creditorReportFacts(print, span.label, await actionsOf(tx, row.creditorId, span.from, span.to)) };
        } catch (error) {
          if (error instanceof ApiError) return null;
          throw error;
        }
      });
      if (!read) throw new GiveUp('NOT_ALLOWED');
      const { facts } = read;
      // No name nor reference is in the facts; the masks stay as a second line.
      const user = minimize(creditorReportInput(facts));
      const summary = `${facts.cases.length} dossiers, ${facts.payments.count} encaissements, ${facts.actions.length} types d’actions, ${user.length} caractères`;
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
              creditorId: read.creditor,
              period: 'month',
              reportId: report,
              askedBy: by,
              outcome: row.outcome,
              output: row.output,
              inputSummary: summary,
              model: ai.advanced,
              promptVersion: CREDITOR_REPORT_VERSION,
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
        return { settings: aiSettings(values, CREDITOR_REPORT_FEATURE), spent: Number(spent?.micro ?? 0n), key };
      });
      if (!state.settings.on) throw new GiveUp('AI_FEATURE_OFF');
      budgetMicro = state.settings.budgetMicro;
      // The budget is checked before the call (docs/ia.md): over it, nothing leaves until next month.
      if (state.spent >= state.settings.budgetMicro) return record({ outcome: 'OVER_BUDGET' });
      if (!state.key?.id || !state.key.value_cipher) throw new GiveUp('NO_KEY');
      const key = vault.open(state.key.id, state.key.value_cipher);
      let completion;
      try {
        completion = await ai.provider.complete({ model: ai.advanced, system: CREDITOR_REPORT_SYSTEM, user, maxTokens: MAX_TOKENS }, key);
      } catch {
        // The provider may have billed it all the same: counted at the most it could cost.
        const estimate = { inputTokens: Math.ceil((CREDITOR_REPORT_SYSTEM.length + user.length) / 3), outputTokens: MAX_TOKENS };
        return record({ outcome: 'FAILED', ...estimate, costMicro: costOf(ai.price, { text: '', ...estimate }) });
      }
      const cost = { inputTokens: completion.inputTokens, outputTokens: completion.outputTokens, costMicro: costOf(ai.price, completion) };
      let parsed;
      try {
        parsed = creditorReportOutput.safeParse(JSON.parse(completion.text));
      } catch {
        parsed = null;
      }
      if (!parsed?.success) return record({ outcome: 'FAILED', ...cost });
      const texts = Object.values(parsed.data);
      // A contact detail, bank data, a threat or a score in the answer: refused, as nothing of the kind was sent.
      if (refusedByGuard(texts) || texts.some((text) => minimize(text) !== text)) return record({ outcome: 'REFUSED_BY_GUARD', ...cost });
      return record({ outcome: 'SUGGESTED', output: parsed.data, ...cost });
    },
  },
});
