import { conflict } from '../../platform/errors/api-error';
import { PLACEHOLDER } from '../../platform/pdf/pdf';
import type { SettingValues } from '../settings/values';

/** The identity of the firm printed on an invoice or a credit note: nothing leaves while one of them is still between brackets. */
export const FIRM_FIELDS = ['name', 'address', 'phone', 'siren', 'vat', 'rcs'] as const;

/** And its e-mail (« E-mail administratif », 26/12/2026): kept, so that a document of before, which has none, reprints unchanged. */
export type IssuedFirm = Record<(typeof FIRM_FIELDS)[number], string> & { email?: string };

/** The firm of the day kept with an invoice of commission (question 249): null while one of its values is missing. */
export function keptFirm(values: SettingValues): IssuedFirm | null {
  try {
    return firmToIssue(values);
  } catch {
    return null;
  }
}

/** The firm as a document issued today would keep it, and the fields still missing: empty, or between brackets. */
export function firmAsIssued(values: SettingValues): { firm: IssuedFirm; missing: string[] } {
  const firm = Object.fromEntries(FIRM_FIELDS.map((field) => [field, values.text('firm', 'cabinet', field)])) as Record<(typeof FIRM_FIELDS)[number], string>;
  const email = values.text('firm', 'cabinet', 'billingEmail').trim();
  return {
    firm: email && !PLACEHOLDER.test(email) ? { ...firm, email } : firm,
    missing: FIRM_FIELDS.filter((field) => !firm[field].trim() || PLACEHOLDER.test(firm[field])),
  };
}

/** The firm as it is today, kept with the document issued; 409 FIRM_INCOMPLETE with the value between brackets, or the field left empty. */
export function firmToIssue(values: SettingValues): IssuedFirm {
  const { firm, missing } = firmAsIssued(values);
  if (missing.length) throw conflict('FIRM_INCOMPLETE', { missing: missing.map((field) => firm[field as keyof IssuedFirm]?.match(PLACEHOLDER)?.[0] ?? field) });
  return firm;
}
