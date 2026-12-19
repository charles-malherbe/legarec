import { fill, paragraphsOf, type Zones } from '@legarec/contracts';
import { SMS_STOP_NOTICE } from '@legarec/contracts/templateCatalogue';
import { markedValues, marksToHtml } from '@legarec/contracts/templateRender';
import { MSO_HEAD } from './emails/firm/components/layout';
import { TemplateEmail } from './emails/template-email';
import { renderPage } from './page';
import { BillingPage, type BillingBlocks, type BillingFamily, type BillingLine } from './pdf/BillingPage';
import type { CharteAssets } from './pdf/Charte';
import { addressFits, Letter, type ClaimInvoice, type LetterPlan, type LetterSettlement } from './pdf/Letter';

/**
 * The templates of Paramètres › Modèles as they leave (15/12/2026, end of Handlebars): their zones filled by `fill`, then
 * laid out by the components of this package. One path for the preview of the espace, its simulation, the PDF of the
 * preview, the test sent to oneself and what leaves. `missing` lists the fields without a value: a sending refuses them,
 * a preview shows them empty. `highlight` marks each value with its field (« Repérer les champs »).
 */
export type Values = Readonly<Record<string, string>>;

/** The zones filled, each as its paragraphs, and the fields without a value. */
export function filledZones(zones: Zones, values: Values): { paragraphs: Record<string, string[]>; missing: string[] } {
  const missing = new Set<string>();
  const paragraphs: Record<string, string[]> = {};
  for (const [name, text] of Object.entries(zones)) {
    // Filled paragraph by paragraph: a value that holds a blank line (an address) stays in its paragraph.
    paragraphs[name] = paragraphsOf(text).map((paragraph) => {
      const filled = fill(paragraph, values);
      for (const code of filled.missing) missing.add(code);
      return filled.text;
    });
  }
  return { paragraphs, missing: [...missing] };
}

/** A subject on one line: no header is ever injected through it. */
const oneLine = (text: string) =>
  text
    .replace(/[\r\n]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();

export interface RecoveryFacts {
  kind: 'LETTER' | 'EMAIL';
  zones: Zones;
  values: Values;
  mode: string;
  address: readonly string[];
  invoices: readonly ClaimInvoice[];
  /** A letter: the reference printed on each page after the first, the QR code, the access code, the signature. */
  reference?: string;
  qr?: string;
  access?: { siren: string; code: string } | null;
  signature?: string;
  /** A letter: its kind in the top right corner (« Mise en demeure »), the name of its template. */
  title?: string;
  /** A letter: the plan it proposes, or what a settled case has received (19/12/2026). */
  plan?: LetterPlan;
  settlement?: LetterSettlement;
  /** An e-mail: the address of the logo in what is sent; the logo of the charte itself in a preview. */
  logo?: string;
}

/**
 * A letter in the page of its PDF, an e-mail as it is sent: its subject, its page, and the fields without a value; for a
 * letter, `fits` says whether its mode of sending and its address hold in the window of the envelope (17/12/2026): one that
 * does not never leaves.
 */
export function renderRecovery(
  facts: RecoveryFacts,
  assets: CharteAssets,
  highlight = false,
): { subject: string; html: string; missing: string[]; fits: boolean } {
  const values = highlight ? markedValues(facts.values) : facts.values;
  const subject = fill(facts.zones.objet ?? '', facts.values);
  const body = filledZones({ corps: facts.zones.corps ?? '' }, values);
  const data = {
    values,
    subject: oneLine(fill(facts.zones.objet ?? '', values).text),
    paragraphs: body.paragraphs.corps ?? [],
    mode: facts.mode,
    address: facts.address,
    invoices: facts.invoices,
  };
  const page = renderPage(
    facts.kind === 'EMAIL' ? (
      <TemplateEmail data={data} logo={facts.logo ?? assets.logo} />
    ) : (
      <Letter
        data={{
          ...data,
          reference: facts.reference ?? '',
          ...(facts.qr ? { qr: facts.qr } : {}),
          ...(facts.access ? { access: facts.access } : {}),
          ...(facts.signature ? { signature: facts.signature } : {}),
          ...(facts.title ? { kind: facts.title } : {}),
          ...(facts.plan ? { plan: facts.plan } : {}),
          ...(facts.settlement ? { settlement: facts.settlement } : {}),
        }}
        assets={assets}
      />
    ),
  );
  // The style of Outlook for Windows, as the firm's `renderToEmail` adds it to every e-mail.
  const html = facts.kind === 'EMAIL' ? page.replace('</head>', `${MSO_HEAD}</head>`) : page;
  return {
    subject: oneLine(subject.text),
    html: highlight ? marksToHtml(html) : html,
    missing: [...new Set([...subject.missing, ...body.missing])],
    fits: facts.kind === 'EMAIL' || addressFits({ ...data, values: facts.values }),
  };
}

export interface BillingFacts {
  family: BillingFamily;
  zones: Zones;
  values: Values;
  lines: readonly BillingLine[];
  bloc: BillingBlocks;
}

/** The page of an invoice, a credit note, a quote or a contract, and the fields its zones name without a value. */
export function renderBilling(facts: BillingFacts, assets: CharteAssets, highlight = false): { html: string; missing: string[] } {
  const values = highlight ? markedValues(facts.values) : facts.values;
  const { paragraphs, missing } = filledZones(facts.zones, values);
  const html = renderPage(<BillingPage data={{ family: facts.family, values, zones: paragraphs, lines: facts.lines, bloc: facts.bloc }} assets={assets} />);
  return { html: highlight ? marksToHtml(html) : html, missing };
}

/**
 * The text of a template of SMS for these values: its text filled, then the mention « STOP : répondez STOP », spaces as
 * one, as a text message reads.
 */
export function smsText(zones: Zones, values: Values, highlight = false): { text: string; missing: string[] } {
  const filled = fill(zones.texte ?? '', highlight ? markedValues(values) : values);
  return { text: `${filled.text} ${SMS_STOP_NOTICE}`.replace(/\s+/gu, ' ').trim(), missing: filled.missing };
}
