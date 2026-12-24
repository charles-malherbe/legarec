import type { SettingTable } from '@legarec/contracts';

type Cell = SettingTable['rows'][number][number];
export const cellText = (cell: Cell) => (typeof cell === 'string' ? cell : cell.text);
/** « Validations » finds « soumis à validation » as well as « validé » (13/12/2026). */
export const AUDIT_KINDS: Record<string, RegExp> = { Connexions: /connexion/i, Validations: /valid/i, Exports: /export/i, Comptes: /compte/i };
const person = (row: Cell[]) => cellText(row[1] ?? '');
export const peopleOf = (table: SettingTable) => [...new Set(table.rows.map(person))].sort((a, b) => a.localeCompare(b, 'fr'));
export const auditRows = (table: SettingTable, who: string, kind: string) =>
  table.rows.filter((row) => (!who || person(row) === who) && (!kind || AUDIT_KINDS[kind]?.test(cellText(row[3] ?? ''))));
