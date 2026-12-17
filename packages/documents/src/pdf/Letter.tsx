import { withoutMarks } from '@legarec/contracts/templateRender';
import { Fragment, type ReactElement, type ReactNode } from 'react';
import { Charte, type CharteAssets } from './Charte';

/** An invoice of the claim, as the table « Détail de la créance » prints it: every value already written. */
export interface ClaimInvoice {
  numero: string;
  date: string;
  echeance: string;
  montant: string;
}

/**
 * What a letter or an e-mail of the recovery prints (15/12/2026, end of Handlebars): the words of the firm, its zones filled
 * (`subject`, `paragraphs`), and what Legarec lays out around them: the header, the claim invoice by invoice, the payment,
 * the law. `values` holds the merge fields as written (`cabinet.nom`, `creance.principal`) and the values of the firm the
 * blocks read besides (`cabinet.ville`, `cabinet.titulaire`, `cabinet.banque`, `cabinet.bic`, `cabinet.ordre_cheques`,
 * `cabinet.adresse_cheques`).
 */
export interface RecoveryData {
  values: Readonly<Record<string, string>>;
  /** The object, filled, on one line. */
  subject: string;
  /** The body, filled, paragraph by paragraph: a single line break stays inside a paragraph. */
  paragraphs: readonly string[];
  /** « Courrier simple », « Lettre recommandée avec accusé de réception », « E-mail ». */
  mode: string;
  /** The lines of the address of the debtor, as the post reads them. */
  address: readonly string[];
  invoices: readonly ClaimInvoice[];
  /** The transfer QR code (07/12/2026), drawn by the API in SVG: a letter only, never an e-mail nor a preview. */
  qr?: string;
  /** What opens the space of the debtor, for an establishment the register knows (question 112): the original alone. */
  access?: { siren: string; code: string } | null;
}
export interface LetterData extends RecoveryData {
  /** The reference of the case, printed on each page after the first. */
  reference: string;
  /** The image of the signature of the Directeur signataire (questions 308 and 378), a data URL; none: the service alone. */
  signature?: string;
}

/** Only an image the API gave, as a data URL of a PNG or a JPEG: nothing else is ever drawn in place of the signature. */
const SIGNATURE = /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+$/u;
/** Only the drawing of `qrCodeSvg`: an SVG of paths and nothing else, which can neither run nor fetch anything. */
const QR = /^<svg viewBox="[0-9 ]+" shape-rendering="crispEdges">(?:<path (?:fill|stroke)="#[0-9a-f]{6}" d="[0-9A-Za-z .-]+"\/>)+<\/svg>$/u;
const safeQr = (svg: string | undefined) => (svg && QR.test(svg) ? svg : '');

/** Lines of a text, a line break between two (`<br>`). */
export function Lines({ text }: { text: string }): ReactElement {
  const lines = text.split('\n');
  return (
    <>
      {lines.map((line, index) => (
        <Fragment key={index}>
          {index > 0 && <br />}
          {line}
        </Fragment>
      ))}
    </>
  );
}

/** The paragraphs of a zone, each in its `<p>`. */
export function Paragraphs({ paragraphs }: { paragraphs: readonly string[] }): ReactElement {
  return (
    <>
      {paragraphs.map((paragraph, index) => (
        <p key={index}>
          <Lines text={paragraph} />
        </p>
      ))}
    </>
  );
}

/**
 * En-tête d'un courrier, mis en page comme les modèles du cabinet (06/12/2026, question 210) : à gauche le cabinet et les
 * références du dossier, à droite le mode d'envoi et le destinataire tel que la Poste le lit ; puis le lieu et la date, et
 * l'objet. Le logo est posé par la page du courrier : ce bloc, que citent aussi les e-mails, n'en a pas.
 */
function LetterHead({ data }: { data: RecoveryData }): ReactElement {
  const v = (code: string) => data.values[code] ?? '';
  return (
    <>
      <div className="letter-head">
        <div className="sender">
          <strong>{v('cabinet.nom')}</strong>, cabinet de recouvrement amiable
          <br />
          {v('cabinet.adresse')}
          <br />
          <b>Votre créancier</b> : {v('creancier.nom')}
          <br />
          <b>N/Réf.</b> : {v('dossier.reference')}
          <br />
          {v('dossier.gestionnaire') && (
            <>
              <b>Affaire suivie par</b> : {v('dossier.gestionnaire')}
              <br />
            </>
          )}
          <b>Contact</b> : {v('cabinet.telephone')}
          {v('cabinet.email') && <>, {v('cabinet.email')}</>}
          <br />
          SIREN {v('cabinet.siren')}
        </div>
        <div>
          <p className="mode">{data.mode}</p>
          <p className="recipient">
            <strong>{v('debiteur.raison_sociale')}</strong>
            <br />
            {v('debiteur.contact') && (
              <>
                {v('debiteur.contact')}
                <br />
              </>
            )}
            {data.address.map((line, index) => (
              <Fragment key={index}>
                {line}
                <br />
              </Fragment>
            ))}
          </p>
        </div>
      </div>
      <p className="place">
        {v('cabinet.ville') ? <>{v('cabinet.ville')}, le</> : 'Le'} {v('date.jour')}
      </p>
      <p className="subject">
        <span>Objet :</span> {data.subject}
      </p>
    </>
  );
}

/**
 * Signature d'un courrier (modèles du cabinet, 06/12/2026) : le service. Avec l'image de la signature du Directeur
 * signataire déposée dans Paramètres › Cabinet (questions 308 et 378), l'image sous « Pour le cabinet … » ; sans elle, le
 * rendu d'avant. Posée devant les mentions dans les courriers seulement : les e-mails citent les mentions sans elle.
 */
function Signature({ firm, image }: { firm: string; image: string | undefined }): ReactElement {
  return (
    <div className="signature">
      <p className="for">Pour le cabinet {firm},</p>
      {image && SIGNATURE.test(image) && <img className="signed" src={image} alt="Signature" />}
      <p className="who">Service recouvrement</p>
    </div>
  );
}

/**
 * Mentions d'un courrier de recouvrement (article R. 124-4 du CPCE), avec les mots validés pour les e-mails : le cabinet et le
 * créancier, le détail de la créance (facture par facture, puis principal, intérêts et indemnités), les modalités de paiement
 * et la citation de l'article L. 111-8 du CPCE. Mises en page comme les modèles du cabinet (06/12/2026) : un tableau, un
 * encadré de paiement, un cadre légal ; virement et chèque seulement. BIC et banque seulement s'ils sont saisis dans
 * Paramètres › Cabinet. Le QR code de virement (07/12/2026) dans les courriers seulement : compte dédié, montant demandé,
 * référence du dossier, jamais le code d'accès. Le code d'accès seulement pour un établissement connu du registre
 * (question 112) : la copie gardée au dossier n'en a jamais (question 118).
 */
function RecoveryMentions({ data }: { data: RecoveryData }): ReactElement {
  const v = (code: string) => data.values[code] ?? '';
  const qr = safeQr(data.qr);
  return (
    <div className="mentions">
      <p className="sent">
        Courrier adressé par {v('cabinet.nom')}, {v('cabinet.adresse')}, SIREN {v('cabinet.siren')}, pour le compte de {v('creancier.nom')}
        {v('creancier.adresse') && <>, {v('creancier.adresse')}</>}
        {v('creancier.siren') && <>, SIREN {v('creancier.siren')}</>}. Dossier n° {v('dossier.reference')}.
      </p>
      <table className="lines claim">
        <caption>Détail de la créance</caption>
        <thead>
          <tr>
            <th>N° de facture</th>
            <th>Date d’émission</th>
            <th>Date d’échéance</th>
            <th className="num">Reste dû</th>
          </tr>
        </thead>
        <tbody>
          {data.invoices.map((invoice, index) => (
            <tr key={index}>
              <td>{invoice.numero}</td>
              <td>{invoice.date}</td>
              <td>{invoice.echeance}</td>
              <td className="num">{invoice.montant}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={3}>Principal</td>
            <td className="num">{v('creance.principal')}</td>
          </tr>
          <tr>
            <td colSpan={3}>Intérêts</td>
            <td className="num">{v('creance.interets')}</td>
          </tr>
          <tr>
            <td colSpan={3}>Indemnités forfaitaires et accessoires</td>
            <td className="num">{v('creance.indemnites')}</td>
          </tr>
        </tfoot>
      </table>
      <div className="box payment">
        {qr && <div className="qr" role="img" aria-label="QR code de virement" dangerouslySetInnerHTML={{ __html: qr }} />}
        <p>
          <b>Par virement</b> sur le compte dédié {v('paiement.iban')} (titulaire {v('cabinet.titulaire')}
          {v('cabinet.banque') && <>, {v('cabinet.banque')}</>}
          {v('cabinet.bic') && <>, BIC {v('cabinet.bic')}</>}), en indiquant la référence {v('dossier.reference')}.
        </p>
        {qr && (
          <p>
            Ou scannez le code ci-contre avec l&apos;application de votre banque : bénéficiaire, IBAN, montant et référence sont déjà remplis. Vérifiez-les
            avant de valider.
          </p>
        )}
        <p>
          <b>Par chèque</b> à l&apos;ordre de {v('cabinet.ordre_cheques')}, adressé à {v('cabinet.adresse_cheques')}.
        </p>
        <p>Modalités en ligne : {v('paiement.lien')}.</p>
        {data.access && (
          <p>
            Consultez votre dossier sur {v('paiement.lien')} en vous identifiant avec votre SIREN et votre code de paiement : SIREN {data.access.siren} · Code de
            paiement {data.access.code}.
          </p>
        )}
      </div>
      <div className="frame law">
        <p>
          Rappel légal (article L111-8 du Code des procédures civiles d&apos;exécution) : « Les frais de recouvrement entrepris sans titre exécutoire restent à
          la charge du créancier, sauf s&apos;ils concernent un acte dont l&apos;accomplissement est prescrit par la loi au créancier. Toute clause contraire est
          réputée non écrite, sauf disposition législative contraire. Cependant, le créancier peut demander au juge de l&apos;exécution de mettre à la charge du
          débiteur de mauvaise foi tout ou partie des frais directement causés par l&apos;acte de recouvrement. »
        </p>
      </div>
    </div>
  );
}

/** The words of the firm between the header and the mentions. */
function Body({ data, signature, children }: { data: RecoveryData; signature: boolean; children?: ReactNode }): ReactElement {
  return (
    <>
      <LetterHead data={data} />
      <Paragraphs paragraphs={data.paragraphs} />
      {children}
      {signature && <Signature firm={data.values['cabinet.nom'] ?? ''} image={(data as LetterData).signature} />}
      <RecoveryMentions data={data} />
    </>
  );
}

/*
  Page of a letter, laid out as the cabinet's models of documents (06/12/2026): the logo of the kit high on the first page;
  from the second on, a small logo, the reference of the case and the number of the page, drawn by the PDF engine.
*/
const letterCss = (logo: string, reference: string) => `
  @page {
    size: A4;
    margin: 30mm 18mm 18mm;
    @top-left { content: ''; width: 42mm; height: 13.4mm; margin-top: 11mm; background: url('${logo}') left center / contain no-repeat; }
    @top-right { content: 'Réf. ${reference} (suite)'; margin-top: 11mm; font-family: 'Poppins', Arial, sans-serif; font-weight: 500; font-size: 8pt; color: #5D7087; vertical-align: middle; }
    @bottom-right { content: counter(page) ' / ' counter(pages); font-family: 'Poppins', Arial, sans-serif; font-weight: 500; font-size: 7.5pt; color: #5D7087; }
  }
  @page :first {
    margin-top: 13mm;
    margin-bottom: 12mm;
    @top-left { content: none; }
    @top-right { content: none; }
    @bottom-right { content: none; }
  }
  /* Tighter than a report, as the models: a usual letter, its mentions included, holds on one page. */
  body { font-size: 9pt; line-height: 1.5; }
  p { margin: 0 0 2mm; }
  .letter-logo { width: 63mm; margin-bottom: 6mm; }
  /* The header: the firm and the references of the case on the left, the recipient as the post reads it on the right. */
  .letter-head { display: grid; grid-template-columns: 84mm 82mm; column-gap: 8mm; }
  .sender { font-size: 8.3pt; line-height: 1.6; color: var(--muted); }
  .sender b, .sender strong { color: var(--navy); }
  .mode { margin: 0 0 1.6mm; font-weight: 500; font-size: 8pt; line-height: 1.3; color: var(--slate); text-align: left; }
  .recipient { margin: 0; font-size: 10pt; line-height: 1.42; text-align: left; }
  .place { margin: 4mm 0 0 92mm; }
  .subject { margin: 4mm 0 0; font-weight: 700; font-size: 12pt; line-height: 1.25; color: var(--navy); break-after: avoid; }
  .subject span { font-weight: 500; color: var(--slate); }
  .subject::after { content: ''; display: block; width: 11.6mm; height: 1.1mm; margin: 2.4mm 0 3.6mm; border-radius: 0.55mm; background: var(--gold); }
  /* The mentions, opened by the signature: the claim, the payment, the law. */
  .signature { margin: 1mm 0 3mm 92mm; break-inside: avoid; }
  .signature p { margin: 0; }
  .signature .for { font-size: 8.6pt; color: var(--slate); }
  .signature .who { margin-top: 5mm; font-weight: 700; font-size: 11pt; color: var(--navy); }
  /* The image of the signature of the Directeur signataire (question 308), when the firm put one: then the service under it. */
  .signature .signed { display: block; max-width: 45mm; max-height: 18mm; margin-top: 2mm; }
  .signature .signed + .who { margin-top: 1mm; }
  .mentions { font-size: 8pt; line-height: 1.45; }
  .mentions .sent { margin-bottom: 1.6mm; color: var(--muted); }
  .mentions .claim caption { font-size: 9pt; }
  .mentions .claim th { padding: 1.2mm 2mm; }
  .mentions .claim td { padding: 0.9mm 2mm; }
  .mentions .box { margin: 2.4mm 0; padding: 2mm 3.6mm; }
  /* The transfer QR code (07/12/2026), beside the payment details. */
  .mentions .payment .qr { float: right; width: 24mm; height: 24mm; margin: 0 0 1mm 3mm; }
  .mentions .payment .qr svg { display: block; width: 100%; height: 100%; }
  .mentions .payment::after { content: ''; display: block; clear: both; }
  .mentions .frame { font-size: 7.4pt; text-align: justify; }
`;

/**
 * A letter of Paramètres › Modèles as it leaves (formerly `letter.hbs` and the blocks `letter/*.hbs`, 15/12/2026): the page
 * of the charte with the logo of the kit, the header, the words of the firm, the signature, then the mentions. The style is
 * written here, never taken from data; the reference of the case printed in it keeps letters, digits and dashes only.
 */
export function Letter({ data, assets }: { data: LetterData; assets: CharteAssets }): ReactElement {
  const reference = data.reference.replace(/[^\w-]/gu, '');
  return (
    <html lang="fr">
      <head>
        <meta charSet="utf-8" />
        <title>{withoutMarks(data.subject)}</title>
        <Charte assets={assets} />
        <style dangerouslySetInnerHTML={{ __html: letterCss(assets.logo, reference) }} />
      </head>
      <body>
        <img className="logo letter-logo" src={assets.logo} alt="Logo du cabinet" />
        <Body data={data} signature />
      </body>
    </html>
  );
}

/**
 * An e-mail of the recovery (`rappel`, `relance-email-1` to `-3`, and those the firm adds) as it is sent: the header and
 * the mentions of a letter around the words of the firm, without the signature nor the page of a PDF.
 */
export function RecoveryEmail({ data }: { data: RecoveryData }): ReactElement {
  return (
    <html lang="fr">
      <body>
        <Body data={data} signature={false} />
      </body>
    </html>
  );
}
