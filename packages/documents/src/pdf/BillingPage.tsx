import { CONTRACT_ARTICLES } from '@legarec/contracts/templateCatalogue';
import { withoutMarks } from '@legarec/contracts/templateRender';
import { Fragment, type ReactElement } from 'react';
import { Charte, type CharteAssets } from './Charte';
import { Lines, Paragraphs } from './Letter';
import { Band, DocHead, firmIdentity, modelPage, NUMBERED_PAGES } from './parts';

/** What the fixed parts of an invoice, a credit note, a quote or a contract read besides the merge fields. */
export interface BillingBlocks {
  titre: string;
  numero: string;
  libelle_numero: string;
  emetteur: string;
  destinataire: string;
  /** The lines of the address of the client. */
  adresse: readonly string[];
  facture: boolean;
  avoir: boolean;
  devis: boolean;
  /** A credit note issued since 30/12/2026, as the cabinet's model: its reason before its lines, its follow-up after its total. */
  avoir_detaille?: boolean;
  motif?: string;
  suite?: string;
  /** The due day and the settlement of an invoice, the reason and the follow-up of a credit note issued before. */
  notes: readonly string[];
  /** The terms of payment of an invoice, or those of a quote. */
  conditions: string;
  /** The answer of the client noted on a quote or a contract. */
  decisions: readonly string[];
  /** The legal form and the RCS of the firm, in its frame (19/12/2026; at the foot of the document before). */
  identite: string;
  /**
   * A document issued since 31/12/2026 follows the models of the cabinet of 29/12/2026 (its band, its frames, its terms one by
   * one, the firm at the foot of each page): the legal form and the RCS of the firm, apart. One issued before has none, and
   * reprints as it left.
   */
  modele?: { forme: string; rcs: string };
}

/** A line of an invoice or a quote, every amount already written. */
export interface BillingLine {
  designation: string;
  detail: string;
  montant_ht: string;
  tva: string;
  montant_ttc: string;
  /** Every line of a document issued since 26/12/2026 has both; a document of before has neither, and reprints unchanged. */
  quantite?: string;
  prix_unitaire?: string;
}

/** The three pages of Facturation: an invoice (and the credit note that corrects it), a quote, a contract. */
export type BillingFamily = 'INVOICE' | 'QUOTE' | 'CONTRACT';

/**
 * What a document of Facturation prints (15/12/2026, end of Handlebars): the words of the firm, its zones filled paragraph
 * by paragraph (`commission`, `detail`, `objet`, the articles of a contract, `mandat`), and what Legarec lays out: the
 * header, the lines and the totals, the mentions, the signatures. `values` holds the merge fields as written.
 */
export interface BillingData {
  family: BillingFamily;
  values: Readonly<Record<string, string>>;
  zones: Readonly<Record<string, readonly string[]>>;
  lines: readonly BillingLine[];
  bloc: BillingBlocks;
}

const CSS = `
  .articles { counter-reset: article; }
  .articles h3 { margin: 2.2mm 0 0.6mm; font-size: 10pt; line-height: 1.3; break-after: avoid; }
  .articles h3::before { counter-increment: article; content: 'Article ' counter(article) ' – '; }
  .lines td small { display: block; margin-top: 0.4mm; font-size: 7.5pt; color: var(--slate); }
  .articles p { margin-bottom: 1.4mm; line-height: 1.45; }
  /* The signatures of a contract never stand alone on a page: its last clause goes with them. */
  .signed-clause { break-inside: avoid; }
  .sign .slot p { margin: 0 0 1mm; }
`;

/** What the document is, under its kind, as the models of the cabinet (17/12/2026; a credit note, 29/12/2026). */
const SUBTITLES: Record<BillingFamily, string> = {
  INVOICE: 'Prestation de services',
  QUOTE: 'Proposition chiffrée',
  CONTRACT: 'Recouvrement amiable de créances',
};

/**
 * En-tête d'une facture, d'un avoir, d'un devis ou d'un contrat (bloc imposé, 13/12/2026), mis en page comme les modèles du
 * cabinet (06/12/2026) : le logo du kit média et la nature du document, la bande du numéro et des dates (facture corrigée
 * d'un avoir, validité d'un devis), puis l'émetteur et le client (« Cabinet » et « Créancier » dans un contrat). Les valeurs
 * arrivent mises en forme ; le cabinet et le client sont ceux gardés à l'émission.
 */
function FormerHead({ data, assets }: { data: BillingData; assets: CharteAssets }): ReactElement {
  const v = (code: string) => data.values[code] ?? '';
  const { bloc } = data;
  // Under its name already: the legal form and the RCS alone.
  const identity = bloc.identite.startsWith(v('cabinet.nom')) ? bloc.identite.slice(v('cabinet.nom').length).replace(/^[\s,]+/u, '') : bloc.identite;
  return (
    <>
      <DocHead assets={assets} kind={bloc.titre} subtitle={bloc.avoir && !bloc.avoir_detaille ? '' : SUBTITLES[data.family]} />
      <table className="meta">
        <tbody>
          <tr>
            <td>
              <span className="label">{bloc.libelle_numero}</span>
              <span className="value">{v('document.numero')}</span>
            </td>
            <td>
              <span className="label">Date d’émission</span>
              <span className="value">{v('document.date')}</span>
            </td>
            {v('document.facture_corrigee') && (
              <td>
                <span className="label">{bloc.avoir_detaille ? 'Facture d’origine' : 'Facture corrigée'}</span>
                <span className="value">n° {v('document.facture_corrigee')}</span>
              </td>
            )}
            {bloc.devis && (
              <td>
                <span className="label">Valable jusqu’au</span>
                <span className="value">{v('document.echeance')}</span>
              </td>
            )}
          </tr>
        </tbody>
      </table>
      <div className="parties">
        <div className="party">
          <h3>{bloc.emetteur}</h3>
          <div className="name">{v('cabinet.nom')}</div>
          Cabinet de recouvrement amiable
          <br />
          {v('cabinet.adresse')}
          <br />
          {v('cabinet.telephone')}
          {v('cabinet.email') && <> · {v('cabinet.email')}</>}
          <br />
          SIREN {v('cabinet.siren')}
          <br />
          TVA intracommunautaire {v('cabinet.tva')}
          {identity && (
            <>
              <br />
              {identity}
            </>
          )}
        </div>
        <div className="party">
          <h3>{bloc.destinataire}</h3>
          <div className="name">{v('client.nom')}</div>
          {bloc.adresse.map((line, index) => (
            <Fragment key={index}>
              {line}
              <br />
            </Fragment>
          ))}
          {v('client.siren') && (
            <>
              SIREN {v('client.siren')}
              <br />
            </>
          )}
          {v('client.tva') && <>TVA intracommunautaire {v('client.tva')}</>}
        </div>
      </div>
    </>
  );
}

/** A contract written from the convention of the cabinet, not from another template of the firm. */
const isConvention = (data: BillingData) => data.family === 'CONTRACT' && /^convention/iu.test(data.values['document.objet'] ?? '');

/** The head of the models of 29/12/2026: the kind, the band of the references, then who issues and who receives. */
function ModelHead({ data, model, assets }: { data: BillingData; model: { forme: string; rcs: string }; assets: CharteAssets }): ReactElement {
  const v = (code: string) => data.values[code] ?? '';
  const { bloc } = data;
  const contract = data.family === 'CONTRACT';
  const convention = isConvention(data);
  const digits = (text: string) => text.replace(/\D/gu, '');
  const lines = (items: readonly string[]) => items.filter(Boolean).map((line, index) => <div key={index}>{line}</div>);
  return (
    <>
      <DocHead
        assets={assets}
        kind={convention ? 'Convention' : bloc.titre}
        subtitle={convention ? 'De recouvrement amiable de créances' : SUBTITLES[data.family]}
      />
      <Band
        items={[
          [contract ? 'Référence' : bloc.libelle_numero, v('document.numero')],
          [data.family === 'INVOICE' ? 'Date d’émission' : 'Date', v('document.date')],
          ['Facture d’origine', v('document.facture_corrigee') && `n° ${v('document.facture_corrigee')}`],
          ['Période de la prestation', v('document.periode')],
          [bloc.devis ? 'Valable jusqu’au' : 'Date d’échéance', v('document.echeance')],
        ]}
      />
      {contract && (
        <p className="between">
          <b>Entre les soussignés :</b>
        </p>
      )}
      <div className="parties">
        <div className="party">
          <h3>{contract ? 'Le mandataire' : bloc.emetteur}</h3>
          <div className="name">{v('cabinet.nom')}</div>
          {lines([
            v('cabinet.adresse'),
            [model.forme, model.rcs.replace(/(?<=\d) (?=\d)/gu, '\u00a0')].filter(Boolean).join(' · '),
            digits(v('cabinet.siren')) && digits(model.rcs).includes(digits(v('cabinet.siren'))) ? '' : `SIREN ${v('cabinet.siren')}`,
            `N° TVA : ${v('cabinet.tva')}`,
            [v('cabinet.email'), v('cabinet.telephone')].filter(Boolean).join(' · '),
          ])}
        </div>
        <div className="party">
          <h3>{contract ? 'Le créancier' : bloc.destinataire}</h3>
          <div className="name">{v('client.nom')}</div>
          {lines([
            ...bloc.adresse,
            v('client.siren') && `SIREN : ${v('client.siren')}`,
            v('client.tva') && `N° TVA : ${v('client.tva')}`,
            v('client.contact') && (contract ? `Représenté par ${v('client.contact')}` : `Contact : ${v('client.contact')}`),
          ])}
        </div>
      </div>
      {contract && <p className="between">Il a été convenu ce qui suit.</p>}
    </>
  );
}

function BillingHead({ data, assets }: { data: BillingData; assets: CharteAssets }): ReactElement {
  const model = data.bloc.modele;
  return model ? <ModelHead data={data} model={model} assets={assets} /> : <FormerHead data={data} assets={assets} />;
}

/** The nature of the operation, told in a box above the lines by the models, among the terms before. */
const NATURE = 'Catégorie de l’opération : ';

/** The terms of a document one by one, as the lists of the models: a sentence each. */
const sentences = (text: string) => text.split(/(?<=\.) (?=\p{Lu})/u).filter((sentence) => sentence && !sentence.startsWith(NATURE));

/** What a line is, with its precision under it when it has one. */
function Designation({ line }: { line: BillingLine }): ReactElement {
  return (
    <td>
      {line.designation}
      {line.detail && (
        <>
          <br />
          <small>{line.detail}</small>
        </>
      )}
    </td>
  );
}

/**
 * The lines of the document: the quantity, the unit price, the rate and the total before tax of each, as the cabinet's
 * models (26/12/2026); the amounts alone for a document issued before.
 */
function LinesTable({ lines, rate }: { lines: readonly BillingLine[]; rate: string }): ReactElement {
  if (lines.length > 0 && lines.every((line) => line.quantite && line.prix_unitaire))
    return (
      <table className="lines">
        <thead>
          <tr>
            <th>Désignation</th>
            <th className="num">Qté</th>
            <th className="num">PU HT</th>
            <th className="num">TVA</th>
            <th className="num">Total HT</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line, index) => (
            <tr key={index}>
              <Designation line={line} />
              <td className="num">{line.quantite}</td>
              <td className="num">{line.prix_unitaire}</td>
              <td className="num">{rate}</td>
              <td className="num">{line.montant_ht}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  return (
    <table className="lines">
      <thead>
        <tr>
          <th>Désignation</th>
          <th className="num">Montant HT</th>
          <th className="num">TVA</th>
          <th className="num">Montant TTC</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((line, index) => (
          <tr key={index}>
            <Designation line={line} />
            <td className="num">{line.montant_ht}</td>
            <td className="num">{line.tva}</td>
            <td className="num">{line.montant_ttc}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Totals({ data, grand }: { data: BillingData; grand: string }): ReactElement {
  const v = (code: string) => data.values[code] ?? '';
  return (
    <div className="totals">
      <table>
        <tbody>
          <tr>
            <td>Total HT</td>
            <td>{v('document.total_ht')}</td>
          </tr>
          <tr>
            <td>TVA {v('document.taux_tva')}</td>
            <td>{v('document.tva')}</td>
          </tr>
        </tbody>
      </table>
      <div className="grand">
        <span>{grand}</span>
        <span>{v('document.total_ttc')}</span>
      </div>
    </div>
  );
}

/**
 * Mentions d'une facture, d'un avoir ou d'un devis (bloc imposé, 13/12/2026), avec les mots validés de « Facturation » :
 * facture : « Règlement », l'échéance d'une facture saisie à la main et son règlement, puis les conditions ; avoir : son
 * motif et sa suite ; devis : « Conditions », sa validité et le bon pour accord. Aucun compte n'est imprimé (question 311).
 * Un contrat n'a pas de mentions de règlement.
 */
function BillingMentions({ bloc }: { bloc: BillingBlocks }): ReactElement {
  if (bloc.modele && (bloc.facture || bloc.devis))
    return (
      <>
        <h2>{bloc.facture ? 'Règlement' : 'Conditions'}</h2>
        <ul>
          {[...(bloc.facture ? bloc.notes : []), ...sentences(bloc.conditions)].map((term, index) => (
            <li key={index}>{term}</li>
          ))}
        </ul>
      </>
    );
  return (
    <>
      {bloc.facture && (
        <>
          <h2>Règlement</h2>
          <div className="box">
            {bloc.notes.map((note, index) => (
              <p key={index}>{note}</p>
            ))}
            <p>{bloc.conditions}</p>
          </div>
        </>
      )}
      {bloc.suite && (
        <>
          <h2>Règlement</h2>
          <p>{bloc.suite}</p>
        </>
      )}
      {bloc.avoir && bloc.notes.length > 0 && (
        <div className="box">
          {bloc.notes.map((note, index) => (
            <p key={index}>{note}</p>
          ))}
        </div>
      )}
      {bloc.devis && (
        <>
          <h2>Conditions</h2>
          <p>{bloc.conditions}</p>
        </>
      )}
    </>
  );
}

/** The two slots of the signatures, signed on paper (question 299). */
function Signatures({ data, client }: { data: BillingData; client: string }): ReactElement {
  const v = (code: string) => data.values[code] ?? '';
  return (
    <div className="sign">
      <div className="slot">
        <p className="label">Pour {v('cabinet.nom')}</p>
        <p className="label">Date et signature</p>
        <div className="free" />
      </div>
      <div className="slot">
        <p className="label">{client}</p>
        {v('client.contact') && <p>{v('client.contact')}</p>}
        <p className="label">Date et signature</p>
        <div className="free" />
      </div>
    </div>
  );
}

/** A zone on one line (a title): its paragraphs joined. */
const oneLine = (paragraphs: readonly string[] | undefined) => (paragraphs ?? []).join(' ');

/** The box of the object of a quote or a contract: « Objet : … », then its other paragraphs. */
function ObjectBox({ paragraphs }: { paragraphs: readonly string[] }): ReactElement {
  const [first = '', ...rest] = paragraphs;
  return (
    <div className="box">
      <p>
        <b>Objet</b> : <Lines text={first} />
      </p>
      <Paragraphs paragraphs={rest} />
    </div>
  );
}

function Content({ data }: { data: BillingData }): ReactElement {
  const { zones, values } = data;
  if (data.family === 'CONTRACT')
    return (
      <>
        <ObjectBox paragraphs={zones.objet ?? []} />
        <div className="articles">
          {CONTRACT_ARTICLES.map((article) => (
            <Fragment key={article.name}>
              <h3>{article.title}</h3>
              <Paragraphs paragraphs={zones[article.name] ?? []} />
            </Fragment>
          ))}
        </div>
        <div className="signed-clause">
          <Paragraphs paragraphs={zones.mandat ?? []} />
          <Signatures data={data} client="Pour le créancier" />
        </div>
      </>
    );
  if (data.family === 'QUOTE')
    return (
      <>
        <ObjectBox paragraphs={zones.objet ?? []} />
        <Paragraphs paragraphs={zones.introduction ?? []} />
        <h2>{oneLine(zones.detail)}</h2>
        <LinesTable lines={data.lines} rate={data.values['document.taux_tva'] ?? ''} />
        <Totals data={data} grand="Total TTC" />
        <BillingMentions bloc={data.bloc} />
        <Paragraphs paragraphs={zones.mention ?? []} />
        <Signatures data={data} client="Bon pour accord, pour le client" />
      </>
    );
  // The words around the lines, in a template of the firm (24/12/2026): a credit note printed with the template of the
  // invoice it corrects does not repeat those of the invoice.
  const credit = data.bloc.avoir;
  const commission = values['document.periode'] ? (zones.commission ?? []) : [];
  return (
    <>
      {/* The sentence of a commission, for the period it covers: none for an invoice typed by hand, nor a credit note. */}
      {(commission.length > 0 || (data.bloc.modele && data.bloc.facture)) && (
        <div className="box">
          <Paragraphs paragraphs={commission} />
          {data.bloc.modele && <p>Nature de l’opération : prestation de services</p>}
        </div>
      )}
      {data.bloc.avoir_detaille && (
        <div className="box">
          {data.bloc.motif && <p>{data.bloc.motif}</p>}
          <p>Nature de l’opération : prestation de services</p>
        </div>
      )}
      <Paragraphs paragraphs={(credit ? zones.introduction_avoir : zones.introduction) ?? []} />
      <h2>{oneLine(zones.detail)}</h2>
      <LinesTable lines={data.lines} rate={data.values['document.taux_tva'] ?? ''} />
      <Totals data={data} grand={values['document.facture_corrigee'] ? 'Total de l’avoir TTC' : 'Net à payer TTC'} />
      <BillingMentions bloc={data.bloc} />
      <Paragraphs paragraphs={(credit ? zones.mention_avoir : zones.mention) ?? []} />
    </>
  );
}

/**
 * Invoice, credit note, quote or contract of the firm (13/12/2026; formerly `billing/page.hbs` and its blocks, 15/12/2026),
 * laid out as the cabinet's models of documents (06/12/2026): the header, the words of the version of its template it kept,
 * the lines, the totals and the mentions, the answer of the client noted on a quote or a contract; the legal form and
 * the RCS of the firm are in its frame. No account is printed for the payment (question 311), no electronic signature (question 299). Pages after the first
 * are numbered by the PDF engine.
 */
export function BillingPage({ data, assets }: { data: BillingData; assets: CharteAssets }): ReactElement {
  const { bloc, values } = data;
  const v = (code: string) => withoutMarks(values[code] ?? '');
  const page = bloc.modele
    ? modelPage(
        firmIdentity({
          name: v('cabinet.nom'),
          // Already in the frame of the firm: never said twice (models of 30/12/2026).
          address: '',
          phone: '',
          siren: v('cabinet.siren'),
          legalForm: bloc.modele.forme,
          rcs: bloc.modele.rcs,
        }),
      )
    : NUMBERED_PAGES;
  return (
    <html lang="fr">
      <head>
        <meta charSet="utf-8" />
        <title>{withoutMarks(`${bloc.titre} n° ${bloc.numero}`)}</title>
        <Charte assets={assets} />
        <style dangerouslySetInnerHTML={{ __html: `${page}${CSS}` }} />
      </head>
      <body>
        <BillingHead data={data} assets={assets} />
        <Content data={data} />
        {bloc.decisions.length > 0 && (
          <div className="box">
            {bloc.decisions.map((decision, index) => (
              <p key={index}>{decision}</p>
            ))}
          </div>
        )}
      </body>
    </html>
  );
}
