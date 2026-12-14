import Handlebars from 'handlebars';
import { PLACEHOLDER } from './format';
import { MANDATORY_BLOCKS } from './mergeFields';
import type { TemplateRender } from './templates';

/**
 * What the preview of a template shares between the API and its simulation (13/12/2026): one engine, Handlebars, renders
 * every template of Paramètres › Modèles, from the preview to what leaves. The API renders (the portals compile nothing:
 * their policy refuses `eval`); the simulation renders its examples the same way.
 *
 * « Repérer les champs »: each value filled in is wrapped in private characters, which the checks refuse in a source
 * (`templateCheck.ts`), then turned into a mark in a document, or into the segments of a text message.
 */
const START = '';
const VALUE = '';
const END = '';
export const PREVIEW_MARKERS = /[-]/u;

/** A merge field as the templates write it: `{{debiteur.contact}}`. */
const CODE = /^[a-z0-9_]+(?:\.[a-z0-9_]+)*$/u;
const escape = (value: string) => value.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');

/**
 * The values of a preview with each one wrapped in its markers, named by its field (`debiteur.contact`; `facture.numero` in
 * a loop). An empty value stays empty, so that a condition reads the same; a list keeps the text it gives as a whole.
 */
export function markedData<T>(data: T, path: readonly string[] = []): T {
  const code = path.join('.');
  if (typeof data === 'string') return (data && CODE.test(code) ? `${START}${code}${VALUE}${data}${END}` : data) as T;
  if (Array.isArray(data)) {
    const items = data.map((item: unknown) => markedData(item));
    const text = String(data);
    // A list read as text (« factures F-2026-0712 et F-2026-0745 »): its own words, marked as one field.
    Object.defineProperty(items, 'toString', { value: () => (text && CODE.test(code) ? `${START}${code}${VALUE}${text}${END}` : text), enumerable: false });
    return items as T;
  }
  if (data && typeof data === 'object') return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, markedData(value, [...path, key])])) as T;
  return data;
}

/**
 * The markers of a rendered page turned into marks, each naming its field. In a tag (a field in a link or an attribute) they
 * are dropped: a mark only ever stands between tags.
 */
export function marksToHtml(html: string): string {
  return html
    .replace(/<[^<>]*>/gu, (tag) => tag.replace(/[^]*|/gu, ''))
    .replace(/([^]*)/gu, (_all, code: string) => `<mark class="champ" title="{{${escape(code)}}}">`)
    .replace(//gu, '</mark>');
}

/** A text message as segments: the words of the template, and the values filled in with their field. */
export function smsSegments(text: string): TemplateRender['segments'] {
  const segments: TemplateRender['segments'] = [];
  const pattern = /([^]*)([^]*)/gu;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) segments.push({ text: text.slice(last, match.index), field: null });
    segments.push({ text: match[2] ?? '', field: match[1] ?? null });
    last = match.index + match[0].length;
  }
  if (last < text.length) segments.push({ text: text.slice(last), field: null });
  return segments.map((segment) => ({ ...segment, text: segment.text.replace(/[\uE010-\uE012]/gu, '') })).filter((segment) => segment.text);
}

/** A text without its markers: what the message says, and what its length counts. */
export const withoutMarks = (text: string) => text.replace(/[^]*|/gu, '');

/** Flat values (`creance.principal`) as the templates read them (`{{creance.principal}}`). */
export function nestedValues(values: Readonly<Record<string, string>>): Record<string, Record<string, string>> {
  const data: Record<string, Record<string, string>> = {};
  for (const [code, value] of Object.entries(values)) {
    const [group, field] = code.split('.') as [string, string | undefined];
    if (field) (data[group] ??= {})[field] = value;
  }
  return data;
}

/**
 * The simulation of `GET /templates/:id/render`: the same Handlebars, the blocks shown as the text that describes them, the
 * values of the example and its lists (the lines of an invoice). The API puts the page of the document around it; the
 * simulation shows the template alone.
 */
export function simulatedRender(
  kind: 'LETTER' | 'EMAIL' | 'SMS' | 'INVOICE' | 'CONTRACT',
  source: string,
  subject: string,
  values: Readonly<Record<string, string>>,
  highlight: boolean,
  lists: Readonly<Record<string, readonly Record<string, string>[]>> = {},
): TemplateRender {
  const engine = Handlebars.create();
  for (const block of MANDATORY_BLOCKS)
    engine.registerPartial(block.code, block.code === 'mention_sms' ? 'STOP : répondez STOP' : `<p><em>Bloc imposé : ${escape(block.content)}</em></p>`);
  const plain = { ...nestedValues(values), ...lists };
  const data = highlight ? markedData(plain) : plain;
  const sentence = (text: string) =>
    withoutMarks(engine.compile(text, { strict: true, noEscape: true })(plain))
      .replace(/[\r\n]+/gu, ' ')
      .trim();
  if (kind === 'SMS') {
    const text = engine.compile(source, { strict: true, noEscape: true })(data).replace(/\s+/gu, ' ').trim();
    return { subject: '', html: '', segments: smsSegments(text), incomplete: PLACEHOLDER.test(withoutMarks(text)) };
  }
  const html = marksToHtml(
    engine.compile(source, { strict: true })({ ...data, lettre: { objet: sentence(subject), mode: kind === 'EMAIL' ? 'E-mail' : 'Courrier simple' } }),
  );
  return { subject: sentence(subject), html, segments: [], incomplete: PLACEHOLDER.test(sentence(subject)) || PLACEHOLDER.test(html.replace(/<[^>]*>/gu, '')) };
}
