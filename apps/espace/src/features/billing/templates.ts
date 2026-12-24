import { BILLING_MODEL_LABELS, type BillingLine, type BillingModelKind, type BillingType, type templatesData } from '@legarec/contracts';
import type { z } from 'zod';

export interface Template {
  id: string;
  label: string;
  hint: string;
  lines: BillingLine[];
}
/** The name of the model of a draft, a former one included. */
export const modelLabel = (id: string) => BILLING_MODEL_LABELS[id];
const line = (label: string, quantity: string, unitPrice: string): BillingLine => ({ label, quantity, unitPrice });

/** One model for each type since 24/12/2026 (« Ne laisser qu’un modèle… »); a template of the firm shown again comes after it. */
export const TYPES: Record<BillingType, { label: string; hint: string; issue: string; legal: string; templates: Template[] }> = {
  INVOICE: {
    label: 'Facture',
    hint: 'Frais, forfait, prestation',
    issue: 'Émettre la facture',
    legal:
      'Paiement à 30 jours, ou par déduction du reversement. Pénalités de retard : [TAUX DES PÉNALITÉS]. Indemnité forfaitaire pour frais de recouvrement : 40 € (article L441-10 du Code de commerce). Escompte pour paiement anticipé : néant. Catégorie de l’opération : prestation de services. [CAPITAL ET RCS]',
    templates: [
      // One line to fill in: an amount given as an example could be issued by mistake.
      { id: 'forfait', label: 'Facture', hint: 'Frais, forfait ou prestation', lines: [line('Prestation', '1', '0')] },
    ],
  },
  QUOTE: {
    label: 'Devis',
    hint: 'Prospects et nouveaux mandats',
    issue: 'Émettre le devis',
    // No electronic signature (question 299): the quote comes back signed, and its answer is noted by hand.
    legal: 'Devis valable 30 jours. Bon pour accord : retour du devis daté et signé. Les frais de procédure réels sont refacturés sur justificatif.',
    templates: [
      {
        id: 'amiable',
        label: 'Devis recouvrement amiable',
        hint: 'Commission et frais de dossier',
        lines: [line('Frais d’ouverture de dossier', '40', '15.00'), line('Commission de 8 % sur encaissements (estimation sur 120 000 €)', '1', '9600.00')],
      },
    ],
  },
  CONTRACT: {
    label: 'Contrat',
    hint: 'Convention de recouvrement',
    issue: 'Émettre le contrat',
    legal:
      'Le cabinet agit au nom et pour le compte du créancier, dans le respect des articles R124-1 et suivants du Code des procédures civiles d’exécution. Les fonds encaissés sont reversés sur un compte dédié.',
    templates: [{ id: 'convention', label: 'Convention de recouvrement amiable', hint: 'Contrat cadre avec un créancier', lines: [] }],
  },
};
/**
 * The templates the firm added for this kind of document (24/12/2026): published, and neither hidden nor removed, as PostgreSQL
 * checks it again at the issuance. One line to fill in, named as the template.
 */
export const ownTemplates = (items: z.infer<typeof templatesData>['items'] | undefined, kind: BillingModelKind): Template[] =>
  (items ?? [])
    .filter((item) => item.custom && item.ready && !item.hidden && item.billing === kind)
    .map((item) => ({ id: item.id, label: item.name, hint: 'Modèle ajouté par le cabinet', lines: kind === 'CONTRACT' ? [] : [line(item.name, '1', '0')] }));
export const CONTRACT_TERMS = [
  ['rate', 'Taux de commission', '8 % HT'],
  ['fee', 'Frais d’ouverture par dossier', '15 € HT'],
  ['start', 'Date d’effet', '01/01/2027'],
  ['term', 'Durée', '12 mois, reconductible'],
  ['notice', 'Préavis de résiliation', '3 mois'],
  ['plan', 'Échéancier sans accord du créancier', 'jusqu’à 6 mois'],
].map(([id, label, value]) => ({ id: id ?? '', label: label ?? '', value: value ?? '' }));
