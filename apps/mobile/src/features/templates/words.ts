import type { TemplateDetail } from '@legarec/contracts';

/** Why the API refused « M’envoyer un test », in place of the usual failure of the confirmation. */
export const TEST_REFUSALS: Partial<Record<string, string>> = {
  TEMPLATE_INCOMPLETE: 'Le texte du modèle contient encore des valeurs entre crochets : complétez-le avant d’envoyer un test.',
  FIRM_INCOMPLETE: 'Des valeurs du cabinet sont encore entre crochets : complétez-les dans Paramètres › Cabinet avant d’envoyer un test.',
  SERVICE_NOT_READY: 'Le service d’envoi des e-mails n’est pas encore configuré : le test ne peut pas partir.',
  NOT_AVAILABLE: 'L’envoi d’un test n’est pas encore disponible pour ce modèle.',
  NO_MOBILE: 'Renseignez votre mobile personnel dans Mon compte : le test d’un SMS part à ce numéro.',
  TOO_MANY: 'Trop de tests envoyés en une heure : réessayez plus tard.',
};
interface Mandatory {
  /** Where Legarec adds them. */
  where: string;
  texts: string[];
}
const MANDATORY: Record<'collection' | 'billing' | 'contract' | 'sms', Mandatory> = {
  collection: {
    where: 'Ajoutées automatiquement en bas de chaque courrier envoyé pour le compte d’un créancier. Modifiables uniquement par le Directeur.',
    texts: [
      'Identité et adresse du cabinet, et mention qu’il agit pour le compte du créancier',
      'Nom ou dénomination sociale du créancier et son adresse',
      'Fondement et montant de la somme due, en distinguant principal, intérêts et accessoires',
      'Indication d’avoir à payer et modalités de paiement',
      'Reproduction de l’article L. 111-8 du CPCE, dans la rédaction validée par le cabinet',
    ],
  },
  billing: {
    where: 'Ajoutées automatiquement à chaque facture et devis. Modifiables uniquement par le Directeur.',
    texts: [
      'Numéro unique et date d’émission',
      'Identité, SIREN et numéro de TVA du cabinet et du client',
      'Désignation, montants HT, taux et montant de TVA, total TTC',
      'Date d’échéance et conditions d’escompte',
      'Taux des pénalités de retard et indemnité forfaitaire de 40 €',
    ],
  },
  contract: {
    where: 'Ajoutées automatiquement à chaque facture et devis. Modifiables uniquement par le Directeur.',
    texts: [
      'Identité, SIREN et représentant légal des deux parties',
      'Date et signature des deux parties',
      'Clause de protection des données (art. 28 du RGPD)',
    ],
  },
  sms: {
    where: 'Ajoutées à chaque SMS ; elles comptent dans la longueur du message.',
    texts: [
      'Nom du cabinet et du créancier',
      'Mention « STOP : répondez STOP » pour ne plus recevoir de SMS',
      'Pas d’envoi le dimanche, les jours fériés ni hors des plages prévues',
    ],
  },
};
export const mandatoryOf = ({ kind, category }: Pick<TemplateDetail, 'kind' | 'category'>): Mandatory =>
  MANDATORY[kind === 'SMS' ? 'sms' : kind === 'CONTRACT' ? 'contract' : category === 'COLLECTION' ? 'collection' : 'billing'];
