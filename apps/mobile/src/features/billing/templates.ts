import { centsMark, MANUAL_INVOICE_TEMPLATES, withCentsMark, type BillingLine, type BillingType } from '@legarec/contracts';

interface Template {
  id: string;
  label: string;
  hint: string;
  lines: BillingLine[];
}
const line = (label: string, quantity: string, unitPrice: string): BillingLine => ({ label, quantity, unitPrice });

/** The templates of the web portal (features/billing/templates.ts), the same word for word: `templates.test.ts` compares them. */
export const TYPES: Record<BillingType, { label: string; hint: string; issue: string; templates: Template[] }> = {
  INVOICE: {
    label: 'Facture',
    hint: 'Commission, frais refacturés',
    issue: 'Émettre la facture',
    templates: [
      {
        id: 'frais',
        label: 'Refacturation de frais de procédure',
        hint: 'Frais de commissaire de justice et de greffe avancés',
        lines: [
          line('Frais de commissaire de justice · signification (Charpentes Bellet)', '1', '89.67'),
          line('Frais de greffe · requête en injonction de payer', '1', '35.21'),
        ],
      },
      {
        id: 'forfait',
        label: 'Facture forfaitaire',
        hint: 'Mise en place ou traitement spécifique',
        lines: [line('Mise en place du portefeuille et import des factures depuis l’ERP', '1', '450.00')],
      },
    ],
  },
  QUOTE: {
    label: 'Devis',
    hint: 'Prospects et nouveaux mandats',
    issue: 'Émettre le devis',
    templates: [
      {
        id: 'amiable',
        label: 'Devis recouvrement amiable',
        hint: 'Commission et frais de dossier',
        lines: [line('Frais d’ouverture de dossier', '40', '15.00'), line('Commission de 8 % sur encaissements (estimation sur 120 000 €)', '1', '9600.00')],
      },
      {
        id: 'judiciaire',
        label: 'Devis recouvrement judiciaire',
        hint: 'Honoraires et frais de procédure estimés',
        lines: [line('Honoraires · procédure d’injonction de payer', '1', '350.00'), line('Frais de commissaire de justice (estimation)', '1', '180.00')],
      },
      {
        id: 'audit',
        label: 'Devis audit de portefeuille',
        hint: 'Analyse des créances avant mandat',
        lines: [line('Audit de portefeuille · jusqu’à 500 factures', '1', '1200.00')],
      },
    ],
  },
  CONTRACT: {
    label: 'Contrat',
    hint: 'Convention, avenant, mandat',
    issue: 'Émettre le contrat',
    templates: [
      { id: 'convention', label: 'Convention de recouvrement amiable', hint: 'Contrat cadre avec un créancier', lines: [] },
      { id: 'avenant', label: 'Avenant tarifaire', hint: 'Modifie le taux ou les frais d’une convention', lines: [] },
      { id: 'mandat', label: 'Mandat de recouvrement judiciaire', hint: 'Autorise les procédures pour un dossier', lines: [] },
    ],
  },
};
/** The invoice of the commission is issued by the remittance: it is named in the list, never offered here. */
export const COMMISSION_LABEL = 'Facture de commission mensuelle';
export const isIssuable = (templateId: string) => (MANUAL_INVOICE_TEMPLATES as readonly string[]).includes(templateId);

export interface Term {
  id: string;
  label: string;
  value: string;
}
export const CONTRACT_TERMS: Term[] = [
  { id: 'rate', label: 'Taux de commission', value: '8 % HT' },
  { id: 'fee', label: 'Frais d’ouverture par dossier', value: '15 € HT' },
  { id: 'start', label: 'Date d’effet', value: '01/01/2027' },
  { id: 'term', label: 'Durée', value: '12 mois, reconductible' },
  { id: 'notice', label: 'Préavis de résiliation', value: '3 mois' },
  { id: 'plan', label: 'Échéancier sans accord du créancier', value: 'jusqu’à 6 mois' },
];
export const MONTHS = ['6 mois', '12 mois', '24 mois', '36 mois'];
export const NOTICES = ['1 mois', '2 mois', '3 mois', '6 mois'];
export const PLANS = ['jusqu’à 3 mois', 'jusqu’à 6 mois', 'jusqu’à 12 mois'];
type Mark = ',' | '.';
/** The number written in a term (« 8,5 % HT » → « 8,5 »), with the separator of its kind; the other one is read too. */
export const numberIn = (value: string, mark: Mark) => /\d+(?:[,.]\d*)?/u.exec(value)?.[0]?.replace(/[,.]/u, mark) ?? '';
export const decimal = (typed: string, mark: Mark) => typed.replace(/[^\d,.]/gu, '').replace(/[,.]/u, mark);
export const isoOf = (day: string) => {
  const found = /^(\d{2})\/(\d{2})\/(\d{4})$/u.exec(day);
  return found ? `${found[3]}-${found[2]}-${found[1]}` : '';
};
export const frenchOf = (iso: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');

/** The lines of a template, written as the firm writes its amounts; the quantities are left as they are. */
export const firmLines = (lines: BillingLine[]): BillingLine[] =>
  lines.map((item) => ({ ...item, label: withCentsMark(item.label), unitPrice: item.unitPrice.replace(/[.,](?=\d{1,2}$)/u, centsMark()) }));
