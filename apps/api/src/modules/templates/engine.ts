import { markedData, marksToHtml } from '@legarec/contracts/templateRender';
import Handlebars from 'handlebars';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { letterBlocks, letterLayout } from '../../letters/layout';
import { charteAssets, charteEngine } from '../../platform/pdf/charte';
import { STOP_NOTICE } from '../sms/sms.controller';

/** From the sources, for the tests: a program gives its own folder (`templates/pdf`, beside `dist/` once built). */
export const PDF_TEMPLATES_DIR = fileURLToPath(new URL('../../../templates/pdf/', import.meta.url));

/** The longest text message the account sends (10 parts). */
export const SMS_MAX = 1600;
const MODES: Record<'LETTER' | 'EMAIL', string> = { LETTER: 'Courrier simple', EMAIL: 'E-mail' };
/** The body of a full page: the source of a letter is one, checked when it was imported (no script, nothing from elsewhere). */
const bodyOf = (html: string) => /<body[^>]*>([\s\S]*)<\/body>/iu.exec(html)?.[1] ?? html;
/** A header must stay on one line: no header can be injected through a subject. */
const oneLine = (value: string) => value.replace(/[\r\n]+/gu, ' ').trim();

/** The engine of the text messages: their block is the mention the account adds to each one. */
const texts = Handlebars.create();
texts.registerPartial('mention_sms', STOP_NOTICE);

/**
 * The text of a template of SMS for these values (13/12/2026: Handlebars, as the letters, so that a condition or a list reads
 * the same in the preview and in what leaves): the mention « STOP : répondez STOP » in place of its block, spaces as one, as
 * a text message reads. A field the values do not give (the access code above all, never in an SMS) leaves it unfinished:
 * null, and nothing leaves; so does an empty or too long text.
 */
export function renderSmsText(source: string, data: object, measured: (text: string) => string = (text) => text): string | null {
  let text: string;
  try {
    text = texts.compile(source, { strict: true, noEscape: true })(data).replace(/\s+/gu, ' ').trim();
  } catch {
    return null;
  }
  const length = measured(text).length;
  return length === 0 || length > SMS_MAX ? null : text;
}

/** What a letter or an e-mail of Paramètres › Modèles needs to be rendered as it leaves. */
export interface DocumentFacts {
  kind: 'LETTER' | 'EMAIL';
  /** Its source, the version in service or another, in Handlebars. */
  source: string;
  /** Its subject, in Handlebars too (`Relance – dossier {{dossier.reference}}`). */
  subject: string;
  data: Record<string, unknown>;
  /** The lines of the address printed on a letter. */
  address: string[];
  /** The reference of the case, printed on each page of a letter. */
  reference: string;
}

/** What the fixed blocks and the page of an invoice, a credit note, a quote or a contract read besides the merge fields. */
export interface BillingBlocks {
  titre: string;
  numero: string;
  libelle_numero: string;
  emetteur: string;
  destinataire: string;
  /** The lines of the address of the client. */
  adresse: string[];
  facture: boolean;
  avoir: boolean;
  devis: boolean;
  /** The due day and the settlement of an invoice, the reason and the follow-up of a credit note. */
  notes: string[];
  /** The terms of payment of an invoice, or those of a quote. */
  conditions: string;
  /** The answer of the client noted on a quote or a contract. */
  decisions: string[];
  /** The name, the legal form and the RCS of the firm, at the foot of the document. */
  identite: string;
}

/** What an invoice, a credit note, a quote or a contract needs to be printed: the version of its template, its fields, its blocks. */
export interface BillingFacts {
  source: string;
  data: Record<string, unknown>;
  bloc: BillingBlocks;
}

/**
 * One engine for the templates of Paramètres › Modèles (13/12/2026): the real Handlebars, with the blocks of a letter
 * (`letter.hbs`, the charte, the signature) and those an e-mail quotes, for the preview of the espace, the PDF of the preview,
 * the test sent to oneself. Built once per process, from the folder `templates/pdf`.
 */
export class TemplateEngine {
  private readonly letters: ReturnType<typeof letterLayout>;
  private readonly emails: typeof Handlebars;
  private readonly billings: typeof Handlebars;
  private readonly billingPage: (data: { content: string; bloc: BillingBlocks; brand: object }) => string;
  private readonly brand: ReturnType<typeof charteAssets>;

  constructor(readonly templates: string) {
    this.letters = letterLayout(templates);
    // An e-mail quotes the blocks without the signature of a letter.
    this.emails = letterBlocks(templates);
    // An invoice, a quote or a contract (13/12/2026): its own header and mentions, in the page of the charte.
    this.billings = charteEngine(templates);
    for (const name of ['en_tete', 'mentions_facture']) this.billings.registerPartial(name, readFileSync(join(templates, 'billing', `${name}.hbs`), 'utf8'));
    this.billingPage = this.billings.compile(readFileSync(join(templates, 'billing', 'page.hbs'), 'utf8'), { strict: true });
    this.brand = charteAssets(templates);
  }

  /**
   * The page of an invoice, a credit note, a quote or a contract (13/12/2026): the version of its template filled with its
   * fields, between its fixed header and mentions, in the page of the charte with the logo of the kit. `highlight` marks each
   * value filled in with its field (« Repérer les champs »); the blocks read their own values, never marked. Throws what the
   * template refuses.
   */
  billing({ source, data, bloc }: BillingFacts, highlight = false): string {
    const filled = this.billings.compile(source)({ ...(highlight ? markedData(data) : data), bloc, brand: this.brand });
    const html = this.billingPage({ content: bodyOf(filled), bloc, brand: this.brand });
    return highlight ? marksToHtml(html) : html;
  }

  /**
   * The subject on one line and the page: a letter in the layout of its PDF, an e-mail as it is sent. `highlight` marks each
   * value filled in with its field (« Repérer les champs »). Throws what the template refuses.
   */
  document({ kind, source, subject, data, address, reference }: DocumentFacts, highlight = false): { subject: string; html: string } {
    const engine = kind === 'EMAIL' ? this.emails : this.letters.engine;
    const objet = oneLine(engine.compile(subject, { noEscape: true })(data));
    const filled = engine.compile(source)({ ...(highlight ? markedData(data) : data), lettre: { objet, mode: MODES[kind], adresse: address } });
    const html = kind === 'EMAIL' ? filled : this.letters.page({ content: bodyOf(filled), lettre: { objet }, dossier: { reference } });
    return { subject: objet, html: highlight ? marksToHtml(html) : html };
  }
}
