import type { FirmLine } from '@legarec/documents';
import { PLACEHOLDER } from '../../platform/pdf/pdf';
import type { SettingValues } from './values';

/**
 * The firm at the foot of its documents (29/12/2026), from Paramètres › Cabinet. Its name, its address, its phone, its e-mail
 * and its SIREN as they are: one still between brackets refuses the PDF. Its legal form and its RCS once typed, never required.
 */
export function firmLine(values: SettingValues): FirmLine {
  const text = (field: string) => values.text('firm', 'cabinet', field);
  const typed = (field: string) => (PLACEHOLDER.test(text(field)) ? '' : text(field));
  return {
    name: text('name'),
    address: text('address'),
    phone: text('phone'),
    email: text('email'),
    siren: text('siren'),
    legalForm: typed('legalForm'),
    rcs: typed('rcs'),
  };
}
