import type { Zones } from '@legarec/contracts';
import { withoutMarks } from '@legarec/contracts/templateRender';
import { renderBilling, renderRecovery, smsText, type BillingFacts, type RecoveryFacts, type Values } from '@legarec/documents';
import { fileURLToPath } from 'node:url';
import { charteAssets, type CharteAssets } from '../../platform/pdf/charte';

/** From the sources, for the tests: a program gives its own folder (`templates/pdf`, beside `dist/` once built). */
export const PDF_TEMPLATES_DIR = fileURLToPath(new URL('../../../templates/pdf/', import.meta.url));

/** The longest text message the account sends (10 parts). */
export const SMS_MAX = 1600;

/**
 * The text of a template of SMS for these values (15/12/2026: its zone `texte` filled, then the mention « STOP : répondez
 * STOP », spaces as one, as a text message reads). A field the values do not give (the access code above all, never in an
 * SMS) leaves it unfinished: null, and nothing leaves; so does an empty or too long text. `highlight` keeps the markers of
 * « Repérer les champs », not counted in its length.
 */
export function renderSmsText(zones: Zones, values: Values, highlight = false): string | null {
  const { text, missing } = smsText(zones, values, highlight);
  if (missing.length > 0) return null;
  const length = withoutMarks(text).length;
  return length === 0 || length > SMS_MAX ? null : text;
}

/** What a letter or an e-mail of Paramètres › Modèles needs to be rendered as it leaves. */
export type DocumentFacts = RecoveryFacts;
export type { BillingFacts };

/**
 * One engine for the templates of Paramètres › Modèles (15/12/2026, end of Handlebars): the zones of the version filled with
 * `fill`, laid out by the React components of `@legarec/documents` (`Letter`, `RecoveryEmail`, `BillingPage`) with the logo
 * and the fonts of the charte, for the preview of the espace, the PDF of the preview, the test sent to oneself and what
 * leaves. Built once per process, from the folder `templates/pdf`.
 */
export class TemplateEngine {
  readonly assets: CharteAssets;

  constructor(readonly templates: string) {
    this.assets = charteAssets(templates);
  }

  /**
   * The subject on one line and the page: a letter in the layout of its PDF, an e-mail as it is sent; `missing`, the fields
   * its zones name without a value (a sending refuses them). `highlight` marks each value with its field.
   */
  document(facts: DocumentFacts, highlight = false): { subject: string; html: string; missing: string[]; fits: boolean } {
    return renderRecovery(facts, this.assets, highlight);
  }

  /** The page of an invoice, a credit note, a quote or a contract, and the fields its zones name without a value. */
  billing(facts: BillingFacts, highlight = false): { html: string; missing: string[] } {
    return renderBilling(facts, this.assets, highlight);
  }
}
