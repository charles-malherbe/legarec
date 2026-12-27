import { sirenText } from '@legarec/contracts';
import type { ReactElement, ReactNode } from 'react';
import { Charte, type CharteAssets } from './Charte';

/** The firm as a document without a model of its own prints it beside the logo (Paramètres › Cabinet). */
export interface FirmLine {
  name: string;
  address: string;
  phone: string;
  /** The e-mail of the recovery (26/12/2026); none, the line stops at the phone. */
  email?: string;
  siren: string;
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

/** The head of a document without a model of its own: the logo of the kit, and the firm beside it. */
export function IssuerHead({ firm, assets }: { firm: FirmLine; assets: CharteAssets }): ReactElement {
  const contact = [firm.address, firm.phone, firm.email].filter(Boolean).join(' · ');
  return (
    <header className="doc-head">
      <img className="logo" src={assets.logo} alt="Logo du cabinet" />
      <div className="issuer">
        <strong>{firm.name}</strong> · Cabinet de recouvrement amiable
        {contact && (
          <>
            <br />
            {contact}
          </>
        )}
        {firm.siren && (
          <>
            <br />
            SIREN {sirenText(firm.siren)}
          </>
        )}
      </div>
    </header>
  );
}

/**
 * The head of a document of the firm with a model of its own (invoice, quote, contract, report): the logo of the kit, then its
 * kind and what it is on the right. The address of the firm is printed once in a document (19/12/2026): under the logo
 * (`sender`, then `identity`, its legal form and its RCS) for a report, in the frame of the parties for the others.
 */
export function DocHead({
  assets,
  kind,
  subtitle,
  sender,
  identity,
}: {
  assets: CharteAssets;
  kind: ReactNode;
  subtitle?: ReactNode;
  sender?: string;
  identity?: string;
}): ReactElement {
  return (
    <header className="doc-head">
      <div>
        <img className="logo" src={assets.logo} alt="Logo du cabinet" />
        {sender && (
          <p className="return">
            {sender}
            {identity && (
              <>
                <br />
                {identity}
              </>
            )}
          </p>
        )}
      </div>
      <h1 className="kind">
        {kind}
        {subtitle && <small>{subtitle}</small>}
      </h1>
    </header>
  );
}

/** The title of a document and the gold rule under it. */
export function Title({ children }: { children: ReactNode }): ReactElement {
  return (
    <>
      <h1 className="title">{children}</h1>
      <div className="rule"></div>
    </>
  );
}
