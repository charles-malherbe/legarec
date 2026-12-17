import { sirenText } from '@legarec/contracts';
import type { ReactElement, ReactNode } from 'react';
import { Charte, type CharteAssets } from './Charte';

/** The firm as a document without a model of its own prints it beside the logo (Paramètres › Cabinet). */
export interface FirmLine {
  name: string;
  address: string;
  phone: string;
  siren: string;
}

/** A4, its margins, and the number of each page after the first (« 2 / 3 »). */
export const NUMBERED_PAGES = `
  @page {
    size: A4;
    margin: 16mm 16mm 20mm;
    @bottom-right { content: counter(page) ' / ' counter(pages); font-family: 'Poppins', Arial, sans-serif; font-weight: 500; font-size: 7.5pt; color: #5D7087; }
  }
  @page :first {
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
  return (
    <header className="doc-head">
      <img className="logo" src={assets.logo} alt="Logo du cabinet" />
      <div className="issuer">
        <strong>{firm.name}</strong> · Cabinet de recouvrement amiable
        <br />
        {firm.address} · {firm.phone}
        <br />
        SIREN {sirenText(firm.siren)}
      </div>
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
