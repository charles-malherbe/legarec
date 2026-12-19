import { z } from 'zod';
import { COLUMN_FIELDS } from '../csv/columns';
import { FIELD_LABELS, STATUS_LABELS } from '../csv/write';
import type { Enrichment } from '../enrich/enricher';
import { FIELDS, isUsable, recordShape, type FieldName, type RecordInput } from '../model/fields';

/** One line of a CRM: its id, and the text of its cells by column. An empty cell is absent. */
export interface CrmRecord {
  id: string;
  cells: Record<string, string>;
}
/** What a CRM must know how to do. Airtable is the first one (`airtable.ts`); another one is another class. */
export interface Crm {
  pages(): AsyncIterable<CrmRecord[]>;
  /** The record as it is now, or null if it is gone. */
  fresh(id: string): Promise<CrmRecord | null>;
  write(id: string, cells: Record<string, string>): Promise<void>;
}

const column = z.string().min(1).max(200);
/** Which column holds what. A file of the user, never in Git: it describes their base. */
export const crmMapping = z
  .strictObject({
    airtable: z.strictObject({ base: z.string().regex(/^app[A-Za-z0-9]{14}$/u), table: column, view: column.optional() }),
    /** What is read to find the company: our field, their column. */
    read: z.partialRecord(z.enum(COLUMN_FIELDS), column),
    /** What is completed, only where the cell is empty. */
    write: z.partialRecord(z.enum(FIELDS), column),
    /** A long text column, where each value says where it comes from. */
    provenance: column,
    /** The least sure status that is written. */
    minimum: z.enum(['VERIFIED', 'PROBABLE']).default('VERIFIED'),
  })
  .refine(({ read, write, provenance }) => Object.keys(write).length > 0 && ![...Object.values(read), ...Object.values(write)].includes(provenance));
export type CrmMapping = z.infer<typeof crmMapping>;

export interface Change {
  id: string;
  cells: Record<string, string>;
  lines: string[];
}
export interface Summary {
  seen: number;
  complete: number;
  unusable: number;
  refused: number;
  changed: number;
  unchanged: number;
  failed: number;
}

const day = (date: Date) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris' }).format(date);

/** What may be written in a record: found, sure enough, and only where nothing stands. */
export function changesOf(record: CrmRecord, enrichment: Enrichment, mapping: CrmMapping): Omit<Change, 'id'> {
  const cells: Record<string, string> = {};
  const lines: string[] = [];
  for (const [field, name] of Object.entries(mapping.write) as [FieldName, string][]) {
    const result = enrichment.fields[field];
    const sure = result?.status === 'VERIFIED' || (result?.status === 'PROBABLE' && mapping.minimum === 'PROBABLE');
    // `source` is null for a value the caller gave and nobody confirmed.
    if (!sure || !result.value?.length || !result.source || record.cells[name] || cells[name]) continue;
    cells[name] = Array.isArray(result.value) ? result.value.join(', ') : result.value;
    const details = [STATUS_LABELS[result.status], String(result.confidence).replace('.', ','), result.sourceUrl ?? result.source, result.method];
    lines.push(`${FIELD_LABELS[field]} : ${cells[name]} (${details.filter(Boolean).join(', ')})`);
  }
  return { cells, lines };
}

function recordIn(record: CrmRecord, mapping: CrmMapping): RecordInput | null {
  const values = Object.fromEntries(Object.entries(mapping.read).map(([field, name]) => [field, record.cells[name] ?? '']));
  if (!values.country) delete values.country;
  const parsed = recordShape.safeParse(values);
  return parsed.success && isUsable(parsed.data) ? parsed.data : null;
}

/**
 * Completes the incomplete records of a CRM. Nothing is written unless `write` asks for it, and then never over something:
 * the record is read again just before, since somebody may have filled it in the meantime. Where each value comes from goes
 * to the provenance column, above what it already says.
 */
export async function completeCrm(
  crm: Crm,
  mapping: CrmMapping,
  enrich: (record: RecordInput) => Promise<Enrichment>,
  options: { write: boolean; limit: number; onChange?: (change: Change) => void; now?: () => Date },
): Promise<Summary> {
  const summary: Summary = { seen: 0, complete: 0, unusable: 0, refused: 0, changed: 0, unchanged: 0, failed: 0 };
  const targets = Object.values(mapping.write);
  const now = options.now ?? (() => new Date());
  let asked = 0;
  for await (const page of crm.pages()) {
    for (const record of page) {
      if (asked >= options.limit) return summary;
      summary.seen += 1;
      if (targets.every((name) => record.cells[name])) {
        summary.complete += 1;
        continue;
      }
      const input = recordIn(record, mapping);
      if (!input) {
        summary.unusable += 1;
        continue;
      }
      asked += 1;
      try {
        const enrichment = await enrich(input);
        if (enrichment.refusedBy) {
          summary.refused += 1;
          continue;
        }
        const latest = options.write ? await crm.fresh(record.id) : record;
        const { cells, lines } = latest ? changesOf(latest, enrichment, mapping) : { cells: {}, lines: [] };
        if (!latest || !lines.length) {
          summary.unchanged += 1;
          continue;
        }
        if (options.write) {
          const before = latest.cells[mapping.provenance];
          const story = [`Enrichi le ${day(now())}`, ...lines.map((line) => `- ${line}`)].join('\n');
          await crm.write(record.id, { ...cells, [mapping.provenance]: (before ? `${story}\n\n${before}` : story).slice(0, 50_000) });
        }
        summary.changed += 1;
        options.onChange?.({ id: record.id, cells, lines });
      } catch {
        // One record that cannot be written does not stop the others; the total says it.
        summary.failed += 1;
      }
    }
  }
  return summary;
}
