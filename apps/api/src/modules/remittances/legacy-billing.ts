import { charteCss } from '@legarec/documents';
import Handlebars from 'handlebars';
import type { CharteAssets } from '../../platform/pdf/charte';
import type { BillingFields } from './billing-fields';

/**
 * LEGACY, for the freezing of the documents issued before 15/12/2026 only (end of Handlebars; deleted in lot 5): the pages of
 * Facturation as Handlebars printed them, the catalogue of 13/12/2026 and the fixed blocks (`billing/page.hbs`,
 * `billing/en_tete.hbs`, `billing/mentions_facture.hbs`) copied here as they were. A document issued before renders ONCE
 * with them, its PDF is kept (`frozen_billing_pdfs`), and every reprint reads it (question 458: an issued document reprints
 * identically). Nothing else may import this module.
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
export const LEGACY_INVOICE = page(`  {{> en_tete}}
  {{#if document.periode}}<div class="box"><p>Commission sur les sommes encaissées pour votre compte {{document.periode}}.</p></div>{{/if}}
  <h2>Détail</h2>
${LINES}${totals('{{#if document.facture_corrigee}}Total de l’avoir TTC{{else}}Net à payer TTC{{/if}}')}  {{> mentions_facture}}
`);
export const LEGACY_QUOTE = page(`  {{> en_tete}}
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
export const LEGACY_CONTRACT = page(`  {{> en_tete}}
  <div class="box"><p><b>Objet</b> : {{document.objet}} entre {{cabinet.nom}} et {{client.nom}}</p></div>
  <div class="articles">
${ARTICLES.map(([title, text]) => `    <h3>${title}</h3>\n    <p>${text}</p>\n`).join('')}  </div>
  <p>Le cabinet agit au nom et pour le compte du créancier, dans le respect des articles R124-1 et suivants du Code des procédures civiles d’exécution. Les fonds encaissés sont reversés sur un compte dédié.</p>
${signatures('Pour le créancier')}`);

const EN_TETE = `{{!--
  En-tête d'une facture, d'un avoir, d'un devis ou d'un contrat (bloc imposé, 13/12/2026), mis en page comme les modèles du
  cabinet (06/12/2026) : le logo du kit média et la nature du document, la bande du numéro et des dates (facture corrigée
  d'un avoir, validité d'un devis), puis l'émetteur et le client (« Cabinet » et « Créancier » dans un contrat). Les valeurs
  arrivent mises en forme ; le cabinet et le client sont ceux gardés à l'émission.
--}}
<header class="doc-head">
  <img class="logo" src="{{{brand.logo}}}" alt="Logo du cabinet">
  <div class="kind">{{bloc.titre}}</div>
</header>
<table class="meta">
  <tr>
    <td><span class="label">{{bloc.libelle_numero}}</span><span class="value">{{document.numero}}</span></td>
    <td><span class="label">Date d’émission</span><span class="value">{{document.date}}</span></td>
    {{#if document.facture_corrigee}}<td><span class="label">Facture corrigée</span><span class="value">n° {{document.facture_corrigee}}</span></td>{{/if}}
    {{#if bloc.devis}}<td><span class="label">Valable jusqu’au</span><span class="value">{{document.echeance}}</span></td>{{/if}}
  </tr>
</table>
<div class="parties">
  <div class="party">
    <h3>{{bloc.emetteur}}</h3>
    <div class="name">{{cabinet.nom}}</div>
    Cabinet de recouvrement amiable<br>
    {{cabinet.adresse}}<br>
    {{cabinet.telephone}}<br>
    SIREN {{cabinet.siren}}<br>
    TVA intracommunautaire {{cabinet.tva}}
  </div>
  <div class="party">
    <h3>{{bloc.destinataire}}</h3>
    <div class="name">{{client.nom}}</div>
    {{#each bloc.adresse}}{{this}}<br>{{/each}}
    {{#if client.siren}}SIREN {{client.siren}}<br>{{/if}}
    {{#if client.tva}}TVA intracommunautaire {{client.tva}}{{/if}}
  </div>
</div>
`;
const MENTIONS_FACTURE = `{{!--
  Mentions d'une facture, d'un avoir ou d'un devis (bloc imposé, 13/12/2026), avec les mots validés de « Facturation » :
  - facture : « Règlement », l'échéance d'une facture saisie à la main et son règlement, puis les conditions (paiement à
    30 jours, pénalités de retard au taux de Paramètres › Cabinet, indemnité forfaitaire de 40 € entre professionnels
    seulement — décision du 13/12/2026 —, escompte : néant, catégorie de l'opération) ;
  - avoir : son motif et sa suite (reversement, virement, déduction) ;
  - devis : « Conditions », sa validité et le bon pour accord.
  Aucun compte n'est imprimé (question 311). Un contrat n'a pas de mentions de règlement.
--}}
{{#if bloc.facture}}
<h2>Règlement</h2>
<div class="box">
  {{#each bloc.notes}}<p>{{this}}</p>{{/each}}
  <p>{{bloc.conditions}}</p>
</div>
{{/if}}
{{#if bloc.avoir}}{{#if bloc.notes.length}}<div class="box">{{#each bloc.notes}}<p>{{this}}</p>{{/each}}</div>{{/if}}{{/if}}
{{#if bloc.devis}}
<h2>Conditions</h2>
<p>{{bloc.conditions}}</p>
{{/if}}
`;
const PAGE = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<title>{{bloc.titre}} n° {{bloc.numero}}</title>
{{> charte}}
<style>
  /*
    Invoice, credit note, quote or contract of the firm (13/12/2026), laid out as the cabinet's models of documents
    (06/12/2026): the body is the version of the template of Paramètres › Modèles kept by the document, its header and its
    mentions the fixed blocks (\`billing/en_tete.hbs\`, \`billing/mentions_facture.hbs\`); this page adds the answer of the client
    noted on a quote or a contract, then the identity of the firm. No account is printed for the payment (question 311), no
    electronic signature (question 299). Pages after the first are numbered by the PDF engine.
  */
  @page {
    size: A4;
    margin: 16mm 16mm 20mm;
    @bottom-right { content: counter(page) ' / ' counter(pages); font-family: 'Poppins', Arial, sans-serif; font-weight: 500; font-size: 7.5pt; color: #5D7087; }
  }
  @page :first {
    @bottom-right { content: none; }
  }
  .articles { counter-reset: article; }
  .articles h3 { margin: 4mm 0 1.2mm; font-size: 10pt; line-height: 1.3; break-after: avoid; }
  .articles h3::before { counter-increment: article; content: 'Article ' counter(article) ' – '; }
  .lines td small { display: block; margin-top: 0.4mm; font-size: 7.5pt; color: var(--slate); }
  .sign .slot p { margin: 0 0 1.4mm; }
  .identity { margin: 6mm 0 0; padding-top: 2.4mm; border-top: 0.26mm solid var(--line); }
</style>
</head>
<body>
{{{content}}}
{{#if bloc.decisions.length}}<div class="box">{{#each bloc.decisions}}<p>{{this}}</p>{{/each}}</div>{{/if}}
<p class="small identity">{{bloc.identite}}</p>
</body>
</html>
`;

/** The catalogue's page a document of this template printed with before (`fac-*` share the invoice). */
export const legacyCatalogueSource = (code: string) => (code === 'dev-amiable' ? LEGACY_QUOTE : code === 'con-convention' ? LEGACY_CONTRACT : LEGACY_INVOICE);

/** The body of a full page: the source of a template was one. */
const bodyOf = (html: string) => /<body[^>]*>([\s\S]*)<\/body>/iu.exec(html)?.[1] ?? html;

/** Flat values (`document.numero`) as the templates of before read them (`{{document.numero}}`). */
function nested(values: Readonly<Record<string, string>>): Record<string, Record<string, string>> {
  const data: Record<string, Record<string, string>> = {};
  for (const [code, value] of Object.entries(values)) {
    const [group, field] = code.split('.') as [string, string | undefined];
    if (field) (data[group] ??= {})[field] = value;
  }
  return data;
}

/**
 * The page of a document issued before 15/12/2026, as Handlebars printed it: the version of its template it kept (`source`,
 * Handlebars) or the catalogue's of then, filled with the fields of the document. Throws what the source refuses.
 */
export function legacyBillingPage(source: string, fields: BillingFields, assets: CharteAssets): string {
  const engine = Handlebars.create();
  engine.registerPartial('charte', `<style>${charteCss(assets)}</style>`);
  engine.registerPartial('en_tete', EN_TETE);
  engine.registerPartial('mentions_facture', MENTIONS_FACTURE);
  const data = { ...nested(fields.values), lignes: fields.lines, bloc: fields.bloc, brand: assets };
  const content = bodyOf(engine.compile(source)(data));
  return engine.compile(PAGE, { strict: true })({ content, bloc: fields.bloc, brand: assets });
}
