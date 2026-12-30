import type { CreditorFile } from './creditors';

type Sheet = Pick<CreditorFile, 'siren' | 'identity' | 'contacts'>;
const IDENTITY_LABELS: Record<keyof CreditorFile['identity'], string> = {
  legalName: 'Raison sociale',
  name: 'Nom affiché',
  sector: 'Secteur',
  vatNumber: 'N° de TVA',
  address: 'Adresse',
  postalCode: 'Code postal',
  city: 'Ville',
  managerId: 'Gestionnaire',
  portalEnabled: 'Espace créancier',
};

/**
 * What a person has changed on the form of a creditor and not recorded yet, by the labels of the form (30/12/2026): said
 * beside « Enregistrer », on the web portal, in the desktop window and on the phone.
 */
export function creditorEdits(before: Sheet, after: Sheet): string[] {
  const digits = (siren: string) => siren.replace(/\s/gu, '');
  const keys = Object.keys(IDENTITY_LABELS) as (keyof CreditorFile['identity'])[];
  return [
    ...(digits(before.siren) === digits(after.siren) ? [] : ['SIREN']),
    ...keys.filter((key) => before.identity[key] !== after.identity[key]).map((key) => IDENTITY_LABELS[key]),
    ...(JSON.stringify(before.contacts) === JSON.stringify(after.contacts) ? [] : ['Interlocuteurs']),
  ];
}
