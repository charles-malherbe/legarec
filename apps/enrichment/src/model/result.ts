import type { FieldValue } from './fields';

/** What is said of a field. A closed list, documented in the README: a client may switch on it. */
export const STATUSES = [
  'VERIFIED', // confirmed at its source
  'PROBABLE', // found, not fully confirmed
  'AMBIGUOUS', // several candidates, none chosen
  'CONFLICT', // the given value is kept, a source says another one (`found`)
  'INVALID', // the given value is kept, but it is malformed or its source refutes it
  'UNVERIFIED', // the given value is kept, nothing confirmed nor refuted it
  'UNKNOWN', // the source did not answer, or could not tell
  'INCOMPLETE', // the time ran out before the sources had finished
  'NOT_FOUND', // looked for, not found
  'OPTED_OUT', // its holder refused: nothing is returned
] as const;
export type Status = (typeof STATUSES)[number];

export interface Provenance {
  /** The id of the source: « registry », « vies », « website »… */
  source: string;
  sourceUrl: string | null;
  /** How the source established it: « siren-lookup », « legal-notice »… */
  method: string;
  /** ISO 8601. The day of the check itself, when it comes from the cache. */
  checkedAt: string;
}
export interface Found extends Provenance {
  value: FieldValue;
  status: 'VERIFIED' | 'PROBABLE';
  confidence: number;
}
export interface Candidate extends Provenance {
  value: FieldValue;
  /** What tells it from the others: a name, a town. */
  label: string | null;
  confidence: number;
}

export interface FieldResult {
  value: FieldValue | null;
  status: Status;
  /** 0 to 1; null when nothing was established about the value. */
  confidence: number | null;
  source: string | null;
  sourceUrl: string | null;
  method: string | null;
  checkedAt: string | null;
  /** Asking again later may say more. */
  retryable: boolean;
  /** CONFLICT: what the source says, left aside. */
  found?: Found;
  /** AMBIGUOUS: the likeliest first. */
  candidates?: Candidate[];
  /** With `overwrite`: the given value that was replaced. */
  replaced?: string;
}
