import { IMPORT_COLUMNS } from '@legarec/contracts';
import { GiveUp } from '../platform/queue/errors';
import type { JobDefinition } from '../platform/queue/jobs';
import { SettingValues } from '../modules/settings/values';
import type { Vault } from '../modules/vault/vault';
import { aiSettings } from './ai.jobs';
import { minimize, refusedByGuard } from './guards';
import { IMPORT_COLUMNS_SYSTEM, IMPORT_COLUMNS_VERSION, importColumnsInput, importColumnsOutput, shapeOf } from './prompts/import-columns';
import { costOf, type AiSetup } from './provider';

/** Paramètres › Assistant IA: the proposal of the columns of an import (06/12/2026). */
export const IMPORT_COLUMNS_FEATURE = 'ia7';
const MAX_TOKENS = 400;
type Cell = string | number | boolean | null;

/**
 * The columns of a file of invoices the Director imports (06/12/2026): asked by the Director, from the names of the columns
 * and the shape of their values only, written in the journal whatever happens. Never applied: the Director applies it, or
 * ignores it, and chooses the columns.
 */
export const importColumnsJobs = (setup: () => AiSetup | null, vault: Pick<Vault, 'open'>): Record<string, JobDefinition> => ({
  'import-columns': {
    from: ['STAFF'],
    // A single try: a second one would be billed again.
    repeatable: false,
    run: async ({ payload, asAuthor, authorize }) => {
      const id = String(payload.import);
      const by = String(payload.by ?? '');
      const ai = setup();
      if (!ai) throw new GiveUp('AI_OFF');
      // Read with the rights of the Director: their own import, still waiting for its columns.
      const found = await asAuthor((tx) =>
        tx.claimImport.findFirst({
          where: { id, byStaff: true, uploadedBy: by, status: 'PENDING', expiresAt: { gt: new Date() } },
          select: { headers: true, pendingRows: true },
        }),
      );
      const rows = (found?.pendingRows as Cell[][] | null | undefined) ?? [];
      const [header = [], ...body] = rows;
      if (rows.length < 2) throw new GiveUp('NOTHING_TO_READ');
      const asApplication = await authorize(() => Promise.resolve(true));
      // Each column of the file, by its name and the shape of its values; a name that says more than a column is masked.
      const columns = header
        .map((cell, index) => ({ name: String(cell ?? '').trim(), index }))
        .filter((column) => column.name !== '')
        .slice(0, 60)
        .map((column) => ({ name: column.name, shape: shapeOf(body.map((row) => row[column.index])) }));
      const names = columns.map((column) => column.name);
      const user = minimize(importColumnsInput(columns.map((column) => ({ ...column, name: column.name.slice(0, 80) }))));
      const summary = `${columns.length} colonnes, ${body.length} lignes, ${user.length} caractères`;
      let budgetMicro = 0;
      const record = (data: {
        outcome: 'SUGGESTED' | 'REFUSED_BY_GUARD' | 'FAILED' | 'OVER_BUDGET';
        output?: object;
        inputTokens?: number;
        outputTokens?: number;
        costMicro?: number;
      }) =>
        asApplication(async (tx) => {
          await tx.aiImportColumns.create({
            data: {
              importId: id,
              askedBy: by,
              inputSummary: summary,
              model: ai.fast,
              promptVersion: IMPORT_COLUMNS_VERSION,
              outcome: data.outcome,
              output: data.output,
              inputTokens: data.inputTokens ?? 0,
              outputTokens: data.outputTokens ?? 0,
              costMicro: BigInt(data.costMicro ?? 0),
            },
            select: { id: true },
          });
          await tx.$executeRaw`SELECT app.ai_budget_alert(${BigInt(budgetMicro)}::bigint)`;
        });
      const state = await asApplication(async (tx) => {
        const values = await SettingValues.read(tx);
        const [spent] = await tx.$queryRaw<{ micro: bigint }[]>`SELECT app.ai_spent() AS micro`;
        const [key] = await tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.ai_key()`;
        return { settings: aiSettings(values, IMPORT_COLUMNS_FEATURE), spent: Number(spent?.micro ?? 0n), key };
      });
      if (!state.settings.on) throw new GiveUp('AI_FEATURE_OFF');
      budgetMicro = state.settings.budgetMicro;
      if (state.spent >= state.settings.budgetMicro) {
        await record({ outcome: 'OVER_BUDGET' });
        return;
      }
      if (!state.key?.id || !state.key.value_cipher) throw new GiveUp('NO_KEY');
      const key = vault.open(state.key.id, state.key.value_cipher);
      let completion;
      try {
        completion = await ai.provider.complete({ model: ai.fast, system: IMPORT_COLUMNS_SYSTEM, user, maxTokens: MAX_TOKENS }, key);
      } catch {
        const estimate = { inputTokens: Math.ceil((IMPORT_COLUMNS_SYSTEM.length + user.length) / 3), outputTokens: MAX_TOKENS };
        await record({ outcome: 'FAILED', ...estimate, costMicro: costOf(ai.price, { text: '', ...estimate }) });
        return;
      }
      const cost = { inputTokens: completion.inputTokens, outputTokens: completion.outputTokens, costMicro: costOf(ai.price, completion) };
      let parsed;
      try {
        parsed = importColumnsOutput(names).safeParse(JSON.parse(completion.text));
      } catch {
        parsed = null;
      }
      if (!parsed?.success) {
        await record({ outcome: 'FAILED', ...cost });
        return;
      }
      const chosen = IMPORT_COLUMNS.map((column) => parsed.data[column]).filter((value): value is string => value !== null);
      if (refusedByGuard(chosen)) {
        await record({ outcome: 'REFUSED_BY_GUARD', ...cost });
        return;
      }
      await record({ outcome: 'SUGGESTED', output: parsed.data, ...cost });
    },
  },
});
