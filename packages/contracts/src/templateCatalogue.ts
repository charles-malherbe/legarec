import { MERGE_FIELDS } from './mergeFields';
import { formatCents } from './money';
import type { TemplateDetail } from './templates';

/**
 * The templates of the firm, with the texts validated in the mock-up: the first version of each, which the API serves until
 * a new one is published. `version`, `date`, `author` and `uses` are those of the demonstration, shown by the simulations only.
 */
const FIRST = 'Ce courrier fait suite à notre premier courrier {{dossier.premier_courrier_reference}} du {{dossier.premier_courrier_date}}.';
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
  | 'block'
  | 'status'
  | 'pending'
  | 'custom'
  | 'hidden'
  | 'whileHidden'
> & {
  isReminder: boolean;
  /** The file of an invoice, a quote or a contract, written as a whole page; the others are built from their text. */
  file?: string;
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
  isReminder: false,
  ...more,
});

/**
 * The documents of Facturation (13/12/2026), written from the pages that printed them until then (`billing.hbs`,
 * `commercial.hbs`): the header (logo, number and days, issuer and client) and the mentions are fixed blocks; the subject,
 * the lines, the totals, the articles and the signatures are the firm's. The three invoices share one page: a credit note
 * prints with the template of the invoice it corrects.
 */
const page = (body: string) => `<!doctype html>\n<html lang="fr">\n<body>\n${body}</body>\n</html>\n`;
const LINES = `  <table class="lines">
    <thead>
      <tr><th>Désignation</th><th class="num">Montant HT</th><th class="num">TVA</th><th class="num">Montant TTC</th></tr>
    </thead>
    <tbody>
      {{#each lignes}}<tr><td>{{designation}}{{#if detail}}<br><small>{{detail}}</small>{{/if}}</td><td class="num">{{montant_ht}}</td><td class="num">{{tva}}</td><td class="num">{{montant_ttc}}</td></tr>{{/each}}
    </tbody>
  </table>
`;
const totals = (grand: string) => `  <div class="totals">
    <table>
      <tr><td>Total HT</td><td>{{document.total_ht}}</td></tr>
      <tr><td>TVA {{document.taux_tva}}</td><td>{{document.tva}}</td></tr>
    </table>
    <div class="grand"><span>${grand}</span><span>{{document.total_ttc}}</span></div>
  </div>
`;
const signatures = (client: string) => `  <div class="sign">
    <div class="slot">
      <p class="label">Pour {{cabinet.nom}}</p>
      <p class="label">Date et signature</p>
    </div>
    <div class="slot">
      <p class="label">${client}</p>
      {{#if client.contact}}<p>{{client.contact}}</p>{{/if}}
      <p class="label">Date et signature</p>
    </div>
  </div>
`;
const INVOICE = page(`  {{> en_tete}}
  {{#if document.periode}}<div class="box"><p>Commission sur les sommes encaissées pour votre compte {{document.periode}}.</p></div>{{/if}}
  <h2>Détail</h2>
${LINES}${totals('{{#if document.facture_corrigee}}Total de l’avoir TTC{{else}}Net à payer TTC{{/if}}')}  {{> mentions_facture}}
`);
const QUOTE = page(`  {{> en_tete}}
  <div class="box"><p><b>Objet</b> : {{document.objet}}</p></div>
  <h2>Détail de la prestation</h2>
${LINES}${totals('Total TTC')}  {{> mentions_facture}}
${signatures('Bon pour accord, pour le client')}`);
const ARTICLES: [string, string][] = [
  ['Objet', 'Le créancier confie au cabinet le recouvrement amiable de ses factures impayées, transmises par import ou depuis son espace en ligne.'],
  [
    'Rémunération',
    'Commission de {{commission.taux}} sur les sommes effectivement encaissées, et frais d’ouverture de {{contrat.frais_ouverture}} par dossier.',
  ],
  ['Reversements', 'Les sommes encaissées sont reversées chaque mois, déduction faite de la commission, avec un relevé détaillé.'],
  ['Échéanciers', 'Le cabinet peut accorder un échéancier {{contrat.echeancier}} ; au-delà, l’accord écrit du créancier est requis.'],
  ['Durée', 'À compter du {{contrat.date_effet}}, pour {{contrat.duree}}, résiliable avec un préavis de {{contrat.preavis}}.'],
  [
    'Données personnelles',
    'Le cabinet traite les données des dossiers en sous-traitant du créancier (article 28 du RGPD), et en responsable du traitement pour sa comptabilité, sa sécurité, son personnel et sa téléphonie.',
  ],
];
const CONTRACT = page(`  {{> en_tete}}
  <div class="box"><p><b>Objet</b> : {{document.objet}} entre {{cabinet.nom}} et {{client.nom}}</p></div>
  <div class="articles">
${ARTICLES.map(([title, text]) => `    <h3>${title}</h3>\n    <p>${text}</p>\n`).join('')}  </div>
  <p>Le cabinet agit au nom et pour le compte du créancier, dans le respect des articles R124-1 et suivants du Code des procédures civiles d’exécution. Les fonds encaissés sont reversés sur un compte dédié.</p>
${signatures('Pour le créancier')}`);
/** The words of a page, as the screen shows its text. */
const wordsOf = (html: string) =>
  html
    .replace(/\{\{[#/>][^}]*\}\}|\{\{else\}\}/gu, '')
    .replace(/<\/(?:p|h2|h3|tr|div)>/gu, '\n')
    .replace(/<[^>]+>/gu, ' ')
    .replace(/[ \t]+/gu, ' ')
    .replace(/\s*\n\s*/gu, '\n')
    .trim();
const billing = (file: string) => ({ file, body: wordsOf(file) });

/** The lines of the example of an invoice and of a quote, in cents: the API prints them as an issued document would be. */
export const BILLING_SAMPLE_LINES = {
  invoice: [
    { label: 'Commission de recouvrement', detail: 'Sommes recouvrées : 45 200.00 €', net: 542_400, vat: 108_480 },
    { label: 'Frais refacturés', detail: '3 lettres recommandées', net: 2_340, vat: 468 },
  ],
  quote: [{ label: 'Frais d’ouverture de dossier', detail: '10 dossiers à 15.00 €', net: 15_000, vat: 3_000 }],
} as const;
const money = (cents: number) => formatCents(cents, { decimals: 'always' });
/**
 * The lines and values of the example of an invoice, a quote or a contract, as the simulation fills them: a commission covers
 * a period, an invoice typed by hand has its due day, none corrects another.
 */
export function billingSample(item: Pick<StoredTemplate, 'id' | 'kind' | 'quote'>): { lignes: Record<string, string>[]; values: Record<string, string> } {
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
    })),
    values: {
      'document.facture_corrigee': '',
      'document.periode': item.id === 'fac-com' ? (example['document.periode'] ?? '') : '',
      'document.echeance': item.id === 'fac-com' ? '' : (example['document.echeance'] ?? ''),
      ...(item.quote
        ? { 'document.numero': 'DE-2026-0043', 'document.total_ht': money(net), 'document.tva': money(vat), 'document.total_ttc': money(net + vat) }
        : {}),
      ...(item.kind === 'CONTRACT' ? { 'document.numero': 'CT-2026-0007', 'document.objet': 'Convention de recouvrement amiable' } : {}),
    },
  };
}
/** What a template added by the firm says until a file replaces it: a value in brackets, so that nothing leaves with it. */
const STARTER = '[TEXTE DU MODÈLE À IMPORTER]';
/** A template added by the firm, as the catalogue's are: its first version is a starter text. */
export const customTemplate = ({ code, name, kind, date: created }: { code: string; name: string; kind: 'LETTER' | 'EMAIL' | 'SMS'; date: string }) =>
  t(
    code,
    name,
    kind === 'LETTER' ? 'Courrier' : kind === 'EMAIL' ? 'E-mail' : 'SMS',
    kind,
    1,
    created,
    'Legarec',
    0,
    'Modèle ajouté par le cabinet',
    kind === 'SMS' ? null : `${name} – dossier {{dossier.reference}}`,
    kind === 'SMS' ? STARTER : `Madame, Monsieur,\n\n${STARTER}`,
  );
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
    `Madame, Monsieur,\n\n${FIRST}\n\nMalgré nos relances, les factures {{creance.factures}} émises par {{creancier.nom}} demeurent impayées.\n\nPar la présente, nous vous mettons en demeure de régler la somme de {{creance.total}} au plus tard le {{date.limite}}, soit :\n– principal : {{creance.principal}}\n– intérêts de retard : {{creance.interets}}\n– indemnités forfaitaires : {{creance.indemnites}}\n\nVous pouvez payer par virement ou par chèque. Les modalités sont indiquées sur {{paiement.lien}}.\n\nÀ défaut de règlement à cette date, {{creancier.nom}} pourra saisir la juridiction compétente.`,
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
    'Rédiger un courrier, échéanciers',
    'Proposition d’échéancier – dossier {{dossier.reference}}',
    'Madame, Monsieur,\n\nComme convenu, {{creancier.nom}} accepte que la somme de {{creance.total}} soit réglée en {{echeancier.mensualites}} mensualités de {{echeancier.montant}}.\n\nPour valider cet échéancier, signez-le en ligne sur {{paiement.lien}} avant le {{date.limite}}. Les versements, par virement ou par chèque, commenceront le mois suivant.\n\nUn retard de paiement rendrait l’échéancier caduc et la totalité de la somme immédiatement exigible.',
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
    'Attestation de solde – dossier {{dossier.reference}}',
    'Madame, Monsieur,\n\nNous attestons que {{debiteur.raison_sociale}} a réglé l’intégralité des sommes dues à {{creancier.nom}} au titre des factures {{creance.factures}}.\n\nLe dossier {{dossier.reference}} est clos. Aucune autre somme ne vous sera réclamée à ce titre.',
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
    'Rappel : facture {{creance.factures}} à régler le {{date.limite}}',
    'Bonjour {{debiteur.contact}},\n\nPour rappel, le règlement de {{creance.principal}} à {{creancier.nom}} est attendu le {{date.limite}}.\n\nLes moyens de paiement sont indiqués ici : {{paiement.lien}}\n\nSi c’est déjà fait, merci et bonne journée.\nL’équipe Legarec',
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
    'Relance : facture(s) {{creance.factures}} impayée(s)',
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
    'Important : facture(s) {{creance.factures}} toujours impayée(s)',
    'Madame, Monsieur,\n\nNous intervenons en qualité de mandataire de la société {{creancier.nom}}.\n\nNotre première relance est restée sans réponse. {{debiteur.raison_sociale}} reste redevable de la somme de {{creance.total}}, au titre des factures {{creance.factures}}. Le retard de paiement est constitué et le dossier est en voie de transmission à notre service contentieux.\n\nDernier délai amiable : règlement avant le {{date.limite}}. À défaut de règlement ou d’accord écrit sur un échéancier dans ce délai, votre dossier sera transmis à notre service contentieux pour le dépôt d’une requête en injonction de payer devant la juridiction compétente. Les frais de procédure pourront alors être mis à votre charge, en plus des pénalités de retard et des intérêts légaux qui continuent de courir. Régler maintenant est le seul moyen d’éviter ces frais et d’arrêter le cours des intérêts.\n\nRèglement par virement ou par chèque : {{paiement.lien}}.\n\nUn échéancier reste possible si vous nous contactez avant l’expiration du délai. Passé ce délai, cette possibilité ne sera plus offerte.\n\nVous avez déjà réglé ? Répondez simplement à ce message en joignant votre justificatif : nous clôturerons le dossier.\n\nVeuillez agréer, Madame, Monsieur, l’expression de nos salutations distinguées.',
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
    'DERNIER AVIS avant procédure : facture(s) {{creance.factures}}',
    'Madame, Monsieur,\n\nNous intervenons en qualité de mandataire de la société {{creancier.nom}}.\n\nMalgré nos précédentes relances, restées sans effet, {{debiteur.raison_sociale}} reste redevable de la somme de {{creance.total}}, au titre des factures {{creance.factures}}. Cette créance est certaine, liquide et exigible. Le présent message constitue notre dernier avis avant l’engagement d’une procédure judiciaire.\n\nDélai impératif : règlement avant le {{date.limite}}. Passé ce délai, sans règlement ni prise de contact de votre part, nous déposerons sans autre avis une requête en injonction de payer devant la juridiction compétente. Une fois l’ordonnance rendue exécutoire, son exécution forcée sera confiée à un commissaire de justice : saisie sur vos comptes bancaires ou saisie de vos biens, les frais d’exécution étant à la charge du débiteur. Les pénalités de retard et les intérêts légaux continuent de courir jusqu’au paiement complet. Aucun nouveau délai ne sera accordé.\n\nRèglement par virement ou par chèque : {{paiement.lien}}.\n\nSi un règlement partiel immédiat accompagné d’une proposition d’échéancier nous parvient dans le délai, nous suspendrons la procédure. Contactez-nous sans attendre.\n\nVous avez déjà réglé ? Répondez simplement à ce message en joignant votre justificatif : nous clôturerons le dossier.\n\nVeuillez agréer, Madame, Monsieur, l’expression de nos salutations distinguées.',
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
  t(
    'fac-com',
    'Facture de commission mensuelle',
    'Facture',
    'INVOICE',
    3,
    '28/09/2026',
    'Marie Dubreuil',
    5,
    'Facturation, émission mensuelle',
    null,
    '',
    billing(INVOICE),
  ),
  t(
    'fac-frais',
    'Refacturation de frais de procédure',
    'Facture',
    'INVOICE',
    2,
    '14/10/2026',
    'Marie Dubreuil',
    2,
    'Facturation, frais avancés',
    null,
    '',
    billing(INVOICE),
  ),
  t(
    'fac-forfait',
    'Facture forfaitaire',
    'Facture',
    'INVOICE',
    1,
    '05/05/2026',
    'Marie Dubreuil',
    1,
    'Facturation, prestations ponctuelles',
    null,
    '',
    billing(INVOICE),
  ),
  t('dev-amiable', 'Devis recouvrement amiable', 'Devis', 'INVOICE', 2, '21/09/2026', 'Marie Dubreuil', 3, 'Facturation, prospects', null, '', {
    quote: true,
    ...billing(QUOTE),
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
    billing(CONTRACT),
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
const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const blockOf = (item: StoredTemplate) =>
  item.kind === 'SMS' ? 'mention_sms' : item.category === 'COLLECTION' ? 'mentions_recouvrement' : item.kind === 'CONTRACT' ? 'en_tete' : 'mentions_facture';
/**
 * « Télécharger l’aperçu (PDF) »: a template whose blocks the API holds: a letter, an e-mail of the collection, an invoice, a
 * quote or a contract (13/12/2026). Not a text message (its mention « STOP » comes with the SMS account, lot R).
 */
export const previewable = (item: StoredTemplate) => item.kind !== 'SMS';
export const sourceOf = (item: StoredTemplate) => {
  // The catalogue is written in Handlebars (13/12/2026): the file downloaded, the text and what leaves are the same.
  if (item.file) return item.file;
  if (item.kind === 'SMS') return `${item.body} {{> mention_sms}}\n`;
  const paragraphs = item.body.split(/\n\s*\n/).map((text) => `  <p>${escape(text).replace(/\n/g, '<br>')}</p>`);
  return `<!doctype html>\n<html lang="fr">\n<body>\n  {{> en_tete}}\n${paragraphs.join('\n')}\n  {{> ${blockOf(item)}}}\n</body>\n</html>\n`;
};
export const slug = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
