import { withoutMarks } from '@legarec/contracts/templateRender';
import { Fragment, type ReactElement, type ReactNode } from 'react';
import { Charte, type CharteAssets } from './Charte';
import { ADDRESS_LINE_HEIGHT, addressSize, ENVELOPE, kindSize, RECIPIENT_BOX } from './window';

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
  /** The kind of the letter in the top right corner (« Mise en demeure »), as the models of the cabinet (17/12/2026). */
  kind?: string;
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
 * l'objet. Celui des e-mails : un courrier pose les mêmes blocs aux places de l'enveloppe à fenêtre (`FirstHead`, 17/12/2026).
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
function RecoveryMentions({ data, dense = false }: { data: RecoveryData; dense?: boolean }): ReactElement {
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
        {dense ? (
          // A dense letter: the three sums on one line, in the same order.
          <tfoot>
            <tr className="sums">
              <td>
                Principal <span className="num">{v('creance.principal')}</span>
              </td>
              <td>
                Intérêts <span className="num">{v('creance.interets')}</span>
              </td>
              <td colSpan={2}>
                Indemnités forfaitaires et accessoires <span className="num">{v('creance.indemnites')}</span>
              </td>
            </tr>
          </tfoot>
        ) : (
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
        )}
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
            Consultez votre dossier sur {v('paiement.lien')} en vous identifiant avec votre SIREN et votre code de paiement : SIREN {data.access.siren} · Code
            de paiement {data.access.code}.
          </p>
        )}
      </div>
      <div className="frame law">
        <p>
          Rappel légal (article L111-8 du Code des procédures civiles d&apos;exécution) : « Les frais de recouvrement entrepris sans titre exécutoire restent à
          la charge du créancier, sauf s&apos;ils concernent un acte dont l&apos;accomplissement est prescrit par la loi au créancier. Toute clause contraire
          est réputée non écrite, sauf disposition législative contraire. Cependant, le créancier peut demander au juge de l&apos;exécution de mettre à la
          charge du débiteur de mauvaise foi tout ou partie des frais directement causés par l&apos;acte de recouvrement. »
        </p>
      </div>
    </div>
  );
}

/**
 * The words of the firm between the header and the mentions. A dense letter (17/12/2026, as the compact layout of the
 * models) puts the signature beside the last paragraph, the closing formula, instead of under it.
 */
function Body({ data, signature, head, dense = false }: { data: RecoveryData; signature: boolean; head: ReactNode; dense?: boolean }): ReactElement {
  const sign = signature && <Signature firm={data.values['cabinet.nom'] ?? ''} image={(data as LetterData).signature} />;
  const beside = signature && dense && data.paragraphs.length > 1;
  return (
    <>
      {head}
      <Paragraphs paragraphs={beside ? data.paragraphs.slice(0, -1) : data.paragraphs} />
      {beside ? (
        <div className="closing">
          <Paragraphs paragraphs={data.paragraphs.slice(-1)} />
          {sign}
        </div>
      ) : (
        sign
      )}
      <RecoveryMentions data={data} dense={dense} />
    </>
  );
}

/** The lines of the address as the window shows them: the name in bold, the contact, then the lines of the post. */
function addressLines(data: RecoveryData): { text: string; bold?: boolean }[] {
  const contact = data.values['debiteur.contact'] ?? '';
  return [
    { text: data.values['debiteur.raison_sociale'] ?? '', bold: true },
    ...(contact ? [{ text: contact }] : []),
    ...data.address.map((text) => ({ text })),
  ];
}

/** Whether the mode of sending and the address of a letter hold in the recipient window: a letter that does not never leaves. */
export const addressFits = (data: RecoveryData): boolean => addressSize(data.mode, addressLines(data)) !== null;

/**
 * The size of the text of a letter (the models' 8.9 pt), smaller as the claim grows, so that a letter of up to 10 invoices
 * keeps on one page as the script of the models did (17/12/2026: no script in a PDF, the size is chosen here); a longer one
 * continues on the next pages.
 */
export function letterTextSize(data: RecoveryData): { size: number; dense: boolean } {
  const words = data.paragraphs.join(' ').length;
  const weight = data.invoices.length * 90 + words;
  if (weight <= 600) return { size: 8.9, dense: data.invoices.length > 5 };
  if (weight <= 1_100) return { size: 8.5, dense: true };
  return { size: 8.1, dense: true };
}

/**
 * The first page of a letter, at the fixed places of the window envelope (`ENVELOPE`, 17/12/2026): in the sender window
 * the logo of the kit and the return address, nothing else; in the recipient window the mode of sending and the address,
 * nothing else, their size chosen so that they hold; on the left the firm and the references of the case; under the
 * window the place and the day, then the subject. Fold marks inside the margin the post leaves unprinted, never in it.
 */
function FirstHead({ data, assets }: { data: LetterData; assets: CharteAssets }): ReactElement {
  const v = (code: string) => data.values[code] ?? '';
  const lines = addressLines(data);
  const size = addressSize(data.mode, lines) ?? 7.5;
  const kind = data.kind ? withoutMarks(data.kind) : '';
  return (
    <div className="first">
      <div className="sender-window">
        <img className="logo letter-logo" src={assets.logo} alt="Logo du cabinet" />
        <p className="return">
          {v('cabinet.nom')} · {v('cabinet.adresse')}
        </p>
      </div>
      {kind && (
        <div className="corner">
          <p className="kind" style={{ fontSize: `${kindSize(kind)}pt` }}>
            {kind}
          </p>
          <p className="sub">Recouvrement amiable</p>
        </div>
      )}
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
      <div className="window">
        <p className="mode">{data.mode}</p>
        <p className="recipient" style={{ fontSize: `${size}pt` }}>
          {lines.map((line, index) => (
            <Fragment key={index}>
              {index > 0 && <br />}
              {line.bold ? <strong>{line.text}</strong> : line.text}
            </Fragment>
          ))}
        </p>
      </div>
      <p className="place">
        {v('cabinet.ville') ? <>{v('cabinet.ville')}, le</> : 'Le'} {v('date.jour')}
      </p>
      <i className="fold" style={{ top: '99mm' }} />
      <i className="fold middle" style={{ top: '148.5mm' }} />
      <i className="fold" style={{ top: '198mm' }} />
    </div>
  );
}

/*
  Page of a letter, at the charte of the models of the cabinet (17/12/2026): 18 mm on the left and the right; on the first
  page the places of the window envelope, measured from the corner of the page (its margins are those of the body, the
  page has none on its sides nor at its top); from the second on, a small logo, the reference of the case and the number of
  the page, drawn by the PDF engine.
*/
const letterCss = (logo: string, reference: string, text: { size: number; dense: boolean }) => `
  @page {
    size: A4;
    margin: 30mm 0 18mm;
    @top-left { content: ''; width: 42mm; height: 13.4mm; margin: 11mm 0 0 18mm; background: url('${logo}') left center / contain no-repeat; }
    @top-right { content: 'Réf. ${reference} (suite)'; margin: 11mm 18mm 0 0; font-family: 'Poppins', Arial, sans-serif; font-weight: 500; font-size: 8pt; color: #5D7087; vertical-align: middle; }
    @bottom-right { content: counter(page) ' / ' counter(pages); margin-right: 18mm; font-family: 'Poppins', Arial, sans-serif; font-weight: 500; font-size: 7.5pt; color: #5D7087; }
  }
  @page :first {
    margin: 0 0 8mm;
    @top-left { content: none; }
    @top-right { content: none; }
    @bottom-right { content: none; }
  }
  body { padding: 0 18mm; font-size: ${text.size}pt; line-height: 1.5; }
  p { margin: 0 0 2mm; text-align: justify; hyphens: auto; }
  /* The first page: its blocks at the places of the envelope, from the corner of the page. */
  .first { position: relative; height: 88mm; margin: 0 -18mm; }
  .first > * { position: absolute; margin: 0; text-align: left; hyphens: manual; }
  .sender-window { left: ${ENVELOPE.sender.left}mm; top: 9mm; width: ${ENVELOPE.sender.width}mm; }
  .letter-logo { width: 50mm; }
  .return { margin: 1.4mm 0 0; font-weight: 500; font-size: 7pt; line-height: 1.25; color: var(--slate); text-align: left; }
  .corner { right: 18mm; top: 9mm; width: 100mm; height: 15.9mm; display: flex; flex-direction: column; justify-content: center; text-align: right; }
  .corner p { margin: 0; text-align: right; }
  .corner .kind { font-weight: 700; line-height: 1.1; letter-spacing: -0.02em; color: var(--navy); white-space: nowrap; }
  .corner .sub { margin-top: 1.4mm; font-size: 9pt; line-height: 1.35; color: var(--slate); }
  .sender { left: 18mm; top: 41mm; width: 84mm; font-size: 8.3pt; line-height: 1.6; color: var(--muted); }
  .sender b, .sender strong { color: var(--navy); }
  .window { left: ${RECIPIENT_BOX.left}mm; top: ${RECIPIENT_BOX.top}mm; width: ${RECIPIENT_BOX.width}mm; height: ${RECIPIENT_BOX.height}mm; }
  .window p { text-align: left; hyphens: manual; }
  .mode { margin: 0 0 1.6mm; font-weight: 500; font-size: 8pt; line-height: 1.3; color: var(--slate); white-space: nowrap; }
  .recipient { margin: 0; line-height: ${ADDRESS_LINE_HEIGHT}; overflow-wrap: anywhere; }
  .place { left: ${RECIPIENT_BOX.left}mm; top: 81mm; }
  .fold { left: 7mm; width: 5mm; height: 0.25mm; background: var(--slate); }
  .fold.middle { width: 8mm; }
  .subject { margin: 0; font-weight: 700; font-size: 12.5pt; line-height: 1.25; color: var(--navy); text-align: left; break-after: avoid; }
  .subject span { font-weight: 500; color: var(--slate); }
  .subject::after { content: ''; display: block; width: 9mm; height: 0.8mm; margin: 2.6mm 0 4mm; border-radius: 0.4mm; background: var(--gold); }
  /* A dense letter: the signature beside the closing formula. */
  .closing { display: flex; gap: 6mm; align-items: flex-start; margin-bottom: 2mm; break-inside: avoid; }
  .closing > p { flex: 1; margin: 0; }
  .closing .signature { flex: none; width: 82mm; margin: 0; }
  .closing .signature .who { margin-top: 2.4mm; }
  /* The mentions, opened by the signature: the claim, the payment, the law. */
  .signature { margin: 1mm 0 3mm 92mm; break-inside: avoid; }
  .signature p { margin: 0; text-align: left; }
  .signature .for { font-size: 8.6pt; color: var(--slate); }
  .signature .who { margin-top: 5mm; font-weight: 700; font-size: 11pt; color: var(--navy); }
  /* The image of the signature of the Directeur signataire (question 308), when the firm put one: then the service under it. */
  .signature .signed { display: block; max-width: 45mm; max-height: 12mm; margin-top: 0.8mm; }
  .signature .signed + .who { margin-top: 0.4mm; }
  .mentions { font-size: 0.9em; line-height: 1.45; }
  .mentions .sent { margin-bottom: 1.6mm; color: var(--muted); }
  .mentions .claim caption { font-size: 9pt; }
  .mentions .claim th { padding: ${text.dense ? '0.7mm' : '1.2mm'} 2mm; }
  .mentions .claim td { padding: ${text.dense ? '0.25mm' : '0.9mm'} 2mm; line-height: ${text.dense ? 1.3 : 1.45}; }
  .mentions .claim tfoot td { padding-top: 0.45mm; padding-bottom: 0.45mm; }
  .mentions .box { margin: 2.4mm 0; padding: 2mm 3.6mm; }
  /* The transfer QR code (07/12/2026), beside the payment details. */
  .mentions .payment .qr { float: right; width: ${text.dense ? 19 : 24}mm; height: ${text.dense ? 19 : 24}mm; margin: 0 0 1mm 3mm; }
  .mentions .payment .qr svg { display: block; width: 100%; height: 100%; }
  .mentions .payment::after { content: ''; display: block; clear: both; }
  .mentions .payment p { text-align: left; }
  .mentions .frame { font-size: 7.4pt; text-align: justify; }
  /* A dense letter: tighter spaces, so that a claim of up to 10 invoices keeps on one page. */
  ${text.dense ? 'p { margin-bottom: 1.3mm; } .mentions .box { margin: 1.6mm 0; } .mentions .box p { margin-bottom: 0.6mm; } .mentions .claim caption { margin-bottom: 1mm; } .subject::after { margin: 2mm 0 3mm; } .mentions .frame { font-size: 6.8pt; padding: 2mm 3.2mm; } .mentions .claim .sums td { padding-top: 1mm; font-weight: 500; } .mentions .claim .sums .num { margin-left: 1.6mm; font-weight: 700; color: var(--navy); }' : ''}
`;

/**
 * A letter of Paramètres › Modèles as it leaves (formerly `letter.hbs` and the blocks `letter/*.hbs`, 15/12/2026), at the
 * charte of the models of the cabinet (17/12/2026): the first page at the places of the window envelope, the subject, the
 * words of the firm, the signature, then the mentions. The style is written here, never taken from data; the reference of
 * the case printed in it keeps letters, digits and dashes only.
 */
export function Letter({ data, assets }: { data: LetterData; assets: CharteAssets }): ReactElement {
  const reference = data.reference.replace(/[^\w-]/gu, '');
  const text = letterTextSize(data);
  return (
    <html lang="fr">
      <head>
        <meta charSet="utf-8" />
        <title>{withoutMarks(data.subject)}</title>
        <Charte assets={assets} />
        <style dangerouslySetInnerHTML={{ __html: letterCss(assets.logo, reference, text) }} />
      </head>
      <body>
        <Body
          data={data}
          signature
          dense={text.dense}
          head={
            <>
              <FirstHead data={data} assets={assets} />
              <p className="subject">
                <span>Objet :</span> {data.subject}
              </p>
            </>
          }
        />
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
        <Body data={data} signature={false} head={<LetterHead data={data} />} />
      </body>
    </html>
  );
}
