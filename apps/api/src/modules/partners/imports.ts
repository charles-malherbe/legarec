import {
  ADDED_IMPORT_COLUMNS,
  IMPORT_COLUMNS,
  isValidSiret,
  newClaim,
  parseCents,
  type ImportColumn,
  type ImportReport,
  type importDone,
} from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { readSheet } from 'read-excel-file/node';
import type { z } from 'zod';
import { Database } from '../../platform/database/database';
import { RateLimits } from '../../platform/limits/rate-limits';
import { ApiError, conflict, notFound } from '../../platform/errors/api-error';
import { Audit } from '../../platform/audit/audit';
import { withinZipLimits } from './zip-limits';

type Cell = string | number | boolean | Date | null | undefined;
type Claim = z.infer<typeof newClaim>;
/** The columns of the model the portal gives (`modele-depot-creances.csv`). */
const COLUMNS = IMPORT_COLUMNS;
/** For each column of the model, the column of the file that holds it (06/12/2026); none, the model's own name. */
export type ColumnChoice = Partial<Record<ImportColumn, string | null>>;
const LINES_MAX = 5000;
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const CSV = new Set(['text/csv', 'application/vnd.ms-excel', 'text/plain', 'application/csv']);

/** One line of CSV after another, quotes and doubled quotes understood; `;` or `,`, whichever the first line uses. */
export function csvRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/u, '');
  const firstLine = clean.split(/\r?\n/u, 1)[0] ?? '';
  const separator = (firstLine.match(/;/gu)?.length ?? 0) >= (firstLine.match(/,/gu)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < clean.length; index += 1) {
    const char = clean[index]!;
    if (quoted) {
      if (char === '"' && clean[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell === '') quoted = true;
    else if (char === separator) {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && clean[index + 1] === '\n') index += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      if (rows.length > LINES_MAX + 1) break;
    } else cell += char;
  }
  if (cell !== '' || row.length) rows.push([...row, cell]);
  return rows;
}

const text = (cell: Cell) => (cell instanceof Date ? cell.toISOString().slice(0, 10) : cell === null || cell === undefined ? '' : String(cell)).trim();
/** `31/12/2026`, `2026-12-31` or a date of Excel. */
function dayOf(cell: Cell): string | null {
  if (cell instanceof Date) return Number.isNaN(cell.getTime()) ? null : cell.toISOString().slice(0, 10);
  const value = text(cell);
  const french = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/u.exec(value);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  const [year, month, day] = french ? [french[3], french[2], french[1]] : iso ? [iso[1], iso[2], iso[3]] : [];
  if (!year) return null;
  const date = `${year}-${month!.padStart(2, '0')}-${day!.padStart(2, '0')}`;
  return new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date ? date : null;
}
/** Several addresses or numbers in one cell, separated by « | » (the « ; » already separates the columns). */
const valuesOf = (cell: Cell) =>
  text(cell)
    .split('|')
    .map((value) => value.trim())
    .filter(Boolean);
const emailKey = (value: string) => value.toLowerCase();
const phoneKey = (value: string) => value.replace(/\D/gu, '').replace(/^33(?=[1-9])/u, '0');
/** The first value stays the first; the others follow once each, in the order they come. */
function merged(first: string, others: string[], found: string[], key: (value: string) => string) {
  const all = [first, ...others, ...found].filter(Boolean);
  const kept = all.filter((value, index) => all.findIndex((other) => key(other) === key(value)) === index);
  return { first: kept[0] ?? '', others: kept.slice(1) };
}
const amountOf = (cell: Cell) => (typeof cell === 'number' ? Math.round(cell * 100) : parseCents(text(cell)));

/** One line, « 12 rue Haute, 01000 Bourg-en-Bresse »: PostgreSQL separates it again when the case opens. Excel drops the first zero. */
function addressOf(street: string, postalCell: Cell, city: string): string {
  const digits = text(postalCell).replace(/\s/gu, '');
  const postalCode = /^\d{4}$/u.test(digits) ? `0${digits}` : digits;
  // Without a street the line is refused as before; an address that already holds them is not said twice.
  if (!street || (!postalCode && !city)) return street;
  const has = (part: string) => part === '' || street.toLowerCase().includes(part.toLowerCase());
  return has(postalCode) && has(city) ? street : `${street}, ${[postalCode, city].filter(Boolean).join(' ')}`;
}

/** What a line cannot do without: the others may stay empty. */
const REQUIRED = new Set<ImportColumn>(['debiteur', 'adresse', 'numero_facture', 'date_emission', 'date_echeance', 'montant_ttc']);
/** The lines kept while the columns are chosen: dates as days, the rest as read. */
const kept = (rows: Cell[][]) => rows.map((row) => row.map((cell) => (cell instanceof Date ? text(cell) : typeof cell === 'number' ? cell : text(cell))));
/** The names of the columns of the file, as written, without the empty ones. */
const headersOf = (rows: Cell[][]) =>
  (rows[0] ?? [])
    .map((cell) => text(cell).slice(0, 200))
    .filter(Boolean)
    .slice(0, 60);

/** Each line read and checked; the claims of one debtor go together, as one deposit. */
export function readClaims(
  rows: Cell[][],
  chosen?: ColumnChoice,
): { lines: number; claims: Claim[]; contacts: number; errors: ImportReport['errors']; missing: ImportColumn[] } {
  const [header = [], ...body] = rows;
  const names = header.map((cell) => text(cell).toLowerCase());
  // A column chosen for a column of the model; without a choice, the column of the model's own name.
  const indexOf = (column: ImportColumn) => {
    const wanted = chosen && column in chosen ? chosen[column] : column;
    return wanted ? names.indexOf(wanted.trim().toLowerCase()) : -1;
  };
  const at = (row: Cell[], column: ImportColumn) => {
    const index = indexOf(column);
    return index < 0 ? undefined : row[index];
  };
  const errors: ImportReport['errors'] = [];
  // Without a choice, every column must be there; with one, those left out stay empty, and the checks of each line say
  // what an empty column lacks.
  const missing = COLUMNS.filter((column) => indexOf(column) < 0 && (chosen || !ADDED_IMPORT_COLUMNS.has(column)));
  const required = chosen ? missing.filter((column) => REQUIRED.has(column)) : missing;
  if (required.length) return { lines: 0, claims: [], contacts: 0, missing, errors: [{ line: 1, message: `Colonnes manquantes : ${required.join(', ')}` }] };
  const lines = body.filter((row) => row.some((cell) => text(cell) !== ''));
  if (lines.length > LINES_MAX)
    return { lines: lines.length, claims: [], contacts: 0, missing, errors: [{ line: 1, message: `Plus de ${LINES_MAX} lignes : découpez le fichier.` }] };
  const groups = new Map<string, Claim>();
  body.forEach((row, index) => {
    const line = index + 2;
    if (!row.some((cell) => text(cell) !== '')) return;
    const number = text(at(row, 'numero_facture'));
    const shown = number.slice(0, 20);
    const issuedOn = dayOf(at(row, 'date_emission'));
    const dueOn = dayOf(at(row, 'date_echeance'));
    const amount = amountOf(at(row, 'montant_ttc'));
    const siret = text(at(row, 'siret')).replace(/\s/gu, '');
    const refused = (message: string) => errors.push({ line, message: message.slice(0, 200) });
    if (!text(at(row, 'debiteur'))) return refused('Nom du débiteur manquant');
    if (siret && !isValidSiret(siret)) return refused(`SIRET invalide pour la facture ${shown || '(sans numéro)'}`);
    if (!number) return refused('Numéro de facture manquant');
    if (!issuedOn || !dueOn) return refused(`${!issuedOn ? 'Date d’émission' : 'Échéance'} manquante ou illisible pour la facture ${shown}`);
    if (amount === null || amount <= 0) return refused(`Montant illisible (« ${text(at(row, 'montant_ttc')).slice(0, 20)} »)`);
    const key = `${text(at(row, 'debiteur')).toLowerCase()}|${siret}`;
    const known = groups.get(key);
    const invoice = { number, issuedOn, dueOn, amount };
    // Every address and number of the debtor, on any of its lines: the first given stays the first.
    const emails = merged(known?.email ?? '', known?.otherEmails ?? [], valuesOf(at(row, 'email')), emailKey);
    const phones = merged(known?.phone ?? '', known?.otherPhones ?? [], valuesOf(at(row, 'telephone')), phoneKey);
    const candidate: Claim = {
      ...(known ?? {
        debtor: text(at(row, 'debiteur')),
        siret,
        address: addressOf(text(at(row, 'adresse')), at(row, 'code_postal'), text(at(row, 'ville'))),
        invoices: [],
      }),
      email: emails.first,
      phone: phones.first,
      otherEmails: emails.others,
      otherPhones: phones.others,
      invoices: [...(known?.invoices ?? []), invoice],
    };
    const parsed = newClaim.safeParse(candidate);
    if (!parsed.success) return refused(parsed.error.issues[0]?.message ?? 'Ligne illisible');
    groups.set(key, parsed.data);
  });
  const claims = [...groups.values()];
  const contacts = claims.reduce((sum, claim) => sum + claim.otherEmails.length + claim.otherPhones.length, 0);
  return { lines: lines.length, claims, contacts, missing: [], errors: errors.slice(0, 200) };
}

/** The import of a file of claims by a creditor: read here, kept until confirmed, then deposited claim by claim. */
@Injectable()
export class ClaimImports {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(RateLimits) private readonly limits: RateLimits,
    @Inject(Audit) private readonly audit: Audit,
  ) {}

  /**
   * `forCreditor`: the Director imports for this creditor (30/11/2026); without it, the creditor signed in imports for itself.
   * The Director's imports are counted and kept by account, the creditor's by creditor.
   */
  async read(bytes: Uint8Array, declared: string, forCreditor?: string): Promise<ImportReport> {
    const [who] = await this.database.tx.$queryRaw<
      { user_id: string; creditor: string | null }[]
    >`SELECT app.user_id() AS user_id, app.partner_creditor() AS creditor`;
    const creditor = forCreditor ?? who!.creditor!;
    if (forCreditor && !(await this.database.tx.creditor.findFirst({ where: { id: forCreditor, status: 'ACTIVE' }, select: { id: true } }))) throw notFound();
    const owner = forCreditor ? who!.user_id : creditor;
    await this.limits.take({ name: 'claim-import', max: 20, seconds: 3600 }, owner);
    const type = declared.split(';')[0]!.trim().toLowerCase();
    let rows: Cell[][];
    try {
      if (type === XLSX) {
        if (!withinZipLimits(bytes)) throw new Error('zip');
        rows = (await readSheet(Buffer.from(bytes))) as Cell[][];
      } else if (CSV.has(type)) rows = csvRows(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      else throw new Error('type');
    } catch {
      throw new ApiError(422, 'UNREADABLE');
    }
    const { lines, claims, contacts, errors, missing } = readClaims(rows);
    const valid = claims.reduce((sum, claim) => sum + claim.invoices.length, 0);
    const total = claims.reduce((sum, claim) => sum + claim.invoices.reduce((all, invoice) => all + invoice.amount, 0), 0);
    // The Director's file without the columns of the model: its lines wait, until the columns are chosen (06/12/2026).
    const waits = Boolean(forCreditor) && missing.length > 0 && claims.length === 0 && rows.length > 1 && rows.length <= LINES_MAX + 1;
    const headers = waits ? headersOf(rows) : [];
    const { tx } = this.database;
    // At most 10 waiting per creditor, counted under a lock of the creditor.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`claim-import:${owner}`}, 0))::text`;
    const waiting = await tx.claimImport.count({
      where: { status: 'PENDING', expiresAt: { gt: new Date() }, ...(forCreditor ? { uploadedBy: who!.user_id } : {}) },
    });
    if (waiting >= 10) throw new ApiError(429, 'TOO_MANY');
    const { id } = await tx.claimImport.create({
      data: {
        creditorId: creditor,
        uploadedBy: who!.user_id,
        byStaff: Boolean(forCreditor),
        lines,
        valid,
        totalCents: BigInt(total),
        claims,
        errors,
        ...(waits ? { headers, pendingRows: kept(rows) } : {}),
      },
      select: { id: true },
    });
    return { id, lines, valid, total, contacts, errors, ...(waits ? { headers, missing } : {}) };
  }

  /**
   * The Director's file read again with the columns chosen (06/12/2026), from its lines kept in the import: nothing is sent
   * again, nothing is created before the confirmation. Gone, confirmed or not waiting for columns: 404.
   */
  async columns(id: string, chosen: ColumnChoice): Promise<ImportReport> {
    const { tx } = this.database;
    const [me] = await tx.$queryRaw<{ user_id: string }[]>`SELECT app.user_id() AS user_id`;
    await tx.$queryRaw`SELECT id FROM claim_imports WHERE id = ${id}::uuid FOR UPDATE`;
    const found = await tx.claimImport.findFirst({
      where: { id, byStaff: true, uploadedBy: me!.user_id, status: 'PENDING', expiresAt: { gt: new Date() } },
      select: { headers: true, pendingRows: true },
    });
    const rows = found?.pendingRows as Cell[][] | null | undefined;
    const headers = (found?.headers as string[] | null | undefined) ?? [];
    if (!rows?.length) throw notFound();
    // Only the columns of the file: a name it does not have is refused.
    const known = new Set(headers.map((name) => name.toLowerCase()));
    if (Object.values(chosen).some((name) => name && !known.has(name.trim().toLowerCase()))) throw new ApiError(422, 'INVALID', { fields: ['columns'] });
    const { lines, claims, contacts, errors, missing } = readClaims(rows, chosen);
    const valid = claims.reduce((sum, claim) => sum + claim.invoices.length, 0);
    const total = claims.reduce((sum, claim) => sum + claim.invoices.reduce((all, invoice) => all + invoice.amount, 0), 0);
    // The lines wait until the confirmation: another choice may still be made.
    await tx.claimImport.update({ where: { id }, data: { lines, valid, totalCents: BigInt(total), claims, errors }, select: { id: true } });
    return { id, lines, valid, total, contacts, errors, headers, missing };
  }

  /** Each claim deposited as one typed by hand; those that are refused are counted as pending, with the lines in error. */
  async confirm(id: string): Promise<z.infer<typeof importDone>> {
    const { tx } = this.database;
    // One confirmation at a time: the second waits, then finds it confirmed.
    await tx.$queryRaw`SELECT id FROM claim_imports WHERE id = ${id}::uuid FOR UPDATE`;
    const found = await tx.claimImport.findFirst({ where: { id, status: 'PENDING', expiresAt: { gt: new Date() } }, select: { claims: true, errors: true } });
    if (!found) throw notFound();
    let created = 0;
    let refused = 0;
    for (const claim of found.claims as Claim[]) {
      const [row] = await tx.$queryRaw<{ outcome: string }[]>`
        SELECT outcome FROM app.creditor_deposit(${claim.debtor}, ${claim.siret}, ${claim.address}, ${claim.email}, ${claim.phone}, ${JSON.stringify(claim.invoices)}::jsonb, '{}'::uuid[],
          ${claim.otherEmails ?? []}::text[], ${claim.otherPhones ?? []}::text[])`;
      // Deposited, waiting for the team (question 155).
      if (row?.outcome === 'DEPOSITED') created += claim.invoices.length;
      else refused += claim.invoices.length;
    }
    await tx.claimImport.update({
      where: { id },
      data: { status: 'CONFIRMED', confirmedAt: new Date(), createdCount: created, claims: [], errors: [] },
      // Only what the creditor may read comes back.
      select: { id: true },
    });
    return { created, pending: refused + (found.errors as unknown[]).length };
  }

  /**
   * The Director's own import, confirmed: each debtor opened at once as a case held by nobody, as an accepted deposit is
   * (`app.staff_deposit`). Those that cannot be opened (a case already open, no mandate in force) are counted as pending.
   */
  async open(id: string, expected: number): Promise<z.infer<typeof importDone>> {
    const { tx } = this.database;
    const [me] = await tx.$queryRaw<{ user_id: string }[]>`SELECT app.user_id() AS user_id`;
    await tx.$queryRaw`SELECT id FROM claim_imports WHERE id = ${id}::uuid FOR UPDATE`;
    const found = await tx.claimImport.findFirst({
      where: { id, byStaff: true, uploadedBy: me!.user_id, status: 'PENDING', expiresAt: { gt: new Date() } },
      select: { creditorId: true, valid: true, claims: true, errors: true },
    });
    if (!found) throw notFound();
    // What was shown is what is opened.
    if (found.valid !== expected) throw conflict('CHANGED');
    let created = 0;
    let opened = 0;
    let refused = 0;
    for (const claim of found.claims as Claim[]) {
      const [row] = await tx.$queryRaw<{ outcome: string }[]>`
        SELECT outcome FROM app.staff_deposit(${found.creditorId}::uuid, ${claim.debtor}, ${claim.siret}, ${claim.address}, ${claim.email}, ${claim.phone},
          ${JSON.stringify(claim.invoices)}::jsonb, ${claim.otherEmails ?? []}::text[], ${claim.otherPhones ?? []}::text[])`;
      if (row?.outcome === 'OPENED') {
        created += claim.invoices.length;
        opened += 1;
      } else refused += claim.invoices.length;
    }
    await tx.claimImport.update({
      where: { id },
      data: { status: 'CONFIRMED', confirmedAt: new Date(), createdCount: created, claims: [], errors: [], headers: [], pendingRows: [] },
      select: { id: true },
    });
    await this.audit.log({ action: 'CLAIMS_IMPORTED', params: { count: opened } });
    return { created, pending: refused + (found.errors as unknown[]).length };
  }
}
