import { sirenText } from '@legarec/contracts';
import type { ReactElement, ReactNode } from 'react';
import { Charte, type CharteAssets } from './Charte';

/** The firm as the foot of a document prints it on each page (Paramètres › Cabinet). */
export interface FirmLine {
  name: string;
  address: string;
  phone: string;
  /** The e-mail of the recovery (26/12/2026); none, the line stops at the phone. */
  email?: string;
  siren: string;
  /** Its legal form with its capital, and its RCS (29/12/2026), once typed. */
  legalForm?: string;
  rcs?: string;
}

/**
 * A4, its margins (charte of the models of the cabinet, 17/12/2026: 18 mm on the sides and at the bottom, 9 mm at the top of
 * the first page and 14 mm of the next ones), and the number of each page after the first (« 2 / 3 »).
 */
export const NUMBERED_PAGES = `
/* On screen (the previews of the espace), the margins the page has once printed. */
  @media screen { body { padding: 9mm 18mm 18mm; } }
  @page {
    size: A4;
    margin: 14mm 18mm 18mm;
    @bottom-right { content: counter(page) ' / ' counter(pages); font-family: 'Poppins', Arial, sans-serif; font-weight: 500; font-size: 7.5pt; color: #5D7087; }
  }
  @page :first {
    margin-top: 9mm;
    @bottom-right { content: none; }
  }`;

/**
 * A page of a PDF at the charte: its title, the charte, then its own style (written here, never taken from data), and its
 * body.
 */
export function PdfPage({ title, assets, css, children }: { title: string; assets: CharteAssets; css: string; children: ReactNode }): ReactElement {
  return (
    <html lang="fr">
      <head>
        <meta charSet="utf-8" />
        <title>{title}</title>
        <Charte assets={assets} />
        <style dangerouslySetInnerHTML={{ __html: css }} />
      </head>
      <body>{children}</body>
    </html>
  );
}

/** The head of a document: the logo of the kit, then its kind and what it is on the right. */
export function DocHead({ assets, kind, subtitle }: { assets: CharteAssets; kind: ReactNode; subtitle?: ReactNode }): ReactElement {
  return (
    <header className="doc-head">
      <img className="logo" src={assets.logo} alt="Logo du cabinet" />
      <h1 className="kind">
        {kind}
        {subtitle && <small>{subtitle}</small>}
      </h1>
    </header>
  );
}

/** The public site of the firm, as the foot of its documents says it (models of 30/12/2026). */
const SITE = 'www.legarec.fr';

/**
 * The identity of the firm on one line: its name, its legal form, its RCS, its SIREN unless the RCS already says it, its
 * address, its phone, then its site; a payment plan ends with the e-mail to answer to (models of 30/12/2026).
 */
export function firmIdentity(firm: FirmLine, end: 'site' | 'email' = 'site'): string {
  const digits = (text: string) => text.replace(/\D/gu, '');
  const siren = firm.siren && !(firm.rcs && digits(firm.siren) && digits(firm.rcs).includes(digits(firm.siren))) ? `SIREN ${sirenText(firm.siren)}` : '';
  return [firm.name, firm.legalForm, firm.rcs, siren, firm.address, firm.phone, end === 'site' ? SITE : firm.email].filter(Boolean).join(' · ');
}

/**
 * A text of the firm inside a string of the CSS: every sign that could close it is escaped. The brackets stay as they are:
 * a value still between brackets is found by the API, which refuses the PDF.
 */
export const cssText = (text: string) => text.replace(/[^\p{L}\p{N} .,·[\]-]/gu, (char) => `\\${char.codePointAt(0)!.toString(16)} `);

/** The margins, the place of the logo (18 mm from the left, 9 mm from the top, 50 mm wide, as on a letter) and the foot. */
const page = (identity: string) => `
  @media screen { body { padding: 9mm 18mm 20mm; } }
  @page {
    size: A4;
    margin: 14mm 18mm 20mm;
    @bottom-left { content: '${cssText(identity)}'; font: 7pt/1.3 'Poppins', Arial, sans-serif; color: #5D7087; }
    @bottom-right { content: 'Page ' counter(page) ' / ' counter(pages); font: 7pt/1.3 'Poppins', Arial, sans-serif; color: #5D7087; white-space: nowrap; }
  }
  @page :first { margin-top: 9mm; }
  /* A kind over two lines never moves the logo. */
  .doc-head { align-items: flex-start; }
  .kind { display: flex; flex-direction: column; justify-content: center; min-height: 15.9mm; }
`;

/** The page of the models of 29/12/2026: the kind in 24 pt, roomier lines. */
export const modelPage = (identity: string) => `${page(identity)}
  .kind { font-size: 24pt; }
  .lines:not(.dense) td { padding-top: 1.8mm; padding-bottom: 1.8mm; }
  .grand { margin-top: 0; }
`;

/**
 * A document the application writes by a button (receipt, RIB, plans, statements, file of a creditor, report), laid out as
 * the cabinet's models of 29/12/2026: its head, its body, and the firm at the foot of each page.
 */
export function FirmDocument({
  title,
  identity,
  kind,
  subtitle,
  assets,
  css = '',
  letterLike = false,
  children,
}: {
  title: string;
  /** The line at the foot of the pages (`firmIdentity`). */
  identity: string;
  kind: string;
  subtitle: string;
  assets: CharteAssets;
  css?: string;
  /** The payment plans keep the sizes of the letters they go with (models of 29/12/2026). */
  letterLike?: boolean;
  children: ReactNode;
}): ReactElement {
  return (
    <PdfPage
      title={title}
      assets={assets}
      css={`
        ${letterLike ? page(identity) : modelPage(identity)}${css}
      `}
    >
      <DocHead assets={assets} kind={kind} subtitle={subtitle} />
      {children}
    </PdfPage>
  );
}

/** The band of references under the head: a label and its value each, those without a value left out. */
export function Band({ items }: { items: readonly (readonly [label: string, value: string])[] }): ReactElement {
  return (
    <table className="meta">
      <tbody>
        <tr>
          {items
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <td key={label}>
                <span className="label">{label}</span>
                <span className="value">{value}</span>
              </td>
            ))}
        </tr>
      </tbody>
    </table>
  );
}

/** A party of a document: its name, then its address and its SIREN once known (30/12/2026). */
export interface DocumentParty {
  name: string;
  address?: string;
  siren?: string;
}

function PartyIdentity({ party }: { party: string | DocumentParty }): ReactElement {
  const { name, address, siren } = typeof party === 'string' ? ({ name: party } as DocumentParty) : party;
  return (
    <>
      <div className="name">{name}</div>
      {address && <div>{address}</div>}
      {siren && <div>SIREN {siren}</div>}
    </>
  );
}

/** The creditor and the debtor of a case, side by side. */
export function CaseParties({
  creditor,
  debtor,
  titles = ['Créancier', 'Débiteur'],
}: {
  creditor: string | DocumentParty;
  debtor: string | DocumentParty;
  titles?: readonly [string, string];
}): ReactElement {
  return (
    <div className="parties">
      <div className="party">
        <h3>{titles[0]}</h3>
        <PartyIdentity party={creditor} />
      </div>
      <div className="party">
        <h3>{titles[1]}</h3>
        <PartyIdentity party={debtor} />
      </div>
    </div>
  );
}

/** The key figures of a period: the value first, then its label. */
export function KeyFigures({ items }: { items: readonly (readonly [value: string, label: string])[] }): ReactElement {
  return (
    <div className="key-figures">
      {items.map(([value, label]) => (
        <div className="figure" key={label}>
          <b>{value}</b>
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
}

/** The totals of a document on the right: its lines, then the total on marine. */
export function Totals({
  lines = [],
  label,
  total,
  wide = false,
}: {
  lines?: readonly (readonly [label: string, amount: string])[];
  label: string;
  total: string;
  wide?: boolean;
}): ReactElement {
  return (
    <div className={wide ? 'totals wide' : 'totals'}>
      {lines.length > 0 && (
        <table>
          <tbody>
            {lines.map(([name, amount]) => (
              <tr key={name}>
                <td>{name}</td>
                <td>{amount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="grand">
        <span>{label}</span>
        <span>{total}</span>
      </div>
    </div>
  );
}
