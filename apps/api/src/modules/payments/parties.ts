import { sirenText } from '@legarec/contracts';
import type { DocumentParty } from '@legarec/documents';

/** What a receipt and a payment plan read of the creditor and of the debtor of a case. */
export const PARTIES = {
  debtorSiret: true,
  debtorAddress: true,
  debtorPostalCode: true,
  debtorCity: true,
  debtor: { select: { name: true, kind: true, siren: true } },
  creditor: { select: { name: true, address: true, postalCode: true, city: true, siren: true } },
} as const;

interface PartiesRow {
  debtorSiret: string | null;
  debtorAddress: string | null;
  debtorPostalCode: string | null;
  debtorCity: string | null;
  debtor: { name: string; kind: string; siren: string | null };
  creditor: { name: string; address: string | null; postalCode: string | null; city: string | null; siren: string | null };
}

/** On one line, what is known of it: « 12 rue des Forges, 21000 Dijon ». */
const addressOf = (street: string | null, postalCode: string | null, city: string | null) =>
  [
    ...(street ?? '').split(/\r?\n/u),
    [postalCode, city]
      .map((part) => part?.trim())
      .filter(Boolean)
      .join(' '),
  ]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(', ');

/**
 * The creditor and the debtor as these documents name them (30/12/2026): the name, the address and the SIREN, each once known.
 * An individual has no SIREN: none is printed, even if one was typed.
 */
export function partiesOf(row: PartiesRow): { creditor: DocumentParty; debtor: DocumentParty } {
  const debtorSiren = row.debtor.kind === 'INDIVIDUAL' ? null : (row.debtor.siren ?? row.debtorSiret?.replace(/\D/gu, '').slice(0, 9));
  return {
    creditor: {
      name: row.creditor.name,
      address: addressOf(row.creditor.address, row.creditor.postalCode, row.creditor.city),
      siren: row.creditor.siren ? sirenText(row.creditor.siren) : '',
    },
    debtor: {
      name: row.debtor.name,
      address: addressOf(row.debtorAddress, row.debtorPostalCode, row.debtorCity),
      siren: debtorSiren ? sirenText(debtorSiren) : '',
    },
  };
}
