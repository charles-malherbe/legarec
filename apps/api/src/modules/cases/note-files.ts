import { CASE_NOTE_KIND, CASE_NOTE_TITLES, invoiceKey, isDay, type NoteLine, type NotePlan, type NoteProblem } from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { Audit } from '../../platform/audit/audit';
import { Database } from '../../platform/database/database';
import { conflict } from '../../platform/errors/api-error';
import { withoutCodes } from '../debtor-access/code-out';

type Row = { key: string; case_id: string; debtor: string; creditor: string; forgotten: boolean };
const inParis = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' });
const sameNote = (caseId: string, on: string, text: string) => JSON.stringify([caseId, on, text]);

/** The notes of a file, written for the creditor in the history of the case their invoice says (30/12/2026). */
@Injectable()
export class NoteFiles {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Audit) private readonly audit: Audit,
  ) {}

  async preview(lines: NoteLine[]): Promise<NotePlan> {
    const { tx } = this.database;
    const keys = [...new Set(lines.map((line) => invoiceKey(line.invoice)))];
    // Only the cases the person reads: PostgreSQL shows no other.
    const found = await tx.$queryRaw<Row[]>`
      SELECT DISTINCT upper(regexp_replace(i.number, '\\s', '', 'g')) AS key, i.case_id, d.name AS debtor, k.name AS creditor, c.anonymized_at IS NOT NULL AS forgotten
      FROM case_invoices i JOIN cases c ON c.id = i.case_id JOIN debtors d ON d.id = c.debtor_id JOIN creditors k ON k.id = c.creditor_id
      WHERE upper(regexp_replace(i.number, '\\s', '', 'g')) = ANY (${keys}::text[])`;
    const casesOf = new Map<string, Row[]>();
    for (const row of found) casesOf.set(row.key, [...(casesOf.get(row.key) ?? []), row]);
    const written = await tx.caseEvent.findMany({
      where: { caseId: { in: [...new Set(found.map((row) => row.case_id))] }, kind: CASE_NOTE_KIND, visibleToCreditor: true },
      select: { caseId: true, detail: true, occurredAt: true },
    });
    const known = new Set(written.map((note) => sameNote(note.caseId, inParis.format(note.occurredAt), note.detail ?? '')));
    const today = inParis.format(new Date());
    const plan: NotePlan = { notes: [], already: 0, problems: [] };
    for (const { line, invoice, on, text } of lines) {
      const refuse = (reason: NoteProblem) => plan.problems.push({ line, invoice, reason });
      const [only, ...others] = casesOf.get(invoiceKey(invoice)) ?? [];
      if (!only) refuse('INVOICE_UNKNOWN');
      else if (others.length > 0) refuse('INVOICE_SHARED');
      else if (only.forgotten) refuse('CASE_FORGOTTEN');
      else if (!isDay(on) || on > today) refuse('DAY_INVALID');
      else if (!text) refuse('TEXT_MISSING');
      else {
        // An access code never leaves with a note the creditor reads.
        const clean = withoutCodes(text, []);
        const key = sameNote(only.case_id, on, clean);
        if (known.has(key)) plan.already += 1;
        else plan.notes.push({ line, caseId: only.case_id, debtor: only.debtor, creditor: only.creditor, invoice, on, text: clean });
        known.add(key);
      }
    }
    return plan;
  }

  /** What the summary said, or nothing: all in one transaction, one import at a time. */
  async write(lines: NoteLine[], expected: number): Promise<{ imported: number }> {
    const { tx } = this.database;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('note-imports'))`;
    const { notes } = await this.preview(lines);
    if (notes.length !== expected) throw conflict('CHANGED');
    for (const note of notes) {
      const [row] = await tx.$queryRaw<{ done: boolean }[]>`
        SELECT app.import_case_note(${note.caseId}::uuid, ${CASE_NOTE_TITLES.creditor}, ${note.text}, ${note.on}::date) AS done`;
      if (!row!.done) throw conflict('CHANGED');
    }
    await this.audit.log({ action: 'CASE_NOTES_IMPORTED', params: { count: notes.length } });
    return { imported: notes.length };
  }
}
