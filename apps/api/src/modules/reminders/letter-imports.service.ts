import {
  LETTER_IMPORT_FIRST_DAY,
  LETTER_IMPORT_SUGGESTIONS,
  LETTER_IMPORTS_SHOWN,
  type LetterImportCase,
  type LetterImportRun,
  type LetterImports,
} from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { Audit } from '../../platform/audit/audit';
import { Clock } from '../../platform/clock';
import { Database } from '../../platform/database/database';
import { currentActor } from '../../platform/http/context';
import { conflict, forbidden, invalid, notFound } from '../../platform/errors/api-error';
import { dayOf, timeOf } from '../../platform/format';
import { RateLimits, type RateLimit } from '../../platform/limits/rate-limits';
import { Outbox } from '../../platform/queue/outbox';
import type { StaffActor } from '../cases/cases.service';

/** Imports asked by one account in an hour: each one may read MySendingBox a long time, on the queue of the letters. */
const IMPORTS: RateLimit = { name: 'letter-imports', max: 10, seconds: 3_600 };
/** `05/12/2026`, in Paris. */
const dayText = (at: Date) => {
  const day = dayOf(at);
  return `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
};
/** `05/12/2026 à 23:05`, in Paris. */
const momentText = (at: Date) => `${dayText(at)} à ${timeOf(at)}`;
/** An import asked or running for longer has stopped on the way: the worker went down meanwhile. */
const STALLED_MS = 3_600_000;

interface Row {
  id: string;
  sent_at: Date;
  postage: 'LETTER' | 'REGISTERED_LETTER';
  recipient_name: string | null;
  recipient_company: string | null;
  recipient_line: string | null;
  recipient_postal_code: string | null;
  recipient_city: string | null;
  tracking_number: string | null;
  delivered_at: Date | null;
  simulated: boolean;
}

/**
 * « Importer depuis MySendingBox » of Documents › Suivi des courriers (request of the user, 13/12/2026): the letters sent
 * through MySendingBox outside Legarec, read by the worker in the name of who asked, then matched with a case. The
 * Director, the Responsable du recouvrement, and the Developer for the Director under the administrative delegation: as
 * PostgreSQL knows them, whatever the session says. A letter is matched or dissociated by an SQL function that checks it all
 * again (`app.match_letter_import`, `app.unmatch_letter_import`): never on a case the caller does not act on.
 */
@Injectable()
export class LetterImportsService {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(RateLimits) private readonly limits: RateLimits,
  ) {}

  /** The Director, the manager, the Developer for the Director: read in the database, never in the session. */
  private async mayImport(): Promise<void> {
    const [row] = await this.database.tx.$queryRaw<{ may: boolean | null }[]>`
      SELECT app.staff_role() IN ('DIRECTOR', 'COLLECTION_MANAGER') OR app.reads_as_delegate(NULL) AS may`;
    if (row?.may !== true) throw forbidden();
  }

  /** The task of the worker, in the name of the caller: it reads MySendingBox from that day, then matches what it can. */
  async ask(since: string): Promise<void> {
    if (since < LETTER_IMPORT_FIRST_DAY || since > dayOf(this.clock.now())) throw invalid({ fields: ['since'] });
    await this.mayImport();
    await this.limits.take(IMPORTS, (currentActor() as StaffActor).userId);
    // Its row says where it stands, from now on: asked, then followed by the worker in the name of the caller. The day
    // alone is written: the rest is the default of the table (Prisma would write its own defaults, never granted).
    const [run] = await this.database.tx.$queryRaw<{ id: string }[]>`INSERT INTO letter_import_runs (since) VALUES (${since}::date) RETURNING id`;
    await this.outbox.add({ queue: 'letter', name: 'import-letters', payload: { since, run: run!.id } });
    await this.audit.log({ action: 'LETTERS_IMPORT_ASKED', params: { since } });
  }

  /** The last import asked by anyone who may import, as Suivi des courriers says it. */
  private async lastRun(): Promise<LetterImportRun | null> {
    const last = await this.database.tx.letterImportRun.findFirst({
      orderBy: [{ askedAt: 'desc' }, { id: 'desc' }],
      select: {
        since: true,
        status: true,
        failure: true,
        readCount: true,
        addedCount: true,
        matchedCount: true,
        earlierCount: true,
        askedAt: true,
        finishedAt: true,
      },
    });
    if (!last) return null;
    const going = last.status === 'ASKED' || last.status === 'RUNNING';
    // A day of the database, read as written.
    const since = last.since.toISOString().slice(0, 10);
    return {
      state: going && this.clock.now().getTime() - last.askedAt.getTime() > STALLED_MS ? 'STALLED' : last.status,
      since: `${since.slice(8, 10)}/${since.slice(5, 7)}/${since.slice(0, 4)}`,
      askedAt: momentText(last.askedAt),
      finishedAt: last.finishedAt ? momentText(last.finishedAt) : null,
      read: last.readCount,
      added: last.addedCount,
      matched: last.matchedCount,
      earlier: last.earlierCount,
      failure: last.failure,
    };
  }

  /**
   * Those waiting for a person, the most recent first, each with up to three cases one acts on of the same postal code, the
   * closest names first. Whoever may not import reads none: PostgreSQL shows them nothing.
   */
  async list(): Promise<LetterImports> {
    const { tx } = this.database;
    const rows = await tx.$queryRaw<(Row & { total: bigint })[]>`
      SELECT id, sent_at, postage::text AS postage, recipient_name, recipient_company, recipient_line, recipient_postal_code, recipient_city,
        tracking_number,
        delivered_at, simulated, count(*) OVER () AS total
      FROM letter_imports WHERE status = 'PENDING'
      ORDER BY sent_at DESC, id LIMIT ${LETTER_IMPORTS_SHOWN}`;
    const suggested = new Map<string, LetterImportCase[]>();
    const sought = rows.filter((row) => row.recipient_postal_code !== null).map((row) => row.id);
    if (sought.length)
      for (const found of await tx.$queryRaw<(LetterImportCase & { letter: string })[]>`
        SELECT i.id AS letter, s.id, s.reference, s.siret, s.debtor, s.creditor
        FROM letter_imports i CROSS JOIN LATERAL (
          SELECT c.id, c.reference, c.debtor_siret AS siret, coalesce(c.deposited_name, d.name) AS debtor, k.name AS creditor
          FROM cases c JOIN debtors d ON d.id = c.debtor_id JOIN creditors k ON k.id = c.creditor_id
          WHERE c.anonymized_at IS NULL AND replace(c.debtor_postal_code, ' ', '') = replace(i.recipient_postal_code, ' ', '')
            AND app.can_act_on_case(c.officer_id)
          ORDER BY greatest(similarity(lower(unaccent(coalesce(c.deposited_name, d.name))), lower(unaccent(coalesce(i.recipient_name, '')))),
              similarity(lower(unaccent(coalesce(c.deposited_name, d.name))), lower(unaccent(coalesce(i.recipient_company, ''))))) DESC,
            c.opened_on DESC, c.id
          LIMIT ${LETTER_IMPORT_SUGGESTIONS}
        ) s
        WHERE i.id = ANY (${sought}::uuid[])`) {
        const { letter, ...item } = found;
        suggested.set(letter, [...(suggested.get(letter) ?? []), item]);
      }
    return {
      run: await this.lastRun(),
      items: rows.map((row) => ({
        id: row.id,
        date: dayText(row.sent_at),
        channel: row.postage,
        recipient: row.recipient_name,
        company: row.recipient_company,
        line: row.recipient_line,
        postalCode: row.recipient_postal_code,
        city: row.recipient_city,
        tracking: row.tracking_number,
        delivered: row.delivered_at ? dayText(row.delivered_at) : null,
        simulated: row.simulated,
        suggestions: suggested.get(row.id) ?? [],
      })),
      total: Number(rows[0]?.total ?? 0),
    };
  }

  /**
   * « Rattacher à… » a case (409 once matched or ignored meanwhile, 403 a case the caller does not act on), or « Ignorer »,
   * and its « Annuler ».
   */
  async decide(id: string, decision: { caseId?: string; ignored?: boolean }): Promise<void> {
    const { tx } = this.database;
    await this.mayImport();
    if (decision.caseId !== undefined) {
      await tx.$queryRaw`SELECT app.match_letter_import(${id}::uuid, ${decision.caseId}::uuid)`;
      await this.audit.log({ action: 'LETTER_IMPORT_MATCHED', entity: { type: 'case', id: decision.caseId }, params: { letterImport: id } });
      return;
    }
    const [from, to] = decision.ignored ? (['PENDING', 'IGNORED'] as const) : (['IGNORED', 'PENDING'] as const);
    const { count } = await tx.letterImport.updateMany({ where: { id, status: from }, data: { status: to } });
    if (count === 0) throw (await tx.letterImport.findUnique({ where: { id }, select: { id: true } })) ? conflict('CHANGED') : notFound();
    await this.audit.log({ action: decision.ignored ? 'LETTER_IMPORT_IGNORED' : 'LETTER_IMPORT_RESTORED', entity: { type: 'letter_import', id } });
  }

  /** « Dissocier »: the letter leaves its case, with its files, and waits again for a person (409 when it was not matched). */
  async unmatch(id: string): Promise<void> {
    const { tx } = this.database;
    await this.mayImport();
    const found = await tx.letterImport.findUnique({ where: { id }, select: { caseId: true } });
    await tx.$executeRaw`SELECT app.unmatch_letter_import(${id}::uuid)`;
    await this.audit.log({
      action: 'LETTER_IMPORT_UNMATCHED',
      ...(found?.caseId ? { entity: { type: 'case', id: found.caseId } } : {}),
      params: { letterImport: id },
    });
  }
}
