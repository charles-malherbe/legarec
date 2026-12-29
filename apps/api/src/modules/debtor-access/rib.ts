import { bicText, firmGroups, ibanText } from '@legarec/contracts';
import { renderPage, Rib, type RibData } from '@legarec/documents';
import { createHash } from 'node:crypto';
import { createElement } from 'react';
import type { Transaction } from '../../platform/database/database';
import { charteAssets } from '../../platform/pdf/charte';
import { PLACEHOLDER, type PdfRenderer } from '../../platform/pdf/pdf';

/** What the RIB prints (question 273): the dedicated account of the firm, nothing of any case. */
export const RIB_KEYS = { name: 'firm.cabinet.name', holder: 'firm.cabinet.holder', iban: 'firm.cabinet.iban', bic: 'firm.cabinet.bic' } as const;
/** The mentions of the firm (26/12/2026), its bank, its legal form and its RCS (29/12/2026): printed once typed, never required, so that the account always leaves. */
const MENTION_KEYS = {
  address: 'firm.cabinet.address',
  phone: 'firm.cabinet.phone',
  email: 'firm.cabinet.email',
  siren: 'firm.cabinet.siren',
  bank: 'firm.cabinet.bankName',
  legalForm: 'firm.cabinet.legalForm',
  rcs: 'firm.cabinet.rcs',
} as const;
export type RibValues = Record<keyof typeof RIB_KEYS | keyof typeof MENTION_KEYS, string>;
/** The name of the file, the same for everyone. */
export const RIB_FILE_NAME = 'rib-legarec.pdf';

/** Every setting a RIB reads. */
const READ_KEYS = [...Object.values(RIB_KEYS), ...Object.values(MENTION_KEYS)];
/** What the firm never changed is the value of the catalogue (the phone of the service, its e-mail). */
const catalogued = (key: string) =>
  firmGroups()
    .flatMap((group) => group.items)
    .find((item) => item.id === 'cabinet')
    ?.blocks.flatMap((block) => block.fields)
    .find((field) => `firm.cabinet.${field.id}` === key)?.value ?? '';

/** The values of the RIB from the settings, or null while one of those of the account is empty or between brackets. */
export function ribValues(rows: { key: string; value: unknown }[]): RibValues | null {
  const typed = (key: string) => {
    const found = rows.find((row) => row.key === key)?.value;
    return typeof found === 'string' ? found.trim() : null;
  };
  const account = Object.fromEntries(Object.entries(RIB_KEYS).map(([field, key]) => [field, typed(key) ?? ''])) as Record<keyof typeof RIB_KEYS, string>;
  if (Object.values(account).some((value) => !value || PLACEHOLDER.test(value))) return null;
  const mentions = Object.fromEntries(
    Object.entries(MENTION_KEYS).map(([field, key]) => {
      const value = typed(key) ?? catalogued(key);
      return [field, PLACEHOLDER.test(value) ? '' : value];
    }),
  ) as Record<keyof typeof MENTION_KEYS, string>;
  return { ...account, ...mentions };
}

/** The layout of the RIB: another one (29/12/2026: the model of the cabinet) writes every RIB again. */
const LAYOUT = '2026-12-29';
/** What names a RIB: written again when one of its values changes. */
export const ribSha = (values: RibValues) =>
  createHash('sha256')
    .update(JSON.stringify([LAYOUT, ...Object.keys({ ...RIB_KEYS, ...MENTION_KEYS }).map((key) => values[key as keyof RibValues])]))
    .digest('hex');

/** What the RIB prints. */
export const ribView = (values: RibValues): RibData => ({
  firm: {
    name: values.name,
    address: values.address,
    phone: values.phone,
    email: values.email,
    siren: values.siren,
    legalForm: values.legalForm,
    rcs: values.rcs,
  },
  holder: values.holder,
  bank: values.bank,
  iban: ibanText(values.iban),
  bic: bicText(values.bic),
});

/**
 * Every ten minutes (worker): the RIB of the values of the day, written once, the former one removed. Nothing while a value
 * is missing: the payment space then says that the RIB is not available.
 */
export function ribWriter(pdf: PdfRenderer, templates: string) {
  const assets = charteAssets(templates);
  return async (run: <T>(work: (tx: Transaction) => Promise<T>) => Promise<T>): Promise<boolean> => {
    const values = await run(async (tx) => ribValues(await tx.setting.findMany({ where: { key: { in: READ_KEYS } }, select: { key: true, value: true } })));
    if (!values) return false;
    const sha = ribSha(values);
    if (await run((tx) => tx.firmRib.findUnique({ where: { valuesSha256: sha }, select: { valuesSha256: true } }))) return false;
    // Outside any transaction: Chromium may take a few seconds.
    const bytes = await pdf.render(renderPage(createElement(Rib, { data: ribView(values), assets })));
    await run(async (tx) => {
      await tx.firmRib.deleteMany({ where: { valuesSha256: { not: sha } } });
      await tx.firmRib.createMany({ data: [{ valuesSha256: sha, pdf: new Uint8Array(bytes) }], skipDuplicates: true });
    });
    return true;
  };
}
