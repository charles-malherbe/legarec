import type { Enrichment } from '../enrich/enricher';
import { FIELDS, type FieldName, type FieldValue } from '../model/fields';
import type { FieldResult } from '../model/result';
import type { Table } from './read';

/** `excel`: for a double click in a French Excel. `plain`: for another program (n8n, a script). */
export type CsvFormat = 'excel' | 'plain';

/** Read as a formula by a spreadsheet, the full-width forms included, and whatever blank stands before. */
const FORMULA = /^\s*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]|^[\t\r]/u;
const NUMBER = /^[+-]?\d[\d\s.,()/-]*$/u;
/** What Excel would spoil by taking it for a number: a « + », a first zero, more than eleven digits. */
const FRAGILE = /^(?:\+[\d\s.()-]+|0\d[\d\s.()-]*|\d{12,})$/u;

/**
 * One cell. A text that a spreadsheet would run as a formula is preceded by an apostrophe: it stays a text. A phone number or
 * a SIRET is not a formula: for Excel it is written ="+33199001234", which shows it whole, plus sign, zeros and all.
 */
export function cellOf(value: string, format: CsvFormat, delimiter: string): string {
  const text = value.replaceAll('\u0000', '');
  if (format === 'excel' && FRAGILE.test(text)) return `"=""${text}"""`;
  const safe = FORMULA.test(text) && !NUMBER.test(text) ? `'${text}` : text;
  return safe.includes(delimiter) || /["\r\n]/u.test(safe) || /^\s|\s$/u.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export const FIELD_LABELS: Record<FieldName, string> = {
  siren: 'SIREN',
  siret: 'SIRET',
  headOfficeSiret: 'SIRET du siège',
  company: 'Entreprise',
  legalName: 'Dénomination',
  nafCode: 'Code NAF',
  nafLabel: 'Activité',
  nafRevision: 'Nomenclature NAF',
  naf2025Code: 'Code NAF 2025',
  naf2025Label: 'Activité (NAF 2025)',
  headcountRange: 'Effectif',
  createdOn: 'Date de création',
  address: 'Adresse',
  administrativeStatus: 'État administratif',
  managers: 'Dirigeants',
  vatNumber: 'TVA intracommunautaire',
  domain: 'Site',
  genericEmail: 'E-mail générique',
  email: 'E-mail',
  phone: 'Téléphone',
  phoneE164: 'Téléphone (E.164)',
  phoneType: 'Type de téléphone',
};
export const STATUS_LABELS: Record<FieldResult['status'], string> = {
  VERIFIED: 'vérifié',
  PROBABLE: 'probable',
  AMBIGUOUS: 'ambigu',
  CONFLICT: 'conflit',
  INVALID: 'invalide',
  UNVERIFIED: 'non vérifié',
  UNKNOWN: 'inconnu',
  INCOMPLETE: 'non terminé',
  NOT_FOUND: 'introuvable',
  OPTED_OUT: 'exclu par opposition',
};
const VALUE_LABELS: Partial<Record<FieldName, Record<string, string>>> = {
  administrativeStatus: { ACTIVE: 'active', CLOSED: 'cessée', ESTABLISHMENT_CLOSED: 'établissement fermé' },
  phoneType: { FIXED: 'fixe', MOBILE: 'mobile', VOIP: 'VoIP', SPECIAL: 'numéro spécial' },
};

/** What became of a line: enriched, refused, or impossible to use. */
export type LineOutcome = Enrichment | 'UNUSABLE' | 'PENDING';

const textOf = (value: FieldValue | null) => (Array.isArray(value) ? value.join(' / ') : (value ?? ''));

/** The original columns, untouched; then the enriched values; then where each comes from. Nothing original is ever replaced. */
export function writeCsv(table: Table, outcomes: readonly LineOutcome[], format: CsvFormat): string {
  const excel = format === 'excel';
  const delimiter = excel ? ';' : table.delimiter;
  const enriched = outcomes.filter((outcome): outcome is Enrichment => typeof outcome === 'object');
  // A field nothing was ever said of would be seven empty columns.
  const fields = FIELDS.filter((field) => enriched.some((outcome) => outcome.fields[field] && outcome.fields[field].status !== 'OPTED_OUT'));
  const shown = (field: FieldName, value: FieldValue | null) => (excel ? (VALUE_LABELS[field]?.[textOf(value)] ?? textOf(value)) : textOf(value));
  const name = (field: FieldName) => (excel ? `${FIELD_LABELS[field]} (enrichi)` : `enriched_${field}`);
  const about = (field: FieldName) =>
    (excel
      ? ['statut', 'confiance', 'valeur trouvée', 'source', 'méthode', 'vérifié le']
      : ['status', 'confidence', 'found', 'source', 'method', 'checkedAt']
    ).map((part) => (excel ? `${FIELD_LABELS[field]} : ${part}` : `${field}_${part}`));
  const provenance = (field: FieldName, result: FieldResult | undefined): string[] => {
    if (!result) return ['', '', '', '', '', ''];
    const from = result.found ?? result;
    const confidence = from.confidence === null ? '' : String(from.confidence);
    const other = result.found
      ? shown(field, result.found.value)
      : (result.candidates ?? []).map((item) => [shown(field, item.value), item.label].filter(Boolean).join(' ')).join(' / ');
    return [
      excel ? STATUS_LABELS[result.status] : result.status,
      excel ? confidence.replace('.', ',') : confidence,
      other,
      from.sourceUrl ?? from.source ?? '',
      from.method ?? '',
      excel ? (from.checkedAt ?? '').slice(0, 10).split('-').toReversed().join('/') : (from.checkedAt ?? ''),
    ];
  };
  const state = (outcome: LineOutcome): string => {
    if (outcome === 'UNUSABLE') return excel ? 'ligne inexploitable' : outcome;
    if (outcome === 'PENDING') return excel ? 'en cours' : outcome;
    if (outcome.refusedBy) return excel ? 'exclu par opposition' : 'OPTED_OUT';
    return excel ? (outcome.complete ? 'terminé' : 'partiel') : outcome.complete ? 'DONE' : 'PARTIAL';
  };
  const lines = [
    [...table.header, excel ? 'Enrichissement' : 'enrichment', ...fields.map(name), ...fields.flatMap(about)],
    ...table.rows.map((row, index) => {
      const outcome = outcomes[index] ?? 'PENDING';
      const of = (field: FieldName) => (typeof outcome === 'object' && !outcome.refusedBy ? outcome.fields[field] : undefined);
      return [
        ...row,
        state(outcome),
        ...fields.map((field) => shown(field, of(field)?.value ?? null)),
        ...fields.flatMap((field) => provenance(field, of(field))),
      ];
    }),
  ];
  // The mark tells Excel that the file is in UTF-8: without it, the accents are lost.
  return `${excel ? '\uFEFF' : ''}${lines.map((cells) => cells.map((cell) => cellOf(cell, format, delimiter)).join(delimiter)).join('\r\n')}\r\n`;
}
