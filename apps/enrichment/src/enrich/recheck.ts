import type { RecordInput } from '../model/fields';
import { OPTED_OUT } from '../model/settle';
import type { FieldResult } from '../model/result';
import type { OptOutList } from '../optout/optout';
import { subjectOf, type Enrichment } from './enricher';

/**
 * Reads the opt-out list again over a result that has waited: whoever refused since then is left out of the answer, the whole
 * record when it is about them, the found value alone otherwise.
 */
export function recheck(enrichment: Enrichment, record: RecordInput, optOut: OptOutList): Enrichment {
  if (enrichment.refusedBy) return enrichment;
  const refuses = (field: string, value: FieldResult['value']) => {
    const subject = value === null ? null : subjectOf({ field: field as never, value });
    return subject !== null && optOut.refusals(subject).length > 0;
  };
  const entries = Object.entries(enrichment.fields);
  const given = [{ siren: record.siren, domain: record.website, email: record.email }, { siren: record.siret }].some(
    (subject) => optOut.refusals(subject).length > 0,
  );
  const about = entries.some(([field, result]) => ['siren', 'siret', 'domain'].includes(field) && refuses(field, result.value));
  if (given || about) return { complete: true, refusedBy: 'OPT_OUT_LIST', fields: Object.fromEntries(entries.map(([field]) => [field, OPTED_OUT])) };
  return {
    ...enrichment,
    fields: Object.fromEntries(
      entries.map(([field, result]) => {
        if (refuses(field, result.value)) return [field, OPTED_OUT];
        const kept = { ...result };
        if (kept.found && refuses(field, kept.found.value)) Object.assign(kept, { found: undefined, status: 'UNVERIFIED' });
        if (kept.candidates) kept.candidates = kept.candidates.filter((item) => !refuses(field, item.value));
        return [field, kept];
      }),
    ),
  };
}

/** A later attempt never loses what an earlier one had found. */
export function merge(before: Enrichment | null, after: Enrichment): Enrichment {
  if (!before || after.refusedBy || before.refusedBy) return after;
  const silent = (result: FieldResult | undefined) => !result || result.status === 'UNKNOWN' || result.status === 'INCOMPLETE';
  const fields = { ...after.fields };
  for (const [field, result] of Object.entries(before.fields) as [keyof typeof fields, FieldResult][])
    if (silent(fields[field]) && !silent(result)) fields[field] = result;
  return { complete: after.complete, fields };
}
