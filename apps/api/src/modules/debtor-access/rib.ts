import { bicText, ibanText } from '@legarec/contracts';
import { renderPage, Rib, type RibData } from '@legarec/documents';
import { createHash } from 'node:crypto';
import { createElement } from 'react';
import type { Transaction } from '../../platform/database/database';
import { charteAssets } from '../../platform/pdf/charte';
import { PLACEHOLDER, type PdfRenderer } from '../../platform/pdf/pdf';

/** What the RIB prints (question 273): the dedicated account of the firm, nothing of any case. */
export const RIB_KEYS = { name: 'firm.cabinet.name', holder: 'firm.cabinet.holder', iban: 'firm.cabinet.iban', bic: 'firm.cabinet.bic' } as const;
export type RibValues = Record<keyof typeof RIB_KEYS, string>;
/** The name of the file, the same for everyone. */
export const RIB_FILE_NAME = 'rib-legarec.pdf';

/** The values of the RIB from the settings, or null while one of them is empty or between brackets. */
export function ribValues(rows: { key: string; value: unknown }[]): RibValues | null {
  const values = Object.fromEntries(
    Object.entries(RIB_KEYS).map(([field, key]) => {
      const found = rows.find((row) => row.key === key)?.value;
      return [field, typeof found === 'string' ? found.trim() : ''];
    }),
  ) as RibValues;
  return Object.values(values).some((value) => !value || PLACEHOLDER.test(value)) ? null : values;
}

/** What names a RIB: written again when one of its values changes. */
export const ribSha = (values: RibValues) =>
  createHash('sha256')
    .update(JSON.stringify([values.name, values.holder, values.iban, values.bic]))
    .digest('hex');

/** What the RIB prints. */
export const ribView = (values: RibValues): RibData => ({ name: values.name, holder: values.holder, iban: ibanText(values.iban), bic: bicText(values.bic) });

/**
 * Every ten minutes (worker): the RIB of the values of the day, written once, the former one removed. Nothing while a value
 * is missing: the payment space then says that the RIB is not available.
 */
export function ribWriter(pdf: PdfRenderer, templates: string) {
  const assets = charteAssets(templates);
  return async (run: <T>(work: (tx: Transaction) => Promise<T>) => Promise<T>): Promise<boolean> => {
    const values = await run(async (tx) =>
      ribValues(await tx.setting.findMany({ where: { key: { in: Object.values(RIB_KEYS) } }, select: { key: true, value: true } })),
    );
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
