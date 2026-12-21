import type { Subject } from '../optout/optout';
import type { FieldName, FieldValue, RecordInput } from '../model/fields';

export interface Report {
  value: FieldValue;
  method: string;
  confidence: number;
  verifies?: boolean;
  candidate?: boolean;
  label?: string;
  sourceUrl?: string;
  /** The day of the check, when it comes from the cache; now otherwise. */
  checkedAt?: string;
}

/** What a source may read and say while it runs. Once the time is out, or the record refused, nothing it says counts. */
export interface SourceContext {
  readonly record: RecordInput;
  /** Aborted when the time runs out, when the caller leaves, or when the record turns out to be refused. */
  readonly signal: AbortSignal;
  /** The given value if it is well formed (a SIREN without spaces, a domain in ASCII), else the single value the earlier sources established. */
  known(field: FieldName): FieldValue | null;
  /**
   * How sure that value is, 0 to 1: what is deduced from it can be no surer. A given value that nothing contradicts counts
   * for 1: the caller says it. Null when nothing is known.
   */
  trust(field: FieldName): number | null;
  /** The same, of what the sources confirmed alone: null for a given value that none of them has confirmed. */
  confirmed(field: FieldName): number | null;
  /** To ask before any request towards a domain or a company the orchestrator has not seen yet (a redirect, a candidate). */
  refuses(subject: Subject): boolean;
  /** The public register records that this company refuses: the record stops there, as if it were on the opt-out list. */
  refuse(): void;
  report(field: FieldName, report: Report): void;
  /** The given value is wrong: the register does not know it, the mail server refuses it. */
  refute(field: FieldName, reason: { method: string; sourceUrl?: string; checkedAt?: string }): void;
  /** The source could not tell about this field. */
  unknown(field: FieldName, retryable: boolean): void;
}

/**
 * One source of values: the register, VIES, the site of the company… It reports as it finds, so that a partial answer holds
 * what was found before the time ran out. Throwing means it could not answer: its fields are UNKNOWN, and may be asked again.
 */
export interface Source {
  readonly id: string;
  readonly provides: readonly FieldName[];
  /** False when nothing known leads to it: it is not called, its fields are simply not found. */
  applies(context: Pick<SourceContext, 'record' | 'known'>): boolean;
  run(context: SourceContext): Promise<void>;
}
