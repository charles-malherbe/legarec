import type { ReactElement } from 'react';

/** The logo of the media kit and the fonts of the charte, inside the page as data URLs: the PDF engine fetches nothing. */
export interface CharteAssets {
  logo: string;
  poppins400: string;
  poppins500: string;
  poppins700: string;
  roboto700: string;
}

/**
 * Charte des documents, reprise des modèles du cabinet (06/12/2026) : Roboto Bold pour les titres, les noms des parties et les
 * chiffres clés (modèles du 29/12/2026), Poppins 400, 500 et 700 pour le reste, marine pour les titres et les
 * chiffres, ardoise pour les légendes, or seulement pour les filets, jamais pour un texte. Common to every PDF; each page
 * declares its own `@page` and what is its own. Formerly the partial `charte.hbs` (15/12/2026, end of Handlebars).
 */
export const charteCss = (assets: CharteAssets) => `
  @font-face { font-family: 'Poppins'; font-weight: 400; font-style: normal; src: url('${assets.poppins400}') format('woff2'); }
  @font-face { font-family: 'Poppins'; font-weight: 500; font-style: normal; src: url('${assets.poppins500}') format('woff2'); }
  @font-face { font-family: 'Poppins'; font-weight: 700; font-style: normal; src: url('${assets.poppins700}') format('woff'); }
  @font-face { font-family: 'Roboto'; font-weight: 700; font-style: normal; src: url('${assets.roboto700}') format('woff'); }
  :root { --navy: #002B74; --ink: #16233B; --muted: #33435E; --slate: #5D7087; --gold: #FCBE03; --line: #E3E9F1; --panel: #F6F8FB; --head: #EEF2F8; --frame: #D5DCE8; }
  /* Exact positions of the glyphs, as the models ask: without it, small bold text prints with uneven spacing. */
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; text-rendering: geometricPrecision; }
  html, body { margin: 0; padding: 0; }
  body { font-family: 'Poppins', Arial, Helvetica, sans-serif; font-weight: 400; font-size: 9pt; line-height: 1.5; color: var(--ink); }
  h1, h2, h3, .subject, .party .name, .figure b, .signature .who { font-family: 'Roboto', Arial, Helvetica, sans-serif; }
  h1, h2, h3 { margin: 0; font-weight: 700; line-height: 1.2; letter-spacing: -0.01em; color: var(--navy); }
  b, strong { font-weight: 700; }
  p { margin: 0 0 2.5mm; }
  ul, ol { margin: 0 0 2.5mm; padding-left: 5mm; }
  li { margin-bottom: 1mm; }
  table { width: 100%; border-collapse: collapse; }
  caption { caption-side: top; margin: 0 0 1.6mm; text-align: left; font-weight: 700; font-size: 9.5pt; color: var(--navy); }
  .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .logo { display: block; height: auto; }
  .rule { width: 11.6mm; height: 1.1mm; border-radius: 0.55mm; background: var(--gold); }
  /* Head of a document (charte of the models of the cabinet, 17/12/2026): the logo of the kit, 50 mm wide, and the return
     address under it on the left, as in the sender window of a letter; its kind and what it is on the right. */
  /* The logo keeps its place whatever the title: a title on two lines goes on under it (29/12/2026). */
  .doc-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10mm; margin-bottom: 4mm; }
  .doc-head .logo { flex: none; width: 50mm; }
  .doc-head .kind { display: flex; flex-direction: column; justify-content: center; min-height: 15.9mm; }
  .doc-head .return { margin: 1.4mm 0 0; font-weight: 500; font-size: 7pt; line-height: 1.25; color: var(--slate); white-space: nowrap; }
  .kind { margin: 0; text-align: right; font-weight: 700; font-size: 22pt; line-height: 1.1; letter-spacing: -0.02em; color: var(--navy); }
  .kind small { display: block; margin-top: 1.4mm; font-family: 'Poppins', Arial, Helvetica, sans-serif; font-weight: 400; font-size: 9pt; line-height: 1.35; letter-spacing: 0; color: var(--slate); }
  .meta { margin: 0 0 4mm; border-top: 0.26mm solid var(--line); border-bottom: 0.26mm solid var(--line); font-size: 9pt; }
  .meta td { padding: 1.9mm 4mm 1.9mm 0; vertical-align: top; }
  .label { display: block; margin-bottom: 0.4mm; font-weight: 500; font-size: 7.5pt; line-height: 1.3; color: var(--slate); }
  .meta .value { display: block; font-weight: 500; }
  .parties { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; margin: 1mm 0 4mm; }
  .party { padding: 2.6mm 4.5mm; border: 0.26mm solid var(--line); border-radius: 2.5mm; font-size: 9pt; line-height: 1.4; break-inside: avoid; }
  .party h3 { margin: 0 0 1.4mm; font-family: 'Poppins', Arial, Helvetica, sans-serif; font-weight: 500; font-size: 7.5pt; line-height: 1.3; letter-spacing: 0; color: var(--slate); }
  .party .name { margin-bottom: 0.6mm; font-weight: 700; font-size: 11pt; line-height: 1.3; color: var(--navy); }
  h2 { margin: 3.6mm 0 2mm; font-size: 12.5pt; line-height: 1.25; break-after: avoid; }
  h2::after { content: ''; display: block; width: 9mm; height: 0.8mm; margin-top: 1.5mm; border-radius: 0.4mm; background: var(--gold); }
  /* Tables of lines: a pale head, a thin rule under each line, never a line cut by a page. */
  .lines th { padding: 2mm 2.6mm; background: var(--head); font-weight: 500; font-size: 7.5pt; line-height: 1.3; color: var(--slate); text-align: left; vertical-align: bottom; }
  .lines td { padding: 1.5mm 2.6mm; border-bottom: 0.26mm solid var(--line); vertical-align: top; }
  .lines tr { break-inside: avoid; }
  .lines .num { text-align: right; }
  .lines tfoot td { border-bottom: 0; }
  /* The head of a line of a table (« IBAN »). */
  .lines tbody th { padding: 1.6mm 2.6mm; background: none; border-bottom: 0.26mm solid var(--line); font-weight: 400; font-size: inherit; line-height: inherit; color: inherit; vertical-align: top; }
  .totals { width: 74mm; margin: 3mm 0 0 auto; font-size: 9.5pt; break-inside: avoid; }
  .totals td { padding: 1.3mm 2.6mm; }
  .totals td:last-child { text-align: right; white-space: nowrap; }
  .grand { display: flex; justify-content: space-between; gap: 4mm; margin-top: 0.8mm; padding: 2mm 2.6mm; background: var(--navy); color: #FFFFFF; font-weight: 700; font-size: 10.5pt; white-space: nowrap; }
  /* A title keeps its gold rule and what follows; the last line of a table is never alone on a page. */
  h2 { break-inside: avoid; break-after: avoid; }
  .lines thead { break-after: avoid; }
  .lines tbody tr:last-child:not(:first-child) { break-before: avoid; }
  /* The total of long labels (balance of a case, net remitted), and the line that closes a table of figures. */
  .totals.wide { width: 124mm; }
  .lines .sum td { border-top: 0.35mm solid var(--navy); border-bottom: 0; font-weight: 700; color: var(--navy); }
  .lines tr.sum { break-before: avoid; }
  /* Tables of many columns. */
  .lines.dense { font-size: 8pt; line-height: 1.4; }
  .lines.dense th { padding: 1.6mm; }
  .lines.dense td { padding: 1.2mm 1.6mm; }
  /* Key figures: the value first, its label, then a precision. */
  .key-figures { display: grid; grid-template-columns: repeat(auto-fit, minmax(40mm, 1fr)); gap: 3mm; margin: 3mm 0 2mm; break-inside: avoid; }
  .figure { padding: 3mm 2.6mm; background: var(--panel); border: 0.26mm solid var(--line); border-radius: 2.5mm; text-align: center; break-inside: avoid; }
  .figure b { display: block; font-size: 15pt; line-height: 1.2; color: var(--navy); white-space: nowrap; }
  .figure span { display: block; margin-top: 0.8mm; font-size: 7.6pt; line-height: 1.35; color: var(--slate); }
  .figure .change { font-weight: 700; color: var(--navy); }
  /* A sheet: a label and its value on each line, never cut by a page. */
  .sheet { break-inside: avoid; margin: 0 0 3mm; }
  .sheet td:first-child { width: 45mm; color: var(--slate); }
  /* What closes a document (box or totals) and its mention, never on two pages. */
  .together { break-inside: avoid; }
  .mention { margin: 5mm 0 0; }
  /* A box to read first (payment), a frame for the law. */
  .box { margin: 2.2mm 0; padding: 2.4mm 4.5mm; background: var(--panel); border-left: 1mm solid var(--gold); border-radius: 0 2mm 2mm 0; break-inside: avoid; }
  .box p { margin: 0 0 1mm; }
  .box p:last-child { margin-bottom: 0; }
  .box b, .box strong { color: var(--navy); }
  .frame { margin: 3mm 0 0; padding: 2.4mm 3.6mm; border: 0.26mm solid var(--frame); border-radius: 2mm; font-size: 7.8pt; line-height: 1.45; color: var(--muted); break-inside: avoid; }
  .frame p { margin: 0 0 1mm; }
  .frame p:last-child { margin-bottom: 0; }
  .frame b, .frame strong { color: var(--navy); }
  /* A slot to sign: its words at the top, then at least 24 mm left free for the signature and the stamp. */
  .sign { display: flex; gap: 8mm; margin-top: 4mm; break-inside: avoid; }
  .sign .slot { flex: 1; display: flex; flex-direction: column; padding: 3.5mm 4.5mm; border: 0.26mm solid var(--frame); border-radius: 2.5mm; }
  .sign .free { flex: 1; min-height: 24mm; }
  .small { font-size: 8pt; color: var(--slate); }
  .empty { color: var(--slate); }
  /* A reference of the firm (case, invoice) is never cut at the end of a line. */
  .ref { white-space: nowrap; }
`;

/** The style of the charte, in the head of a page. The CSS is written here, never taken from data. */
export function Charte({ assets }: { assets: CharteAssets }): ReactElement {
  return <style dangerouslySetInnerHTML={{ __html: charteCss(assets) }} />;
}
