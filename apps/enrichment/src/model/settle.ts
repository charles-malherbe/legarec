import { comparisonKey, type FieldName, type FieldValue } from './fields';
import type { Candidate, FieldResult, Found, Provenance } from './result';

/** What a source says of a field. */
export interface Finding extends Provenance {
  field: FieldName;
  value: FieldValue;
  /** 0 to 1, set by the source for its method (README, « Confiance »). */
  confidence: number;
  /** The method confirms the value where it is authoritative (register by SIREN, legal notice…). */
  verifies: boolean;
  /** One possibility among others: never returned as the value, unless something else confirms it. */
  candidate: boolean;
  label: string | null;
}
export interface Evidence {
  findings: readonly Finding[];
  /** The given value was refuted: by its form, or by a source. */
  refutation: Provenance | null;
  /** A source could not answer. */
  unknown: { retryable: boolean } | null;
  /** The time ran out on a source of this field. */
  pending: boolean;
  /** Something was found, and withheld: its holder is on the opt-out list. */
  withheld: boolean;
}

export const VERIFIED_FROM = 0.9;
export const KEPT_FROM = 0.5;
/** A value nothing verifies never looks verified, however many sources repeat it. */
const PROBABLE_MAX = 0.89;
/** Closer than this, two values are not told apart. */
const MARGIN = 0.15;

interface Group {
  best: Finding;
  confidence: number;
  /** 2 verified, 1 probable, 0 candidates only. */
  tier: 0 | 1 | 2;
}

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * The findings that say the same value, together. Independent sources add up (1 − Π(1 − c)); one source counts once, by its
 * best finding. Without a verifying method the result stays under 0.9.
 */
function grouped(field: FieldName, findings: readonly Finding[]): Group[] {
  const byKey = new Map<string, Finding[]>();
  for (const finding of findings) {
    const key = comparisonKey(field, finding.value);
    byKey.set(key, [...(byKey.get(key) ?? []), finding]);
  }
  const verified = (finding: Finding) => finding.verifies && !finding.candidate && finding.confidence >= VERIFIED_FROM;
  return [...byKey.values()]
    .map((same): Group => {
      const ranked = same.toSorted(
        (a, b) => Number(verified(b)) - Number(verified(a)) || Number(a.candidate) - Number(b.candidate) || b.confidence - a.confidence,
      );
      const bySource = new Map<string, number>();
      for (const finding of same) bySource.set(finding.source, Math.max(bySource.get(finding.source) ?? 0, finding.confidence));
      const together = 1 - [...bySource.values()].reduce((left, confidence) => left * (1 - confidence), 1);
      const best = ranked[0]!;
      const tier = verified(best) ? 2 : same.some((finding) => !finding.candidate) ? 1 : 0;
      return { best, tier, confidence: round(tier === 2 ? together : Math.min(together, PROBABLE_MAX)) };
    })
    .filter((group) => group.tier === 0 || group.confidence >= KEPT_FROM)
    .toSorted((a, b) => b.tier - a.tier || b.confidence - a.confidence);
}

const provenance = ({ source, sourceUrl, method, checkedAt }: Provenance): Provenance => ({ source, sourceUrl, method, checkedAt });
const foundOf = (group: Group): Found => ({
  value: group.best.value,
  status: group.tier === 2 ? 'VERIFIED' : 'PROBABLE',
  confidence: group.confidence,
  ...provenance(group.best),
});
const candidateOf = (group: Group): Candidate => ({
  value: group.best.value,
  label: group.best.label,
  confidence: group.confidence,
  ...provenance(group.best),
});

const NOWHERE = { source: null, sourceUrl: null, method: null, checkedAt: null } as const;

/**
 * The answer for one field, from what the caller gave and what the sources said. The given value is never replaced, unless
 * `overwrite` asks for it and a single value was found; a disagreement is said, with the value found and its source.
 */
export function settle(field: FieldName, given: string | null, evidence: Evidence, overwrite: boolean): FieldResult {
  const isGiven = (group: Group) => given !== null && comparisonKey(field, group.best.value) === comparisonKey(field, given);
  // A value its source refutes is not saved by another source that still publishes it.
  const groups = grouped(field, evidence.findings).filter((group) => !evidence.refutation || !isGiven(group));
  const [top, second] = groups;
  const alone = top !== undefined && top.tier > 0 && (second === undefined || second.tier < top.tier || top.confidence - second.confidence >= MARGIN);
  // Unsettled sources could still confirm or contradict anything that is not verified.
  const retryable = evidence.pending || Boolean(evidence.unknown?.retryable);
  // Among several values, the given one is no longer a guess: the caller chose it.
  const matching = groups.find(isGiven);

  if (matching && (matching === top || (!alone && matching.tier === top?.tier))) {
    const { status, confidence, ...from } = foundOf(matching);
    return { ...from, value: given, status, confidence, retryable: status !== 'VERIFIED' && retryable };
  }
  if (top && alone) {
    const found = foundOf(top);
    const open = found.status !== 'VERIFIED' && retryable;
    if (given === null) return { ...found, retryable: open };
    if (overwrite) return { ...found, retryable: open, replaced: given };
    return { ...NOWHERE, value: given, status: 'CONFLICT', confidence: null, retryable: open, found };
  }
  if (top) return { ...NOWHERE, value: given, status: 'AMBIGUOUS', confidence: null, retryable, candidates: groups.map(candidateOf) };

  const nothing = { ...NOWHERE, value: given, confidence: null, retryable };
  if (evidence.refutation) return { ...nothing, ...provenance(evidence.refutation), status: 'INVALID' };
  if (evidence.withheld) return { ...nothing, status: given === null ? 'OPTED_OUT' : 'UNVERIFIED', retryable: false };
  if (evidence.pending) return { ...nothing, status: 'INCOMPLETE' };
  if (evidence.unknown) return { ...nothing, status: 'UNKNOWN' };
  return { ...nothing, status: given === null ? 'NOT_FOUND' : 'UNVERIFIED' };
}

/** Nothing of a refused record is returned, not even what was given. */
export const OPTED_OUT: FieldResult = { ...NOWHERE, value: null, status: 'OPTED_OUT', confidence: null, retryable: false };
