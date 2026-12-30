import { formatCents } from '@legarec/contracts';
import { withoutMarks } from '@legarec/contracts/templateRender';
import { Fragment, type ReactElement } from 'react';
import { Charte, type CharteAssets } from './Charte';
import { cssText } from './parts';
import { ADDRESS_LINE_HEIGHT, addressSize, ENVELOPE, kindSize, RECIPIENT_BOX } from './window';

/** An invoice of the claim, as the table « Détail de la créance » prints it: every value already written. */
export interface ClaimInvoice {
  numero: string;
  date: string;
  echeance: string;
  montant: string;
}

/** The plan a letter proposes, every value already written: its installments and what is left after each. */
export interface LetterPlan {
  total: string;
  installments: readonly { dueOn: string; amount: string; left: string }[];
  /** The QR code « Signer en ligne », drawn by the API: the page of the plan in the debtor's space, never a code in it. */
  qr?: string;
}

/**
 * « Votre dossier en ligne » (30/12/2026): the personal address of the case in the payment space and its QR code, drawn by
 * the API. The identifier is filled in there; the access code is only ever printed beside it.
 */
export interface LetterSpace {
  /** As it may be typed: « paiement.legarec.fr/k7m2x9q4tbcd », or the address of the space alone. */
  label: string;
  qr: string;
  /** What the link fills in; none when it is the address of the space alone. */
  filled: 'SIREN' | 'REFERENCE' | null;
  /** The original carries the code, this copy does not (question 118). */
  withheld?: boolean;
}

/** What a settled case has received, every value already written. */
export interface LetterSettlement {
  total: string;
  settledOn: string;
  payments: readonly { on: string; method: string; amount: string }[];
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
  space?: LetterSpace;
  /** « Proposition d'échéancier » (19/12/2026): its installments in place of the table of the claim, then how to sign it. */
  plan?: LetterPlan;
  /** « Attestation de solde » (19/12/2026): what was received; neither payment nor legal reminder, nothing is asked any more. */
  settlement?: LetterSettlement;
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
 * Signature d'un courrier (modèles du cabinet, 06/12/2026) : le service. Avec l'image de la signature du Directeur
 * signataire déposée dans Paramètres › Cabinet (questions 308 et 378), l'image sous « Pour le cabinet … » ; sans elle, le
 * rendu d'avant.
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

/** The means of payment in their box: transfer and cheque only, the transfer QR code beside them when there is one. */
function Payment({ data }: { data: LetterData }): ReactElement {
  const v = (code: string) => data.values[code] ?? '';
  const qr = safeQr(data.qr);
  return (
    <div className="box payment">
      {qr && <div className="qr" role="img" aria-label="QR code de virement" dangerouslySetInnerHTML={{ __html: qr }} />}
      <p>
        <b>Par virement</b> sur le compte dédié {v('paiement.iban')} (titulaire {v('cabinet.titulaire')}
        {v('cabinet.banque') && <>, {v('cabinet.banque')}</>}
        {v('cabinet.bic') && <>, BIC {v('cabinet.bic')}</>}), en indiquant la référence {v('dossier.reference')}.
      </p>
      {qr && (
        <p>
          Ou scannez le code ci-contre avec l&apos;application de votre banque : bénéficiaire, IBAN, {data.plan ? 'montant de la première échéance' : 'montant'}{' '}
          et référence sont déjà remplis. Vérifiez-les avant de valider.
        </p>
      )}
      <p>
        <b>Par chèque</b> à l&apos;ordre de {v('cabinet.ordre_cheques')}, adressé à {v('cabinet.adresse_cheques')}.
      </p>
      {!data.plan && !data.space && <p>Modalités en ligne : {v('paiement.lien')}.</p>}
    </div>
  );
}

/** Beyond, the signature stands beside « Votre dossier en ligne », so that the letter keeps on one page (up to 10 invoices). */
const MANY_INVOICES = 3;
const FILLED = { SIREN: 'votre SIREN est déjà rempli', REFERENCE: 'votre numéro de dossier est déjà rempli' };

/** « Votre dossier en ligne »: the personal link, its QR code, and the access code right beside them. */
function Space({ data, space }: { data: LetterData; space: LetterSpace }): ReactElement {
  const v = (code: string) => data.values[code] ?? '';
  const qr = safeQr(space.qr);
  return (
    <div className="box payment space">
      {qr && <div className="qr" role="img" aria-label="QR code : ouvrir votre dossier en ligne" dangerouslySetInnerHTML={{ __html: qr }} />}
      <div>
        <p>
          <b>Votre dossier en ligne</b> : scannez le code ci-contre ou ouvrez <b className="link">{space.label}</b>
          {space.filled && <> ; {FILLED[space.filled]}</>}.
        </p>
        {data.access ? (
          <p>
            Il ne vous reste qu&apos;à saisir votre code d&apos;accès : <b className="code">{data.access.code}</b>
          </p>
        ) : space.withheld ? (
          <p>Code d&apos;accès : imprimé sur l&apos;original seulement, jamais sur cette copie.</p>
        ) : (
          <p>Votre code d&apos;accès vous est donné par téléphone au {v('cabinet.telephone')}.</p>
        )}
      </div>
    </div>
  );
}

/**
 * The paragraphs 2 and 3 of the article L. 111-8, word for word (article R. 124-4; the firm's models of 29/12/2026, which
 * replace the words kept by question 468), at the foot of a letter that asks for a payment.
 */
function Law(): ReactElement {
  return (
    <div className="frame law">
      <p>
        Rappel légal (article L. 111-8 du code des procédures civiles d’exécution, alinéas 2 et 3) : « Les frais de recouvrement entrepris sans titre exécutoire
        restent à la charge du créancier, sauf s’ils concernent un acte dont l’accomplissement est prescrit par la loi au créancier. Toute stipulation contraire
        est réputée non écrite, sauf disposition législative contraire. » « Cependant, le créancier qui justifie du caractère nécessaire des démarches
        entreprises pour recouvrer sa créance peut demander au juge de l’exécution de laisser tout ou partie des frais ainsi exposés à la charge du débiteur de
        mauvaise foi. »
      </p>
    </div>
  );
}

/**
 * Mentions d'un courrier de recouvrement (article R. 124-4 du CPCE) : le détail de la créance (facture par facture, puis
 * principal, intérêts et indemnités), les modalités de paiement et la citation de l'article L. 111-8 du CPCE. Le cabinet, son
 * adresse et son activité sont sous le logo et au pied de chaque page, le créancier et son adresse à gauche (19/12/2026 : chaque
 * coordonnée une seule fois). Virement et chèque seulement. BIC et banque seulement s'ils sont saisis dans Paramètres › Cabinet.
 * Le QR code de virement (07/12/2026) : compte dédié, montant demandé, référence du dossier, jamais le code d'accès. Le code
 * d'accès seulement pour un établissement connu du registre (question 112) : la copie gardée au dossier n'en a jamais (118).
 */
function RecoveryMentions({ data, sign }: { data: LetterData; sign: ReactElement }): ReactElement {
  const v = (code: string) => data.values[code] ?? '';
  return (
    <div className="mentions">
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
      </table>
      <Payment data={data} />
      {data.space && data.invoices.length > MANY_INVOICES ? (
        <div className="beside">
          <Space data={data} space={data.space} />
          {sign}
        </div>
      ) : (
        <>
          {data.space && <Space data={data} space={data.space} />}
          {sign}
        </>
      )}
    </div>
  );
}

/** The key figures of a letter, in three cases (models of the cabinet, 19/12/2026). */
function Figures({ items }: { items: readonly (readonly [label: string, value: string])[] }): ReactElement {
  return (
    <div className="figures">
      {items.map(([label, value]) => (
        <div key={label}>
          <span>{label}</span>
          <b>{value}</b>
        </div>
      ))}
    </div>
  );
}

/** From this number of installments on, the table is laid out in two halves side by side, as the model. */
const TWO_HALVES = 7;
/** From this number of lines on, the figures above the table are left out, so that the letter keeps on one page. */
const LONG_TABLE = 6;

/** The installments, what is left after each, and their total; then the claim they settle, sum by sum (article R. 124-4). */
function Installments({ data, plan }: { data: LetterData; plan: LetterPlan }): ReactElement {
  const v = (code: string) => data.values[code] ?? '';
  const rows = plan.installments;
  const count = rows.length;
  const half = count >= TWO_HALVES ? Math.ceil(count / 2) : count;
  const halves = count >= TWO_HALVES ? [0, half] : [0];
  const first = rows[0];
  const last = rows[count - 1];
  const even = rows.every((row) => row.amount === first?.amount);
  return (
    <>
      {/* A long table says it all: the figures give their place to it, as the dense layout of the model. */}
      {half < LONG_TABLE && (
        <Figures
          items={[
            ['Montant total', plan.total],
            [count > 1 ? 'Échéances' : 'Échéance unique', even ? `${count} × ${first?.amount ?? ''}` : `${count} échéances`],
            ['Calendrier', count > 1 ? `du ${first?.dueOn ?? ''} au ${last?.dueOn ?? ''}` : `le ${first?.dueOn ?? ''}`],
          ]}
        />
      )}
      <table className={`lines schedule${halves.length > 1 ? ' halves' : ''}`}>
        <caption>Calendrier des échéances</caption>
        <thead>
          <tr>
            {halves.map((start) => (
              <Fragment key={start}>
                <th>N°</th>
                <th>Date</th>
                <th className="num">Montant</th>
                <th className="num">{halves.length > 1 ? 'Reste dû' : 'Reste dû après paiement'}</th>
              </Fragment>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: half }, (_, line) => (
            <tr key={line}>
              {halves.map((start) => {
                const row = rows[start + line];
                return row ? (
                  <Fragment key={start}>
                    <td>
                      {start + line + 1} / {count}
                    </td>
                    <td>{row.dueOn}</td>
                    <td className="num due">{row.amount}</td>
                    <td className="num">{row.left}</td>
                  </Fragment>
                ) : (
                  <td key={start} colSpan={4} />
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="claim-sums">
        Créance à ce jour : principal {v('creance.principal')}, intérêts {v('creance.interets')}, indemnités forfaitaires et accessoires{' '}
        {v('creance.indemnites')}.
      </p>
      <h2 className="section">Règlement de chaque échéance, à sa date</h2>
      <Payment data={data} />
    </>
  );
}

/**
 * How the debtor accepts the plan: in their space, by a code received by SMS or e-mail (question 449), never on paper nor on
 * a platform of signature; the QR code opens the page of the plan, where they identify themselves.
 */
function Acceptance({ data, plan }: { data: LetterData; plan: LetterPlan }): ReactElement {
  const v = (code: string) => data.values[code] ?? '';
  const qr = safeQr(plan.qr);
  return (
    <div className="acceptance">
      {qr && (
        <div className="scan">
          <div className="qr" role="img" aria-label="QR code : signer l’échéancier en ligne" dangerouslySetInnerHTML={{ __html: qr }} />
          <span>Signer en ligne</span>
        </div>
      )}
      <div>
        <p className="heading">Acceptation en ligne, avant le {v('date.limite')}</p>
        <p>
          Ouvrez {v('paiement.lien')}, identifiez-vous avec votre code d’accès, puis choisissez « Signer l’échéancier » : un code à usage unique vous est envoyé
          par SMS ou par e-mail. L’échéancier signé et son certificat de signature restent dans votre espace.
        </p>
      </div>
    </div>
  );
}

/** What a settled case has received, payment by payment. */
function Settlement({ settlement }: { settlement: LetterSettlement }): ReactElement {
  const { payments } = settlement;
  return (
    <>
      <Figures
        items={[
          ['Montant total réglé', settlement.total],
          ['Dossier soldé le', settlement.settledOn],
          ['Reste dû', formatCents(0, { decimals: 'always' })],
        ]}
      />
      <table className="lines schedule">
        <caption>Détail des règlements reçus</caption>
        <thead>
          <tr>
            <th>N°</th>
            <th>Date</th>
            <th>Mode</th>
            <th className="num">Montant</th>
          </tr>
        </thead>
        <tbody>
          {payments.map((payment, index) => (
            <tr key={index}>
              <td>
                {index + 1} / {payments.length}
              </td>
              <td>{payment.on}</td>
              <td>{payment.method}</td>
              <td className="num due">{payment.amount}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

/** A plan and a certificate print their tables after the greeting and the first paragraph of the text of the firm. */
const OPENING = 2;

/**
 * The words of the firm, then what Legarec lays out, in the order of the models of 29/12/2026: the claim, the payment, the
 * signature, which closes the letter, and the law after it. A plan is signed by the firm beside how to accept it online.
 */
function Body({ data }: { data: LetterData }): ReactElement {
  const { plan, settlement } = data;
  const sign = <Signature firm={data.values['cabinet.nom'] ?? ''} image={data.signature} />;
  const tables = plan ? <Installments data={data} plan={plan} /> : settlement ? <Settlement settlement={settlement} /> : null;
  const opening = tables ? data.paragraphs.slice(0, OPENING) : [];
  return (
    <>
      <Paragraphs paragraphs={opening} />
      {tables}
      <Paragraphs paragraphs={data.paragraphs.slice(opening.length)} />
      {plan ? (
        <div className="mentions">
          <div className="ending">
            <Acceptance data={data} plan={plan} />
            {sign}
          </div>
        </div>
      ) : settlement ? (
        sign
      ) : (
        <RecoveryMentions data={data} sign={sign} />
      )}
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
 * continues on the next pages. A plan and a certificate count their lines the same way: a plan of up to 12 installments, a
 * certificate of up to 12 payments hold on one page (measured by `letter-zones.test.ts`).
 */
export function letterTextSize(data: LetterData): { size: number; dense: boolean } {
  const words = data.paragraphs.join(' ').length;
  if (data.settlement) return { size: 8.9, dense: data.settlement.payments.length > 10 };
  if (data.plan) {
    const count = data.plan.installments.length;
    const lines = count >= TWO_HALVES ? Math.ceil(count / 2) : count;
    const weight = lines * 70 + words;
    return { size: weight <= 900 ? 8.5 : 8.1, dense: true };
  }
  const weight = data.invoices.length * 90 + words;
  if (weight <= 1_000 && data.invoices.length <= 3) return { size: 8.9, dense: false };
  if (weight <= 600) return { size: 8.9, dense: data.invoices.length > 5 };
  if (weight <= 1_100) return { size: 8.5, dense: true };
  return { size: 8.1, dense: true };
}

/**
 * The legal identity of the firm at the foot of each page (articles R. 123-237 and R. 123-238 of the Code de commerce): its
 * name, its legal form and its RCS once typed, its SIREN, what it does. Written in the style of the page: every character
 * that is not a letter, a digit, a space or plain punctuation is escaped.
 */
function identityLine(values: Readonly<Record<string, string>>): string {
  const v = (code: string) => withoutMarks(values[code] ?? '');
  const rcs = v('cabinet.rcs');
  const digits = (text: string) => text.replace(/\D/gu, '');
  const siren = v('cabinet.siren');
  const named = digits(siren) !== '' && digits(rcs).includes(digits(siren));
  return [
    [v('cabinet.nom'), v('cabinet.forme')].filter(Boolean).join(', '),
    rcs,
    named || !siren ? '' : `SIREN ${siren}`,
    'Cabinet de recouvrement amiable de créances',
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * The first page of a letter, at the fixed places of the window envelope (`ENVELOPE`, 17/12/2026): in the sender window
 * the logo of the kit and the return address, nothing else; in the recipient window the mode of sending and the address,
 * nothing else, their size chosen so that they hold; on the left the creditor and the references of the case (the firm is
 * named once, under its logo, 19/12/2026); under the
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
        <p className="return">{v('cabinet.adresse')}</p>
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
        <b>Votre créancier</b> : {v('creancier.nom')}
        <br />
        {v('creancier.adresse') && (
          <>
            <b>Adresse du créancier</b> : {v('creancier.adresse')}
            <br />
          </>
        )}
        {v('creancier.siren') && (
          <>
            <b>SIREN du créancier</b> : {v('creancier.siren')}
            <br />
          </>
        )}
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
  the page, drawn by the PDF engine. The legal identity of the firm is at the foot of every page (19/12/2026).
*/
const letterCss = (logo: string, reference: string, identity: string, text: { size: number; dense: boolean }) => `
  @page {
    size: A4;
    margin: 30mm 0 18mm;
    @top-left { content: ''; width: 42mm; height: 13.4mm; margin: 11mm 0 0 18mm; background: url('${logo}') left center / contain no-repeat; }
    @top-right { content: 'Réf. ${reference} (suite)'; margin: 11mm 18mm 0 0; font-family: 'Poppins', Arial, sans-serif; font-weight: 500; font-size: 8pt; color: #5D7087; vertical-align: middle; }
    @bottom-center { content: '${cssText(identity)}'; width: 150mm; font-family: 'Poppins', Arial, sans-serif; font-size: 6.5pt; line-height: 1.3; color: #5D7087; vertical-align: middle; text-align: center; }
    @bottom-right { content: counter(page) ' / ' counter(pages); margin-right: 18mm; font-family: 'Poppins', Arial, sans-serif; font-weight: 500; font-size: 7.5pt; color: #5D7087; }
  }
  @page :first {
    margin: 0 0 13mm;
    @bottom-center { vertical-align: top; padding-top: 1.4mm; }
    @top-left { content: none; }
    @top-right { content: none; }
    @bottom-right { content: none; }
  }
  body { padding: 0 18mm; font-size: ${text.size}pt; line-height: 1.5; }
  /* The law stands at the foot of a letter of one page, right above the identity of the firm; after the text on a longer one. */
  .sheet { display: flex; flex-direction: column; min-height: 283mm; }
  .sheet > .law { margin-top: auto; break-inside: avoid; }
  p { margin: 0 0 2mm; text-align: justify; hyphens: auto; }
  /* The first page: its blocks at the places of the envelope, from the corner of the page. */
  .first { position: relative; height: 88mm; margin: 0 -18mm; }
  .first > * { position: absolute; margin: 0; text-align: left; hyphens: manual; }
  .sender-window { left: ${ENVELOPE.sender.left}mm; top: 9mm; width: ${ENVELOPE.sender.width}mm; }
  .letter-logo { width: 50mm; }
  /* The return address reads as the third line of the logo: under the first letter of the name (30/12/2026). */
  .return { margin: -0.6mm 0 0 15.8mm; font-weight: 500; font-size: 7pt; line-height: 1.25; color: var(--navy); text-align: left; }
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
  .place { left: ${RECIPIENT_BOX.left}mm; top: 79.5mm; }
  .fold { left: 7mm; width: 5mm; height: 0.25mm; background: var(--slate); }
  .fold.middle { width: 8mm; }
  .subject { margin: 0; font-weight: 700; font-size: 12.5pt; line-height: 1.25; color: var(--navy); text-align: left; break-after: avoid; }
  .subject span { font-weight: 500; color: var(--slate); }
  .subject::after { content: ''; display: block; width: 9mm; height: 0.8mm; margin: 2.6mm 0 4mm; border-radius: 0.4mm; background: var(--gold); }
  /* The signature closes the letter: only the law comes after it. */
  .signature { margin: 1mm 0 ${text.dense ? '1.2mm' : '2mm'} 92mm; line-height: 1.3; break-inside: avoid; }
  .signature p { margin: 0; text-align: left; }
  .mentions .signature { break-after: avoid; }
  .signature .for { font-size: 8.6pt; color: var(--slate); }
  .signature .who { margin-top: ${text.dense ? '2.4mm' : '5mm'}; font-weight: 700; font-size: ${text.dense ? 10 : 11}pt; color: var(--navy); }
  /* The image of the signature of the Directeur signataire (question 308), when the firm put one: then the service under it. */
  .signature .signed { display: block; max-width: 45mm; max-height: ${text.dense ? '8.5mm' : '11mm'}; margin-top: 0.6mm; }
  .signature .signed + .who { margin-top: 0.4mm; }
  .mentions { font-size: 0.9em; line-height: 1.45; }
  .mentions .claim caption { font-size: 9pt; }
  .mentions .claim th { padding: ${text.dense ? '0.7mm' : '1.2mm'} 2mm; }
  .mentions .claim td { padding: ${text.dense ? '0.25mm' : '0.9mm'} 2mm; line-height: ${text.dense ? 1.3 : 1.45}; }
  .mentions .claim tfoot td { padding-top: 1mm; padding-bottom: 0.45mm; font-weight: 500; white-space: nowrap; }
  .mentions .claim .sums .num { margin-left: 1.6mm; font-weight: 700; color: var(--navy); }
  .payment { margin: 2.4mm 0; padding: 2mm 3.6mm; font-size: 0.9em; line-height: 1.45; }
  .mentions .payment { font-size: 1em; }
  /* The transfer QR code (07/12/2026), beside the payment details. */
  .payment .qr { float: right; width: 19mm; height: 19mm; margin: 0 0 1mm 3mm; }
  .payment .qr svg, .acceptance .qr svg { display: block; width: 100%; height: 100%; }
  /* The personal link of the case (30/12/2026): its QR code and the access code side by side. */
  .space { display: flex; gap: 3.6mm; align-items: center; break-inside: avoid; }
  .space .qr { float: none; flex: none; order: 2; width: 17mm; height: 17mm; margin: 0; }
  .space > div:last-child { flex: 1; }
  .space p { margin: 0.4mm 0; }
  .beside { display: flex; gap: 5mm; align-items: center; break-inside: avoid; }
  .mentions .beside .space { flex: 1; margin: 0; padding: 0.7mm 3.6mm; line-height: 1.35; }
  .beside .space .qr { width: 14.5mm; height: 14.5mm; }
  .beside .space p { margin: 0; }
  .beside .signature .signed { max-height: 6.5mm; margin-top: 0; }
  .beside .signature .who, .beside .signature .signed + .who { margin-top: 0.4mm; }
  .beside .signature { flex: none; width: 48mm; margin: 0; }
  .space .link { white-space: nowrap; }
  .space .code { font-size: 1.35em; letter-spacing: 0.18em; color: var(--navy); white-space: nowrap; }
  .payment::after { content: ''; display: block; clear: both; }
  /* Never a BIC, a reference nor a web address cut by a hyphen. */
  .payment p, .acceptance p { text-align: left; hyphens: manual; }
  /* A plan and a certificate (models of the cabinet, 19/12/2026): key figures, a table, how to sign. */
  .figures { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; margin: 1mm 0 2.4mm; break-inside: avoid; }
  .figures div { padding: ${text.dense ? '1.4mm 3mm' : '2.6mm 3.4mm'}; background: var(--panel); border-top: 0.6mm solid var(--gold); border-radius: 0 0 2mm 2mm; }
  .figures span { display: block; font-size: 0.82em; color: var(--slate); }
  .figures b { display: block; font-size: 1.15em; line-height: 1.3; color: var(--navy); white-space: nowrap; }
  .schedule { margin: 1.2mm 0 ${text.dense ? '1.6mm' : '4mm'}; font-size: 0.95em; }
  .schedule th { padding: ${text.dense ? '0.7mm' : '1.4mm'} 2mm; }
  .schedule td { padding: ${text.dense ? '0.45mm' : '1.3mm'} 2mm; line-height: 1.4; }
  .schedule td:first-child { white-space: nowrap; }
  .schedule .due { font-weight: 700; color: var(--navy); }
  .schedule.halves th:nth-child(5), .schedule.halves td:nth-child(5) { border-left: 0.26mm solid var(--frame); padding-left: 3mm; }
  .claim-sums { font-size: 0.86em; color: var(--muted); text-align: left; }
  .section { margin: 2mm 0 1mm; font-size: 9.5pt; }
  .section::after { display: none; }
  .ending { display: flex; gap: 6mm; align-items: flex-start; margin: 1.6mm 0; padding-top: 2mm; border-top: 0.26mm dashed var(--slate); break-inside: avoid; }
  .ending .signature { flex: none; width: 48mm; margin: 0; }
  .acceptance { flex: 1; display: flex; gap: 4mm; align-items: flex-start; }
  .acceptance > div:last-child { flex: 1; }
  .acceptance .heading { margin-bottom: 1mm; font-weight: 700; color: var(--navy); }
  .acceptance p { margin: 0; text-align: left; }
  .acceptance .scan { order: 2; width: 19mm; text-align: center; }
  .acceptance .qr { width: 19mm; height: 19mm; }
  .acceptance .scan span { display: block; font-weight: 500; font-size: 6.5pt; line-height: 1.3; color: var(--navy); white-space: nowrap; }
  .law { padding: ${text.dense ? '1.2mm' : '2mm'} 3.2mm; font-size: 6.8pt; line-height: ${text.dense ? 1.35 : 1.45}; text-align: justify; }
  /* A dense letter: tighter spaces, so that a claim of up to 10 invoices keeps on one page. */
  ${text.dense ? 'p { margin-bottom: 1.3mm; } .payment { margin: 1.6mm 0; } .payment p { margin-bottom: 0.6mm; } .mentions .claim caption { margin-bottom: 1mm; } .subject::after { margin: 2mm 0 3mm; }' : ''}
`;

/**
 * A letter of Paramètres › Modèles as it leaves (formerly `letter.hbs` and the blocks `letter/*.hbs`, 15/12/2026), at the
 * charte of the models of the cabinet (17/12/2026): the first page at the places of the window envelope, the subject, the
 * words of the firm, the claim, the payment, the signature, then the law (29/12/2026). The style is written here, never taken from data; the reference of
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
        <style dangerouslySetInnerHTML={{ __html: letterCss(assets.logo, reference, identityLine(data.values), text) }} />
      </head>
      <body>
        <div className="sheet">
          <div>
            <FirstHead data={data} assets={assets} />
            <p className="subject">
              <span>Objet :</span> {data.subject}
            </p>
            <Body data={data} />
          </div>
          {!data.settlement && <Law />}
        </div>
      </body>
    </html>
  );
}
