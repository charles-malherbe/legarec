import { MERGE_FIELDS } from './mergeFields';
import { formatCents, parseCents, withCentsMark } from './money';
import { fieldsOf, readTemplateFile, SMS_TEXT_MAX, writeTemplateFile, type TextTemplateSpec, type ZoneSpec, type Zones } from './textTemplate';
import { CUSTOM_TEMPLATE_CHANNELS, isOwnTemplate, type BillingModelKind, type CustomTemplateKind, type TemplateDetail } from './templates';

/**
 * The templates of the firm, with the texts validated in the mock-up: the first version of each, which the API serves until
 * a new one is published. `version`, `date`, `author` and `uses` are those of the demonstration, shown by the simulations only.
 *
 * Since 15/12/2026 (end of Handlebars), a template is a « texte à champs »: named zones of plain text with {{fields}}, no
 * HTML, no condition, no loop (`textTemplate.ts`). The layout, the lists (the invoices of a claim, the lines of an invoice)
 * and whatever depends on the data are the React components of `@legarec/documents`; the firm writes the words.
 */
const FIRST = 'Ce courrier fait suite à notre premier courrier {{dossier.premier_courrier_reference}} du {{dossier.premier_courrier_date}}.';
/** The reminders after the first letter name it: its reference and its day (question 213). */
export const FIRST_LETTER_FIELDS = ['dossier.premier_courrier_reference', 'dossier.premier_courrier_date'] as const;
/** The mention every text message ends with, added by Legarec: it counts in its length. */
export const SMS_STOP_NOTICE = 'STOP : répondez STOP';
/** A zone of the catalogue with its text of the first version. */
export interface CatalogueZone extends ZoneSpec {
  text: string;
}
export type StoredTemplate = Omit<
  TemplateDetail,
  | 'canImport'
  | 'canValidate'
  | 'validator'
  | 'samples'
  | 'source'
  | 'versions'
  | 'fileName'
  | 'fileSize'
  | 'status'
  | 'pending'
  | 'custom'
  | 'hidden'
  | 'whileHidden'
  | 'billing'
  | 'ready'
  | 'zones'
  | 'fields'
> & {
  isReminder: boolean;
  /** Its zones and their first text: an object and a body for a letter or an e-mail, a text for an SMS, the words of a document. */
  zones: CatalogueZone[];
};
const SUBJECT_MAX = 200;
const BODY_MAX = 12_000;
/** The zones of a letter, an e-mail or an SMS, from its subject and its body; a reminder after the first letter names it. */
const textZones = (kind: StoredTemplate['kind'], subject: string | null, body: string, isReminder: boolean): CatalogueZone[] => {
  const required = isReminder ? { required: FIRST_LETTER_FIELDS } : {};
  if (kind === 'SMS') return [{ name: 'texte', label: 'Texte du SMS', max: SMS_TEXT_MAX - SMS_STOP_NOTICE.length - 1, text: body, ...required }];
  const what = kind === 'LETTER' ? 'du courrier' : 'de l’e-mail';
  return [
    { name: 'objet', label: `Objet ${what}`, max: SUBJECT_MAX, singleLine: true, text: subject ?? '' },
    // The access code is written in a letter alone (question 112): never in an e-mail, an SMS, nor a subject.
    { name: 'corps', label: `Corps ${what}`, max: BODY_MAX, text: body, ...required, ...(kind === 'LETTER' ? { accessCode: true } : {}) },
  ];
};
const t = (
  id: string,
  name: string,
  channel: string,
  kind: StoredTemplate['kind'],
  version: number,
  date: string,
  author: string,
  uses: number,
  usedBy: string,
  subject: string | null,
  body: string,
  more: Partial<StoredTemplate> = {},
): StoredTemplate => ({
  id,
  name,
  channel,
  kind,
  category: kind === 'INVOICE' || kind === 'CONTRACT' ? 'BILLING' : 'COLLECTION',
  version,
  date,
  author,
  uses,
  usedBy,
  subject,
  body,
  registered: false,
  quote: false,
  credit: false,
  isReminder: false,
  ...more,
  zones: more.zones ?? textZones(kind, subject, body, more.isReminder ?? false),
});

/**
 * The documents of Facturation (13/12/2026): their header (logo, number and days, issuer and client), their lines and
 * totals, their mentions and their signatures are fixed parts of `BillingPage`; the firm writes their words (15/12/2026):
 * the sentence of a commission, the title of the detail, the object of a quote, the articles of a contract.
 */
const DETAIL_ZONE = (text: string): CatalogueZone => ({ name: 'detail', label: 'Titre du détail', max: 120, singleLine: true, text });
/** An invoice: the title of its lines, and for a commission the sentence of its period (printed when it covers one). */
const INVOICE_ZONES: CatalogueZone[] = [
  {
    name: 'commission',
    label: 'Phrase de la commission',
    max: 1_000,
    text: 'Commission sur les sommes encaissées pour votre compte {{document.periode}}.',
  },
  DETAIL_ZONE('Détail'),
];
const QUOTE_ZONES: CatalogueZone[] = [{ name: 'objet', label: 'Objet du devis', max: 500, text: '{{document.objet}}' }, DETAIL_ZONE('Détail de la prestation')];
/**
 * The articles of a contract, numbered by the page (« Article 1 – Objet »): their titles are fixed, their text the firm's,
 * in the words of the cabinet's model of convention (17/12/2026) where an article exists.
 */
export const CONTRACT_ARTICLES: readonly { name: string; title: string; text: string }[] = [
  {
    name: 'article_objet',
    title: 'Objet',
    text: 'Le créancier confie à {{cabinet.nom}}, qui l’accepte, le recouvrement amiable de ses factures impayées, transmises par import ou depuis son espace en ligne, en son nom et pour son compte. {{cabinet.nom}} est autorisée à recevoir les paiements des débiteurs pour le compte du créancier.',
  },
  {
    name: 'article_remuneration',
    title: 'Rémunération',
    text: 'La rémunération du cabinet est à la charge exclusive du créancier : honoraires de résultat de {{commission.taux}} des sommes effectivement encaissées, et frais fixes de {{contrat.frais_ouverture}} par dossier.',
  },
  {
    name: 'article_reversements',
    title: 'Reversements',
    text: 'Les fonds encaissés pour le compte du créancier sont déposés sur un compte bancaire exclusivement affecté à leur réception. Ils sont reversés chaque mois au créancier, déduction faite de la rémunération due, avec un relevé détaillé par dossier.',
  },
  {
    name: 'article_echeanciers',
    title: 'Échéanciers',
    text: 'Le cabinet peut accorder un échéancier {{contrat.echeancier}} ; au-delà, l’accord écrit du créancier est requis.',
  },
  {
    name: 'article_duree',
    title: 'Durée',
    text: 'La présente convention prend effet le {{contrat.date_effet}} pour une durée de {{contrat.duree}}. Chaque partie peut la résilier par lettre recommandée avec avis de réception, moyennant un préavis de {{contrat.preavis}}.',
  },
  {
    name: 'article_donnees',
    title: 'Données personnelles',
    text: 'Chaque partie respecte le règlement général sur la protection des données. Les données des débiteurs ne sont utilisées que pour le recouvrement des créances confiées. Le cabinet les traite en sous-traitant du créancier (article 28 du RGPD), et en responsable du traitement pour sa comptabilité, sa sécurité, son personnel et sa téléphonie.',
  },
];
const CONTRACT_ZONES: CatalogueZone[] = [
  { name: 'objet', label: 'Objet du contrat', max: 500, text: '{{document.objet}} entre {{cabinet.nom}} et {{client.nom}}' },
  ...CONTRACT_ARTICLES.map(({ name, title, text }, index) => ({ name, label: `Article ${index + 1} – ${title}`, max: 4_000, text })),
  {
    name: 'mandat',
    label: 'Clause du mandat',
    max: 4_000,
    text: 'Le cabinet agit au nom et pour le compte du créancier, dans le respect des articles R124-1 et suivants du Code des procédures civiles d’exécution. Les fonds encaissés sont reversés sur un compte dédié.',
  },
];
/** The lines of the example of an invoice and of a quote, in cents: the API prints them as an issued document would be. */
export const BILLING_SAMPLE_LINES = {
  invoice: [
    { label: 'Commission de recouvrement', detail: 'Sommes recouvrées : 45 200.00 €', quantity: 1, unit: 542_400, net: 542_400, vat: 108_480 },
    { label: 'Frais refacturés', detail: 'Lettres recommandées', quantity: 3, unit: 780, net: 2_340, vat: 468 },
  ],
  quote: [{ label: 'Frais d’ouverture de dossier', detail: '', quantity: 10, unit: 1_500, net: 15_000, vat: 3_000 }],
} as const;
const money = (cents: number) => formatCents(cents, { decimals: 'always' });
/**
 * The lines and values of the example of an invoice, a quote or a contract, as the simulation fills them: a commission covers
 * a period, an invoice typed by hand has its due day, none corrects another.
 */
export function billingSample(item: Pick<StoredTemplate, 'id' | 'kind' | 'quote' | 'credit'> & { name?: string }): {
  lignes: Record<string, string>[];
  values: Record<string, string>;
} {
  const lines = item.kind === 'CONTRACT' ? [] : item.quote ? BILLING_SAMPLE_LINES.quote : BILLING_SAMPLE_LINES.invoice;
  const net = lines.reduce((sum, line) => sum + line.net, 0);
  const vat = lines.reduce((sum, line) => sum + line.vat, 0);
  return {
    lignes: lines.map((line) => ({
      designation: line.label,
      detail: line.detail,
      montant_ht: money(line.net),
      tva: money(line.vat),
      montant_ttc: money(line.net + line.vat),
      quantite: String(line.quantity),
      prix_unitaire: money(line.unit),
    })),
    values: {
      'document.facture_corrigee': item.credit ? 'FA-2026-0117 du 05/12/2026' : '',
      'document.periode': item.id === 'fac-com' ? (example['document.periode'] ?? '') : '',
      'document.echeance': item.id === 'fac-com' || item.credit ? '' : (example['document.echeance'] ?? ''),
      ...(item.credit ? { 'document.numero': 'AV-2026-0012' } : {}),
      ...(item.quote
        ? { 'document.numero': 'DE-2026-0043', 'document.total_ht': money(net), 'document.tva': money(vat), 'document.total_ttc': money(net + vat) }
        : {}),
      ...(item.kind === 'CONTRACT' ? { 'document.numero': 'CT-2026-0007', 'document.objet': 'Convention de recouvrement amiable' } : {}),
      // A template of the firm gives its name to the subject of its quotes and contracts.
      ...(item.name && isOwnTemplate(item.id) && (item.quote || item.kind === 'CONTRACT') ? { 'document.objet': item.name } : {}),
    },
  };
}
/** The document of Facturation a template writes, or null for one of the recovery. */
export const billingKindOf = (item: Pick<StoredTemplate, 'kind' | 'quote' | 'credit'>): BillingModelKind | null =>
  item.kind === 'CONTRACT' ? 'CONTRACT' : item.kind !== 'INVOICE' ? null : item.quote ? 'QUOTE' : item.credit ? 'CREDIT_NOTE' : 'INVOICE';
/** What a template of recovery added by the firm says until it is written: a value in brackets, so that nothing leaves with it. */
const STARTER = '[TEXTE DU MODÈLE À IMPORTER]';
const CONTACT = 'contactez {{cabinet.nom}} au {{cabinet.telephone}}.';
const INTRODUCTION = (name: string, label: string, text: string): CatalogueZone => ({ name, label, max: 2_000, text });
const CLOSING = (name: string, label: string, text: string): CatalogueZone => ({ name, label, max: 1_000, text });
/**
 * The words of a document of Facturation added by the firm (24/12/2026): complete from the start, to adapt or publish as they
 * are. Two parts more than the catalogue's: a text before the lines and one after the mentions. Those of a credit note have
 * names of their own: a credit note may print with the template of the invoice it corrects, and must not repeat its words.
 */
const OWN_BILLING_ZONES: Record<BillingModelKind, CatalogueZone[]> = {
  INVOICE: [
    INTRODUCTION('introduction', 'Texte d’introduction', 'Vous trouverez ci-dessous le détail de nos prestations.'),
    DETAIL_ZONE('Détail'),
    CLOSING('mention', 'Mention de fin', `Pour toute question sur cette facture, ${CONTACT}`),
  ],
  QUOTE: [
    { name: 'objet', label: 'Objet du devis', max: 500, text: '{{document.objet}}' },
    INTRODUCTION('introduction', 'Texte d’introduction', 'Suite à votre demande, nous vous proposons les prestations ci-dessous.'),
    DETAIL_ZONE('Détail de la prestation'),
    CLOSING('mention', 'Mention de fin', `Pour toute question sur ce devis, ${CONTACT}`),
  ],
  CONTRACT: CONTRACT_ZONES,
  CREDIT_NOTE: [
    INTRODUCTION('introduction_avoir', 'Texte d’introduction', 'Cet avoir corrige la facture n° {{document.facture_corrigee}}.'),
    DETAIL_ZONE('Détail de l’avoir'),
    CLOSING('mention_avoir', 'Mention de fin', `Pour toute question sur cet avoir, ${CONTACT}`),
  ],
};
/** A template added by the firm, as the catalogue's are: a starter text for the recovery, complete words for Facturation. */
export const customTemplate = ({ code, name, kind, date: created }: { code: string; name: string; kind: CustomTemplateKind; date: string }): StoredTemplate => {
  const own = (stored: StoredTemplate['kind'], subject: string | null, body: string, more: Partial<StoredTemplate> = {}) =>
    t(code, name, CUSTOM_TEMPLATE_CHANNELS[kind], stored, 1, created, 'Legarec', 0, 'Modèle ajouté par le cabinet', subject, body, more);
  switch (kind) {
    case 'INVOICE':
    case 'QUOTE':
    case 'CONTRACT':
    case 'CREDIT_NOTE':
      return own(kind === 'CONTRACT' ? 'CONTRACT' : 'INVOICE', null, '', {
        quote: kind === 'QUOTE',
        credit: kind === 'CREDIT_NOTE',
        usedBy: kind === 'CREDIT_NOTE' ? 'Facturation, pour un avoir' : 'Facturation',
        zones: OWN_BILLING_ZONES[kind],
      });
    case 'SMS':
      return own('SMS', null, STARTER);
    default:
      return own(kind === 'EMAIL' ? 'EMAIL' : 'LETTER', `${name} – dossier {{dossier.reference}}`, `Madame, Monsieur,\n\n${STARTER}`, {
        registered: kind === 'REGISTERED_LETTER',
      });
  }
};
export const TEMPLATE_CATALOGUE: StoredTemplate[] = [
  t(
    'amiable',
    'Relance amiable',
    'Courrier',
    'LETTER',
    6,
    '12/09/2026',
    'Camille Laurent',
    214,
    'Scénario standard, étape J+15',
    'Facture(s) impayée(s) – dossier {{dossier.reference}}',
    'Madame, Monsieur,\n\nSauf erreur de notre part, les factures {{creance.factures}} émises par {{creancier.nom}} restent impayées à ce jour, pour un montant de {{creance.principal}}.\n\nNous vous remercions de bien vouloir régler cette somme avant le {{date.limite}}, par virement ou par chèque. Les modalités sont indiquées sur {{paiement.lien}}.\n\nSi votre règlement est déjà parti, merci de ne pas tenir compte de ce courrier. En cas de difficulté, contactez-nous : nous chercherons ensemble une solution.',
  ),
  t(
    'ferme',
    'Relance ferme',
    'Courrier',
    'LETTER',
    3,
    '12/09/2026',
    'Camille Laurent',
    128,
    'Scénario standard, étape J+30',
    'Deuxième relance – dossier {{dossier.reference}}',
    `Madame, Monsieur,\n\n${FIRST}\n\nMalgré celui-ci, les factures {{creance.factures}} restent impayées. La somme due s’élève désormais à {{creance.total}}, indemnités forfaitaires comprises.\n\nNous vous demandons de régler cette somme avant le {{date.limite}}. Moyens de paiement : {{paiement.lien}}.\n\nSans règlement ni prise de contact de votre part, {{creancier.nom}} pourra engager une procédure judiciaire.`,
    { isReminder: true },
  ),
  t(
    'demeure',
    'Mise en demeure',
    'LRAR',
    'LETTER',
    4,
    '03/10/2026',
    'Camille Laurent',
    21,
    'Scénario standard, étape J+60, après accord du créancier',
    'Mise en demeure de payer – dossier {{dossier.reference}}',
    // The words of the cabinet's model of formal notice (17/12/2026); the claim, the payment and the law are fixed blocks.
    `Madame, Monsieur,\n\n${FIRST}\n\nLe cabinet {{cabinet.nom}}, qui exerce une activité de recouvrement amiable, est mandaté par la société {{creancier.nom}} au titre des factures {{creance.factures}}. Vous restez redevable envers elle de la somme de {{creance.total}}, détaillée ci-après.\n\nPar la présente, nous vous mettons en demeure de régler cette somme au plus tard le {{date.limite}}, auprès de notre cabinet, selon les modalités indiquées ci-après.\n\nSi vous avez déjà réglé cette somme, merci de nous adresser le justificatif. En cas de difficulté ou de contestation, contactez-nous : un échéancier peut être étudié avec votre créancier.\n\nÀ défaut de règlement ou d’accord sur un échéancier dans ce délai, nous en informerons {{creancier.nom}}, qui pourra décider des suites à donner, y compris par la voie judiciaire.\n\nNous vous prions d’agréer, Madame, Monsieur, l’expression de nos salutations distinguées.`,
    { registered: true, isReminder: true },
  ),
  t(
    'echeancier',
    'Proposition d’échéancier',
    'Courrier',
    'LETTER',
    2,
    '18/10/2026',
    'Thomas Giraud',
    37,
    'Rédaction, échéanciers',
    'Proposition d’échéancier de paiement – dossier {{dossier.reference}}',
    // The words of the cabinet's model (19/12/2026); the installments follow the first paragraph, the signature online the last.
    'Madame, Monsieur,\n\nLe cabinet {{cabinet.nom}}, qui exerce une activité de recouvrement amiable, est mandaté par la société {{creancier.nom}} au titre des factures {{creance.factures}}. Vous restez redevable envers elle de la somme de {{creance.total}}. Pour vous permettre de la régler, et en accord avec notre mandant, nous vous proposons un paiement en {{echeancier.mensualites}} échéances.\n\nPour accepter cette proposition, signez-la en ligne sur {{paiement.lien}} avant le {{date.limite}}. Si une échéance n’est pas réglée à sa date, l’échéancier prendra fin et le solde restant dû redeviendra immédiatement exigible. Sans retour de votre part avant cette date, nous en informerons {{creancier.nom}}, qui pourra décider des suites à donner, y compris par la voie judiciaire.\n\nNous vous prions d’agréer, Madame, Monsieur, l’expression de nos salutations distinguées.',
  ),
  t(
    'attestation',
    'Attestation de solde',
    'Courrier',
    'LETTER',
    1,
    '02/06/2026',
    'Camille Laurent',
    19,
    'Clôture d’un dossier réglé',
    'Attestation de solde de votre dossier {{dossier.reference}}',
    // The words of the cabinet's model (19/12/2026); the payments received follow the first paragraph.
    'Madame, Monsieur,\n\nLe cabinet {{cabinet.nom}}, qui exerce une activité de recouvrement amiable, mandaté par la société {{creancier.nom}}, atteste que {{debiteur.raison_sociale}} a réglé l’intégralité des sommes dues au titre des factures {{creance.factures}} (dossier {{dossier.reference}}).\n\nEn conséquence, aucune somme ne reste due au titre de ce dossier et la procédure de recouvrement amiable est close.\n\nLa présente attestation est établie pour servir et valoir ce que de droit. Nous vous remercions de votre règlement et vous conseillons de conserver ce courrier.\n\nNous vous prions d’agréer, Madame, Monsieur, l’expression de nos salutations distinguées.',
  ),
  t(
    'rappel',
    'Rappel avant échéance',
    'E-mail',
    'EMAIL',
    5,
    '30/08/2026',
    'Thomas Giraud',
    402,
    'Scénario préventif, J−3',
    'Rappel : facture(s) {{creance.factures}} à régler avant le {{date.limite}}',
    'Madame, Monsieur,\n\nNous intervenons en qualité de mandataire de la société {{creancier.nom}}.\n\nNous vous rappelons que le règlement de la somme de {{creance.principal}} par {{debiteur.raison_sociale}} est attendu au plus tard le {{date.limite}}. Si votre paiement est déjà programmé, merci de ne pas tenir compte de ce message.\n\nUn règlement à la date prévue vous évite les pénalités de retard et l’indemnité forfaitaire de 40 € pour frais de recouvrement prévues par l’article L441-10 du Code de commerce.\n\nRèglement par virement ou par chèque : {{paiement.lien}}.\n\nUne question ? Contactez-nous.\n\nVous avez déjà réglé ? Répondez simplement à ce message en joignant votre justificatif : nous clôturerons le dossier.\n\nVeuillez agréer, Madame, Monsieur, l’expression de nos salutations distinguées.',
  ),
  t(
    'relance-email-1',
    'Relance e-mail niveau 1',
    'E-mail',
    'EMAIL',
    1,
    '29/11/2026',
    'Legarec',
    0,
    'Relances par e-mail, niveau 1 (relance amiable)',
    'Relance de paiement : facture(s) {{creance.factures}} en attente de règlement',
    'Madame, Monsieur,\n\nNous intervenons en qualité de mandataire de la société {{creancier.nom}}.\n\nSauf erreur ou omission de notre part, {{debiteur.raison_sociale}} reste redevable de la somme de {{creance.total}}, au titre des factures {{creance.factures}}.\n\nÀ régler avant le {{date.limite}}. Les pénalités de retard et les intérêts légaux continuent de courir jusqu’au paiement complet. Une indemnité forfaitaire de 40 € pour frais de recouvrement est due par facture (article L441-10 du Code de commerce). À défaut de règlement ou de contact dans ce délai, nous serons contraints de poursuivre le recouvrement de cette créance, y compris par voie judiciaire.\n\nRèglement par virement ou par chèque : {{paiement.lien}}.\n\nEn cas de difficulté, contactez-nous afin de convenir d’un échéancier.\n\nVous avez déjà réglé ? Répondez simplement à ce message en joignant votre justificatif : nous clôturerons le dossier.\n\nVeuillez agréer, Madame, Monsieur, l’expression de nos salutations distinguées.',
  ),
  t(
    'relance-email-2',
    'Relance e-mail niveau 2',
    'E-mail',
    'EMAIL',
    1,
    '29/11/2026',
    'Legarec',
    0,
    'Relances par e-mail, niveau 2 (relance ferme)',
    'Deuxième rappel : dossier en voie de contentieux',
    'Madame, Monsieur,\n\nNous intervenons en qualité de mandataire de la société {{creancier.nom}}.\n\nNotre première relance est restée sans réponse. {{debiteur.raison_sociale}} reste redevable de la somme de {{creance.total}}, au titre des factures {{creance.factures}}. Le retard de paiement est constitué et le dossier est en voie de transmission à notre service contentieux.\n\nDernier délai amiable : règlement avant le {{date.limite}}. À défaut de règlement ou d’accord écrit sur un échéancier dans ce délai, votre dossier sera transmis à notre service contentieux pour le dépôt d’une requête en injonction de payer devant la juridiction compétente. Les frais de procédure pourront alors être mis à votre charge, en plus des pénalités de retard qui continuent de courir. Régler maintenant est le seul moyen d’éviter ces frais et d’arrêter le cours des pénalités de retard.\n\nRèglement par virement ou par chèque : {{paiement.lien}}.\n\nUn échéancier reste possible si vous nous contactez avant l’expiration du délai. Passé ce délai, cette possibilité ne sera plus offerte.\n\nVous avez déjà réglé ? Répondez simplement à ce message en joignant votre justificatif : nous clôturerons le dossier.\n\nVeuillez agréer, Madame, Monsieur, l’expression de nos salutations distinguées.',
  ),
  t(
    'relance-email-3',
    'Relance e-mail niveau 3',
    'E-mail',
    'EMAIL',
    1,
    '29/11/2026',
    'Legarec',
    0,
    'Relances par e-mail, niveau 3 (dernier avis avant procédure)',
    'Dernier avis avant procédure judiciaire',
    'Madame, Monsieur,\n\nNous intervenons en qualité de mandataire de la société {{creancier.nom}}.\n\nMalgré nos précédentes relances, restées sans effet, {{debiteur.raison_sociale}} reste redevable de la somme de {{creance.total}}, au titre des factures {{creance.factures}}. Cette créance est certaine, liquide et exigible. Le présent message constitue notre dernier avis avant l’engagement d’une procédure judiciaire.\n\nDélai impératif : règlement avant le {{date.limite}}. Passé ce délai, sans règlement ni prise de contact de votre part, nous déposerons sans autre avis une requête en injonction de payer devant la juridiction compétente. Une fois l’ordonnance rendue exécutoire, son exécution forcée sera confiée à un commissaire de justice : saisie sur vos comptes bancaires ou saisie de vos biens, les frais d’exécution étant à la charge du débiteur. Les pénalités de retard continuent de courir jusqu’au paiement complet. Aucun nouveau délai ne sera accordé.\n\nRèglement par virement ou par chèque : {{paiement.lien}}.\n\nSi un règlement partiel immédiat accompagné d’une proposition d’échéancier nous parvient dans le délai, nous suspendrons la procédure. Contactez-nous sans attendre.\n\nVous avez déjà réglé ? Répondez simplement à ce message en joignant votre justificatif : nous clôturerons le dossier.\n\nVeuillez agréer, Madame, Monsieur, l’expression de nos salutations distinguées.',
  ),
  t(
    'sms',
    'Relance SMS J+21',
    'SMS',
    'SMS',
    7,
    '05/11/2026',
    'Camille Laurent',
    1196,
    'Scénario standard, étape J+21',
    null,
    'Legarec pour {{creancier.nom}} : {{creance.principal}} dus (dossier {{dossier.reference}}), courrier {{dossier.premier_courrier_reference}} du {{dossier.premier_courrier_date}}. Infos : {{paiement.lien}} ou 01 87 88 02 98.',
    { isReminder: true },
  ),
  // One template for each document of Facturation (24/12/2026, request of the user): every invoice, a commission or one typed by hand.
  t('fac-com', 'Facture', 'Facture', 'INVOICE', 3, '28/09/2026', 'Marie Dubreuil', 5, 'Facturation et reversements', null, '', {
    zones: INVOICE_ZONES,
  }),
  t('dev-amiable', 'Devis recouvrement amiable', 'Devis', 'INVOICE', 2, '21/09/2026', 'Marie Dubreuil', 3, 'Facturation, prospects', null, '', {
    quote: true,
    zones: QUOTE_ZONES,
  }),
  t(
    'con-convention',
    'Convention de recouvrement amiable',
    'Contrat',
    'CONTRACT',
    2,
    '12/03/2026',
    'Marie Dubreuil',
    1,
    'Facturation, contrats (signés sur papier)',
    null,
    '',
    { zones: CONTRACT_ZONES },
  ),
  t('avoir', 'Avoir', 'Avoir', 'INVOICE', 1, '24/12/2026', 'Legarec', 1, 'Facturation, pour un avoir', null, '', {
    credit: true,
    zones: OWN_BILLING_ZONES.CREDIT_NOTE,
  }),
  /*
   * The SMS a colleague picks in a conversation (30/12/2026, texts validated by the user): no amount, no name of a creditor, no
   * threat, someone else may read the phone. One SMS each: straight apostrophes, no « ç » nor « ê ». Last of the list: a test
   * waiting in the queue names a template by its place.
   */
  t(
    'sms-premier',
    'SMS premier contact',
    'SMS',
    'SMS',
    1,
    '30/12/2026',
    'Legarec',
    0,
    'Page SMS, au choix',
    null,
    'Legarec, cabinet de recouvrement : un courrier vous a été adressé, {{debiteur.identifiant}}. Détail sur {{paiement.lien}}.',
  ),
  t(
    'sms-rappel',
    'SMS rappel',
    'SMS',
    'SMS',
    1,
    '30/12/2026',
    'Legarec',
    0,
    'Page SMS, au choix',
    null,
    "Legarec : votre dossier, {{debiteur.identifiant}}, reste à régler. Paiement ou demande d'échéancier sur {{paiement.lien}}.",
  ),
  t(
    'sms-silence',
    'SMS sans réponse',
    'SMS',
    'SMS',
    1,
    '30/12/2026',
    'Legarec',
    0,
    'Page SMS, au choix',
    null,
    'Legarec : sans nouvelles de vous, {{debiteur.identifiant}}. Merci de régler ou de nous répondre : {{paiement.lien}}.',
  ),
  t(
    'sms-promesse',
    'SMS promesse non tenue',
    'SMS',
    'SMS',
    1,
    '30/12/2026',
    'Legarec',
    0,
    'Page SMS, au choix',
    null,
    'Legarec : le paiement prévu ne nous est pas parvenu, {{debiteur.identifiant}}. Déjà réglé ? Écrivez-nous : {{paiement.lien}}.',
  ),
  t(
    'sms-echeance',
    'SMS échéance proche',
    'SMS',
    'SMS',
    1,
    '30/12/2026',
    'Legarec',
    0,
    'Page SMS, au choix',
    null,
    'Legarec : votre prochaine échéance approche, {{debiteur.identifiant}}. Détail et paiement : {{paiement.lien}}.',
  ),
  t(
    'sms-echeance-manquee',
    'SMS échéance manquée',
    'SMS',
    'SMS',
    1,
    '30/12/2026',
    'Legarec',
    0,
    'Page SMS, au choix',
    null,
    "Legarec : une échéance n'a pas été réglée, {{debiteur.identifiant}}. Régularisez ou contactez-nous : {{paiement.lien}}.",
  ),
  t(
    'sms-appel',
    'SMS appel manqué',
    'SMS',
    'SMS',
    1,
    '30/12/2026',
    'Legarec',
    0,
    'Page SMS, au choix',
    null,
    "Legarec : {{dossier.gestionnaire}} a cherché à vous joindre, {{debiteur.identifiant}}. Répondez à ce SMS pour convenir d'un appel.",
  ),
];
const example = Object.fromEntries(MERGE_FIELDS.map((item) => [item.code, item.example as string]));
/** Examples of the preview: fictional debtors of the demonstration. */
export const TEMPLATE_SAMPLES: TemplateDetail['samples'] = [
  {
    id: 'bp',
    label: 'Bâtiplus SAS · Matériaux Delta',
    values: {
      ...example,
      'creance.factures': 'F-2026-0712, F-2026-0745 et F-2026-0790',
      'debiteur.adresse': '14 rue des Forges\n69007 Lyon',
      'debiteur.contact': 'M. Julien Garnier',
      'creance.total': '49 448.40 €',
      'dossier.gestionnaire': 'Camille Laurent',
      'date.jour': '23 novembre 2026',
      'client.nom': 'Matériaux Delta',
      'client.adresse': 'ZI des Platanes\n38070 Saint-Quentin-Fallavier',
    },
  },
  {
    id: 'gh',
    label: 'Groupe Hélio · Médiatel',
    values: {
      ...example,
      'debiteur.raison_sociale': 'Groupe Hélio',
      'debiteur.adresse': '3 avenue Jean-Jaurès\n13002 Marseille',
      'debiteur.contact': 'Mme Nadia Ferhat',
      'creance.factures': 'F-2026-0533',
      'creance.principal': '36 750.00 €',
      'creance.interets': '642.80 €',
      'creance.indemnites': '40.00 €',
      'creance.total': '37 432.80 €',
      'echeancier.montant': '9 358.20 €',
      'creancier.nom': 'Médiatel',
      'creancier.adresse': '27 quai Perrache, 69002 Lyon',
      'dossier.reference': 'LGR-2026-05107',
      'dossier.gestionnaire': 'Sarah Morel',
      'client.nom': 'Médiatel',
      'client.adresse': '27 quai Perrache\n69002 Lyon',
      'client.contact': 'M. Olivier Brunet',
      'commission.taux': '10 %',
    },
  },
];
/**
 * The fields a template may name (15/12/2026): those of its family and of the firm, never those of a list (a list is printed
 * by Legarec: the invoices of a claim, the lines of an invoice). `creance.factures` reads their numbers in a sentence.
 */
const LIST_ONLY = new Set(['lignes', 'facture.numero', 'facture.date', 'facture.echeance', 'facture.montant']);
export const TEXT_FIELDS: Readonly<Record<StoredTemplate['category'], readonly string[]>> = {
  COLLECTION: MERGE_FIELDS.filter((item) => item.scope !== 'Facturation' && !('list' in item) && !LIST_ONLY.has(item.code)).map((item) => item.code),
  BILLING: MERGE_FIELDS.filter((item) => item.scope !== 'Recouvrement' && !('list' in item) && !LIST_ONLY.has(item.code)).map((item) => item.code),
};
/** The field of the access code: in the body of a letter alone (`accessCode` of its zone). */
export const ACCESS_CODE_FIELD = 'debiteur.code_acces';
/** What `checkTextTemplate` checks a version of this template against. */
export const specOf = (item: Pick<StoredTemplate, 'kind' | 'category' | 'zones'>): TextTemplateSpec => ({
  zones: item.zones.map(({ text: _text, ...zone }) => zone),
  fields: TEXT_FIELDS[item.category],
  accessCodeFields: item.category === 'COLLECTION' ? [ACCESS_CODE_FIELD] : [],
  sms: item.kind === 'SMS',
  collection: item.category === 'COLLECTION',
});
/** The zones of the first version, as the catalogue writes them. */
export const catalogueZones = (item: Pick<StoredTemplate, 'zones'>): Zones => Object.fromEntries(item.zones.map((zone) => [zone.name, zone.text]));
/** A version as `template_versions.source` keeps it once written in text (`format = 'text'`): `{"zones":{…}}`. */
export const storedSource = (zones: Zones) => JSON.stringify({ zones });
/** The zones of a stored version, or null when it holds none (a JSON object of strings under `zones`). */
export function zonesOfStored(source: string): Zones | null {
  try {
    const parsed: unknown = JSON.parse(source);
    const zones = (parsed as { zones?: unknown } | null)?.zones;
    if (!zones || typeof zones !== 'object' || Array.isArray(zones)) return null;
    const entries = Object.entries(zones);
    return entries.every(([, value]) => typeof value === 'string') ? (Object.fromEntries(entries) as Zones) : null;
  } catch {
    return null;
  }
}
/** The file of a version, `.txt` of `## zone` sections (question 465), downloaded and imported again. */
export const templateFile = (item: Pick<StoredTemplate, 'zones'>, zones: Zones) => writeTemplateFile(zones, { zones: item.zones });
/** A file read back, its sections lower-cased: null when it is no file of a template. */
export const zonesOfFile = (file: string): Zones | null => readTemplateFile(file);
/** The fields named in a version, its zones in order. */
export const fieldsOfZones = (zones: Zones) => [...new Set(Object.values(zones).flatMap((text) => fieldsOf(text)))];
/**
 * « Télécharger l’aperçu (PDF) »: a letter, an e-mail of the collection, an invoice, a quote or a contract (13/12/2026). Not
 * a text message (its mention « STOP » comes with the SMS account, lot R).
 */
export const previewable = (item: StoredTemplate) => item.kind !== 'SMS';
export const slug = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** An invoice of a claim as a letter prints it (« Détail de la créance »), every value already written. */
export interface SampleInvoice {
  numero: string;
  date: string;
  echeance: string;
  montant: string;
}

/**
 * An example of the preview as the API and the simulations read it: its values, the amounts written as the firm writes them
 * (« Séparateur des centimes », 14/12/2026), and the invoices of its claim: the numbers of the example, the principal shared
 * between them, the dates of the example.
 */
export function sampleClaim(index = 0): { values: Record<string, string>; invoices: SampleInvoice[] } {
  const values = Object.fromEntries(Object.entries(TEMPLATE_SAMPLES[index]?.values ?? {}).map(([code, value]) => [code, withCentsMark(value)]));
  const numbers = (values['creance.factures'] ?? '').split(/\s*(?:,|\set\s)\s*/u).filter(Boolean);
  // Read with the point or the comma before the cents.
  const principal = parseCents(values['creance.principal'] ?? '') ?? 0;
  const share = Math.floor(principal / Math.max(numbers.length, 1));
  const invoices = numbers.map((numero, position) => ({
    numero,
    date: values['facture.date'] ?? '',
    echeance: values['facture.echeance'] ?? '',
    montant: formatCents(position === 0 ? principal - share * (numbers.length - 1) : share, { decimals: 'always' }),
  }));
  return { values, invoices };
}

/** What the plan and the certificate of the catalogue print besides their words, for an example of the preview (19/12/2026). */
export interface SampleTables {
  plan?: { total: string; installments: { dueOn: string; amount: string; left: string }[] };
  settlement?: { total: string; settledOn: string; payments: { on: string; method: string; amount: string }[] };
}
/** Four installments of the total of the example for `echeancier`, three payments of it for `attestation`; nothing for another. */
export function sampleTables(id: string, index = 0): SampleTables {
  const cents = parseCents(sampleClaim(index).values['creance.total'] ?? '') ?? 0;
  const total = formatCents(cents, { decimals: 'always' });
  const shares = (count: number) =>
    Array.from({ length: count }, (_, at) => (at === count - 1 ? cents - Math.floor(cents / count) * (count - 1) : Math.floor(cents / count)));
  if (id === 'echeancier') {
    let left = cents;
    const installments = shares(4).map((share, at) => {
      left -= share;
      return { dueOn: `05/0${at + 1}/2027`, amount: formatCents(share, { decimals: 'always' }), left: formatCents(left, { decimals: 'always' }) };
    });
    return { plan: { total, installments } };
  }
  if (id === 'attestation') {
    const days = ['15/09/2026', '15/10/2026', '16/11/2026'];
    const payments = shares(3).map((share, at) => ({
      on: days[at]!,
      method: at === 1 ? 'Chèque' : 'Virement',
      amount: formatCents(share, { decimals: 'always' }),
    }));
    return { settlement: { total, settledOn: days[2]!, payments } };
  }
  return {};
}
