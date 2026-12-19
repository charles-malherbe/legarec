import { NAF_SUBCLASSES } from '@legarec/platform/naf';
import { NAF_2025_SUBCLASSES } from '@legarec/platform/naf2025';
import type { Unit } from './client';

/** Codes of the Insee for the number of employees of a company. « NN »: no employee, or unknown. */
export const HEADCOUNT: Record<string, string> = {
  '00': '0 salarié',
  '01': '1 ou 2 salariés',
  '02': '3 à 5 salariés',
  '03': '6 à 9 salariés',
  '11': '10 à 19 salariés',
  '12': '20 à 49 salariés',
  '21': '50 à 99 salariés',
  '22': '100 à 199 salariés',
  '31': '200 à 249 salariés',
  '32': '250 à 499 salariés',
  '41': '500 à 999 salariés',
  '42': '1 000 à 1 999 salariés',
  '51': '2 000 à 4 999 salariés',
  '52': '5 000 à 9 999 salariés',
  '53': '10 000 salariés et plus',
};

/** The last letter says the nomenclature: G to L and Y in NAF 2025, A to F and Z in NAF rév. 2. No code is in both. */
const is2025 = (code: string) => /^\d{2}\.\d{2}[GHJKLY]$/u.test(code);

export interface Activity {
  code: string;
  label: string | null;
  revision: 'NAF rév. 2' | 'NAF 2025';
}
const activity = (code: string): Activity =>
  is2025(code)
    ? { code, label: NAF_2025_SUBCLASSES[code] ?? null, revision: 'NAF 2025' }
    : { code, label: NAF_SUBCLASSES[code] ?? null, revision: 'NAF rév. 2' };

/**
 * The main activity in force, and its NAF 2025 twin. Until 31 December 2026 the register gives both, in two fields; from
 * 1 January 2027 the first field changes nomenclature and the second disappears. The code itself tells which one it is, so
 * that nothing here depends on the date, nor on the hour at which the register switches.
 */
export function activitiesOf(unit: Unit): { current: Activity | null; next: Activity | null } {
  const current = unit.activite_principale ? activity(unit.activite_principale) : null;
  const twin = unit.activite_principale_naf25 ? activity(unit.activite_principale_naf25) : null;
  return { current, next: current?.revision === 'NAF 2025' ? current : twin?.revision === 'NAF 2025' ? twin : null };
}
