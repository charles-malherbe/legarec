import { markedData, marksToHtml } from '@legarec/contracts/templateRender';
import Handlebars from 'handlebars';
import { fileURLToPath } from 'node:url';
import { letterBlocks, letterLayout } from '../../letters/layout';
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

/**
 * One engine for the templates of Paramètres › Modèles (13/12/2026): the real Handlebars, with the blocks of a letter
 * (`letter.hbs`, the charte, the signature) and those an e-mail quotes, for the preview of the espace, the PDF of the preview,
 * the test sent to oneself. Built once per process, from the folder `templates/pdf`.
 */
export class TemplateEngine {
  private readonly letters: ReturnType<typeof letterLayout>;
  private readonly emails: typeof Handlebars;

  constructor(readonly templates: string) {
    this.letters = letterLayout(templates);
    // An e-mail quotes the blocks without the signature of a letter.
    this.emails = letterBlocks(templates);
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
