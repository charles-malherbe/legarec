import { conflict } from '../../platform/errors/api-error';
import { PLACEHOLDER } from '../../platform/pdf/pdf';
import type { SettingValues } from '../settings/values';

/** The identity of the firm printed on an invoice or a credit note: nothing leaves while one of them is still between brackets. */
export const FIRM_FIELDS = ['name', 'address', 'phone', 'siren', 'vat', 'rcs'] as const;

/** The firm as it is today, kept with the document issued; 409 FIRM_INCOMPLETE with the value between brackets, or the field left empty. */
/** The firm of the day kept with an invoice of commission (question 249): null while one of its values is missing. */
export function keptFirm(values: SettingValues): Record<(typeof FIRM_FIELDS)[number], string> | null {
  try {
    return firmToIssue(values);
  } catch {
    return null;
  }
}

export function firmToIssue(values: SettingValues): Record<(typeof FIRM_FIELDS)[number], string> {
  const firm = Object.fromEntries(FIRM_FIELDS.map((field) => [field, values.text('firm', 'cabinet', field)])) as Record<(typeof FIRM_FIELDS)[number], string>;
  const missing = FIRM_FIELDS.flatMap((field) => {
    const value = firm[field];
    if (!value.trim()) return [field];
    return PLACEHOLDER.test(value) ? [value.match(PLACEHOLDER)![0]] : [];
  });
  if (missing.length) throw conflict('FIRM_INCOMPLETE', { missing });
  return firm;
}
