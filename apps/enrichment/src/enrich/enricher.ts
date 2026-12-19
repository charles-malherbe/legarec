import type { AppLogger } from '../logging/logger';
import { comparisonKey, FIELDS, givenValues, malformation, type FieldName, type FieldValue, type RecordInput } from '../model/fields';
import type { FieldResult, Provenance } from '../model/result';
import { OPTED_OUT, settle, type Evidence, type Finding } from '../model/settle';
import type { OptOutList, Subject } from '../optout/optout';
import type { Source, SourceContext } from './source';

export type Refusal = 'OPT_OUT_LIST' | 'REGISTER';

export interface Enrichment {
  /** False when the time ran out before every source had finished: the fields concerned are retryable. */
  complete: boolean;
  /** Why nothing is returned: our own opt-out list, or an opposition recorded in the public register. */
  refusedBy?: Refusal;
  fields: Partial<Record<FieldName, FieldResult>>;
}
export interface EnrichOptions {
  overwrite: boolean;
  timeoutMs: number;
  /** The caller left. */
  signal?: AbortSignal;
}

/**
 * Runs the sources over one record, stage after stage (the sources of a stage run together), and settles each field.
 *
 * The opt-out list is read first, then before each stage with what was learned (the register gives the SIREN of a name), as
 * soon as a source reports a refused company or domain, and once more before answering. A refused record stops everything
 * and returns no value at all; a refused e-mail that was merely found is withheld alone.
 */
export class Enricher {
  constructor(
    private readonly stages: readonly (readonly Source[])[],
    private readonly optOut: OptOutList,
    private readonly logger: AppLogger,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async enrich(record: RecordInput, options: EnrichOptions): Promise<Enrichment> {
    const run = new Run(record, options, this.optOut, this.now);
    const timer = setTimeout(() => run.stop(), options.timeoutMs);
    const leave = () => run.stop();
    options.signal?.addEventListener('abort', leave, { once: true });
    if (options.signal?.aborted) leave();
    try {
      for (const stage of this.stages) {
        if (run.signal.aborted || run.checkRefusal()) break;
        // A source that ignores the signal is left behind: the answer does not wait for it.
        await Promise.race([Promise.all(stage.map((source) => this.runSource(source, run))), run.stopped]);
      }
      return run.answer(this.stages.flat());
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', leave);
      run.close();
    }
  }

  /** Never rejects: a source that fails takes nothing else down. */
  private async runSource(source: Source, run: Run): Promise<void> {
    const context = run.contextOf(source);
    try {
      if (source.applies(context)) await source.run(context);
    } catch (error) {
      if (run.signal.aborted) return;
      this.logger.warn({ source: source.id, errorType: error instanceof Error ? error.name : 'unknown' }, 'source failed');
      run.fail(source);
    }
    run.finish(source);
  }
}

/** The state of one enrichment: what was given, what was said, what is still running. */
class Run {
  private readonly controller = new AbortController();
  readonly signal = this.controller.signal;
  readonly stopped = new Promise<void>((resolve) => this.signal.addEventListener('abort', () => resolve(), { once: true }));
  private readonly given: Partial<Record<FieldName, string>>;
  private readonly findings: Finding[] = [];
  private readonly refutations = new Map<FieldName, Provenance>();
  private readonly unknowns = new Map<FieldName, { retryable: boolean }>();
  private readonly finished = new Set<Source>();
  private refusedBy: Refusal | null = null;
  private closed = false;

  constructor(
    private readonly record: RecordInput,
    private readonly options: EnrichOptions,
    private readonly optOut: OptOutList,
    private readonly now: () => Date,
  ) {
    this.given = givenValues(record);
    for (const [field, value] of Object.entries(this.given) as [FieldName, string][]) {
      const method = malformation(field, value);
      if (method) this.refutations.set(field, { source: 'input', sourceUrl: null, method, checkedAt: this.now().toISOString() });
    }
  }

  /** The time ran out, or the caller left. */
  stop(): void {
    this.controller.abort();
  }

  private refuse(by: Refusal): void {
    this.refusedBy ??= by;
    this.controller.abort();
  }

  close(): void {
    this.closed = true;
    this.controller.abort();
  }

  finish(source: Source): void {
    if (!this.signal.aborted) this.finished.add(source);
  }

  fail(source: Source): void {
    for (const field of source.provides) this.noteUnknown(field, true);
  }

  /** Reads the list again, with everything known by now. True, and the run stops, when the record is refused. */
  checkRefusal(): boolean {
    if (!this.refusedBy && this.subjects().some((subject) => this.optOut.refusals(subject).length > 0)) this.refuse('OPT_OUT_LIST');
    return this.refusedBy !== null;
  }

  /** Whom the record is about. A found e-mail is not here: refused, it is withheld alone. Nor a candidate: it may be someone else. */
  private subjects(): Subject[] {
    const { siren, siret, domain, email } = this.given;
    const found = this.findings.flatMap((finding) => {
      const subject = !finding.candidate && ['siren', 'siret', 'domain'].includes(finding.field) ? subjectOf(finding) : null;
      return subject ? [subject] : [];
    });
    return [{ siren, domain, email }, { siren: siret }, ...found];
  }

  contextOf(source: Source): SourceContext {
    const open = () => !this.closed && !this.signal.aborted;
    const owned = (field: FieldName) => {
      if (!source.provides.includes(field)) throw new RangeError('A source speaks only of the fields it declares.');
    };
    return {
      record: this.record,
      signal: this.signal,
      known: (field) => this.known(field),
      trust: (field) => this.trust(field),
      confirmed: (field) => this.confirmed(field),
      refuses: (subject) => this.optOut.refusals(subject).length > 0,
      refuse: () => {
        if (open()) this.refuse('REGISTER');
      },
      report: (field, { value, method, confidence, verifies = false, candidate = false, label, sourceUrl, checkedAt }) => {
        owned(field);
        if (!open()) return;
        this.findings.push({
          field,
          value,
          method,
          confidence,
          verifies,
          candidate,
          label: label ?? null,
          source: source.id,
          sourceUrl: sourceUrl ?? null,
          checkedAt: checkedAt ?? this.now().toISOString(),
        });
        this.checkRefusal();
      },
      refute: (field, { method, sourceUrl, checkedAt }) => {
        owned(field);
        if (open()) this.refutations.set(field, { source: source.id, sourceUrl: sourceUrl ?? null, method, checkedAt: checkedAt ?? this.now().toISOString() });
      },
      unknown: (field, retryable) => {
        owned(field);
        if (open()) this.noteUnknown(field, retryable);
      },
    };
  }

  private noteUnknown(field: FieldName, retryable: boolean): void {
    this.unknowns.set(field, { retryable: retryable || Boolean(this.unknowns.get(field)?.retryable) });
  }

  private known(field: FieldName): FieldValue | null {
    const given = this.given[field];
    // A phone number and a name keep their writing: only their own source can read them.
    if (given !== undefined && !this.refutations.has(field)) return field === 'phone' || field === 'company' ? given : comparisonKey(field, given);
    const settled = settle(field, null, this.evidence(field, []), false);
    return settled.status === 'VERIFIED' || settled.status === 'PROBABLE' ? settled.value : null;
  }

  private trust(field: FieldName): number | null {
    return this.known(field) === null ? null : (this.confirmed(field) ?? 1);
  }

  private confirmed(field: FieldName): number | null {
    const given = this.refutations.has(field) ? null : (this.given[field] ?? null);
    return settle(field, given, this.evidence(field, []), false).confidence;
  }

  private evidence(field: FieldName, sources: readonly Source[]): Evidence {
    const said = this.findings.filter((finding) => finding.field === field);
    const findings = said.filter((finding) => {
      const subject = subjectOf(finding);
      return !subject || this.optOut.refusals(subject).length === 0;
    });
    return {
      findings,
      refutation: this.refutations.get(field) ?? null,
      unknown: this.unknowns.get(field) ?? null,
      pending: sources.some((source) => source.provides.includes(field) && !this.finished.has(source)),
      withheld: findings.length < said.length,
    };
  }

  answer(sources: readonly Source[]): Enrichment {
    const asked = FIELDS.filter((field) => this.given[field] !== undefined || sources.some((source) => source.provides.includes(field)));
    if (this.checkRefusal())
      return { complete: true, refusedBy: this.refusedBy ?? undefined, fields: Object.fromEntries(asked.map((field) => [field, OPTED_OUT])) };
    return {
      complete: sources.every((source) => this.finished.has(source)),
      fields: Object.fromEntries(
        asked.map((field) => [field, settle(field, this.given[field] ?? null, this.evidence(field, sources), this.options.overwrite)]),
      ),
    };
  }
}

/** Whom a value designates, for the opt-out list; null for a value that designates nobody by itself. */
export function subjectOf({ field, value }: Pick<Finding, 'field' | 'value'>): Subject | null {
  if (typeof value !== 'string') return null;
  switch (field) {
    case 'siren':
    case 'siret':
    case 'headOfficeSiret':
      return { siren: value };
    case 'domain':
      return { domain: value };
    case 'email':
    case 'genericEmail':
      return { email: value };
    default:
      return null;
  }
}
