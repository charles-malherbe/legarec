import { createHash } from 'node:crypto';

/**
 * Statements of the dedicated account imported by hand (Comptabilité › Banque, 17/12/2026), when no connection reads it:
 * CAMT.053 (ISO 20022, XML) or OFX (1.x SGML or 2.x XML). Read without any library nor any entity of the file: a document
 * type or an entity declared is refused (no expansion, nothing fetched). Only what Legarec keeps of a line is read.
 */
export interface StatementLine {
  /** What makes the line unique at the bank, prefixed: never imported twice. */
  fingerprint: string;
  bookedOn: string;
  /** Signed cents: a debit is negative. */
  amount: number;
  counterparty: string;
  text: string;
  /** The IBAN of the other party, when the statement gives it: only its keyed digest is kept. */
  iban: string | null;
}
export interface Statement {
  format: 'CAMT053' | 'OFX';
  /** The account the statement is of, as it names it (an IBAN, or the number of the account for OFX). */
  account: string | null;
  lines: StatementLine[];
}
export class StatementError extends Error {
  constructor(readonly code: 'UNREADABLE' | 'TOO_MANY') {
    super(code);
  }
}

/** Lines of one statement at most. */
export const STATEMENT_LINES_MAX = 5000;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (text: string) =>
  text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gu, '$1').replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,4});/giu, (whole, name: string) => {
    if (name.startsWith('#x') || name.startsWith('#X')) return String.fromCodePoint(Number.parseInt(name.slice(2), 16));
    if (name.startsWith('#')) return String.fromCodePoint(Number.parseInt(name.slice(1), 10));
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
/** Printable text on one line, without the controls a bank may leave. */
const clean = (text: string, max: number) =>
  decode(text)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, max);
/** « 1234.5 », « -12,30 », « 1 200.00 »: cents, or null. */
export function centsOf(text: string): number | null {
  const found = /^([+-])?(\d{1,13})(?:[.,](\d{1,2}))?$/u.exec(text.replace(/[\s\u00a0\u202f]/gu, ''));
  if (!found) return null;
  const value = Number(found[2]) * 100 + Number((found[3] ?? '').padEnd(2, '0'));
  return found[1] === '-' ? -value : value;
}
const isDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/u.test(day) && !Number.isNaN(Date.parse(`${day}T00:00:00Z`));
const IBAN = /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/u;
const ibanOf = (text: string | undefined) => {
  const plain = (text ?? '').replace(/\s/gu, '').toUpperCase();
  return IBAN.test(plain) ? plain : null;
};
const digest = (...parts: string[]) => createHash('sha256').update(parts.join('\u001f')).digest('hex').slice(0, 40);

/** The inner text of the first element named `tag` (with or without a namespace prefix) in `xml`. */
const first = (xml: string, ...path: string[]): string | undefined => {
  let scope = xml;
  for (const tag of path) {
    const found = new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${tag}>`, 'u').exec(scope);
    if (!found) return undefined;
    scope = found[1]!;
  }
  return scope;
};
const all = (xml: string, tag: string): string[] =>
  [...xml.matchAll(new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${tag}>`, 'gu'))].map((found) => found[1]!);

function camt(xml: string): Statement {
  const statement = first(xml, 'Stmt') ?? first(xml, 'Rpt');
  if (!statement) throw new StatementError('UNREADABLE');
  const account = ibanOf(first(statement, 'Acct', 'Id', 'IBAN'));
  const entries = all(statement, 'Ntry');
  if (entries.length > STATEMENT_LINES_MAX) throw new StatementError('TOO_MANY');
  const seen = new Map<string, number>();
  const lines = entries.flatMap((entry): StatementLine[] => {
    // Booked lines only: a pending one may still change.
    const status = clean(first(entry, 'Sts', 'Cd') ?? first(entry, 'Sts') ?? 'BOOK', 10);
    if (status !== 'BOOK') return [];
    const value = centsOf(clean(first(entry, 'Amt') ?? '', 30));
    const day = clean(first(entry, 'BookgDt', 'Dt') ?? first(entry, 'BookgDt', 'DtTm') ?? '', 30).slice(0, 10);
    if (value === null || value === 0 || !isDay(day)) return [];
    const credit = clean(first(entry, 'CdtDbtInd') ?? '', 4) !== 'DBIT';
    const party = credit ? 'Dbtr' : 'Cdtr';
    const parties = first(entry, 'RltdPties') ?? '';
    const name = first(parties, party, 'Nm') ?? first(parties, party, 'Pty', 'Nm') ?? first(parties, `Ultmt${party}`, 'Nm') ?? '';
    const text = [...all(first(entry, 'RmtInf') ?? '', 'Ustrd'), first(entry, 'AddtlNtryInf') ?? '']
      .map((part) => clean(part, 500))
      .filter(Boolean)
      .join(' ');
    const amount = credit ? Math.abs(value) : -Math.abs(value);
    const reference = clean(first(entry, 'AcctSvcrRef') ?? first(entry, 'Refs', 'AcctSvcrRef') ?? '', 120);
    const base = reference ? `ref:${reference}` : digest(day, String(amount), name, text);
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return [
      {
        fingerprint: `F:${account ?? '-'}:${base}${reference || count === 1 ? '' : `:${count}`}`.slice(0, 200),
        bookedOn: day,
        amount,
        counterparty: clean(name, 140),
        text: clean(text, 500),
        iban: ibanOf(first(parties, `${party}Acct`, 'Id', 'IBAN')),
      },
    ];
  });
  return { format: 'CAMT053', account, lines };
}

/** OFX 1.x leaves tags unclosed: the value runs to the next tag. */
const ofxValue = (block: string, tag: string) => {
  const found = new RegExp(`<${tag}>([^<\\r\\n]*)`, 'iu').exec(block);
  return found ? clean(found[1]!, 500) : '';
};
function ofx(text: string): Statement {
  const blocks = [...text.matchAll(/<STMTTRN>([\s\S]*?)(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>)/giu)].map((found) => found[1]!);
  if (blocks.length > STATEMENT_LINES_MAX) throw new StatementError('TOO_MANY');
  if (!/<OFX>/iu.test(text)) throw new StatementError('UNREADABLE');
  const account = ofxValue(text, 'ACCTID') || null;
  const lines = blocks.flatMap((block): StatementLine[] => {
    const value = centsOf(ofxValue(block, 'TRNAMT'));
    const posted = ofxValue(block, 'DTPOSTED');
    const day = /^\d{8}/u.test(posted) ? `${posted.slice(0, 4)}-${posted.slice(4, 6)}-${posted.slice(6, 8)}` : '';
    if (value === null || value === 0 || !isDay(day)) return [];
    const id = ofxValue(block, 'FITID').slice(0, 120);
    const name = ofxValue(block, 'NAME');
    const memo = ofxValue(block, 'MEMO');
    return [
      {
        fingerprint: `F:${account ?? '-'}:${id ? `fitid:${id}` : digest(day, String(value), name, memo)}`.slice(0, 200),
        bookedOn: day,
        amount: value,
        counterparty: clean(name, 140),
        text: clean([name, memo].filter(Boolean).join(' '), 500),
        iban: null,
      },
    ];
  });
  return { format: 'OFX', account, lines };
}

/** The statement in `bytes`, or `StatementError`: what is neither CAMT.053 nor OFX, or declares anything. */
export function readStatement(bytes: Uint8Array): Statement {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // OFX 1.x is often in Latin-1.
    text = new TextDecoder('latin1').decode(bytes);
  }
  text = text.replace(/^\uFEFF/u, '');
  if (/<!DOCTYPE|<!ENTITY/iu.test(text)) throw new StatementError('UNREADABLE');
  if (/OFXHEADER|<OFX>/iu.test(text.slice(0, 4000))) return ofx(text);
  if (/<(?:\w+:)?Document[\s>]/u.test(text) && /camt\.05[23]/u.test(text.slice(0, 4000))) return camt(text);
  throw new StatementError('UNREADABLE');
}

/** Whether the statement is of the dedicated account: an IBAN named must be it; an OFX number of account, inside it. */
export function ofDedicatedAccount(statement: Statement, dedicated: string | null): boolean {
  if (!statement.account) return true;
  const iban = (dedicated ?? '').replace(/\s/gu, '').toUpperCase();
  if (!IBAN.test(iban)) return false;
  return statement.format === 'CAMT053' ? statement.account === iban : iban.includes(statement.account.replace(/\s/gu, '').toUpperCase());
}
