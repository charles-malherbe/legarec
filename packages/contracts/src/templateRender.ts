import type { TemplateRender } from './templates';

/**
 * What the preview of a template shares between the API and its simulation: since 15/12/2026, the zones of a template are
 * filled by `fill` (`textTemplate.ts`) and laid out by the React components of `@legarec/documents`, from the preview to
 * what leaves; the simulation renders its examples with the same components.
 *
 * « Repérer les champs »: each value filled in is wrapped in private characters, which the checks refuse in a source
 * (`textTemplate.ts` refuses them as an unreadable text), then turned into a mark in a document, or into the segments of a text message.
 */
const START = '';
const VALUE = '';
const END = '';
export const PREVIEW_MARKERS = /[-]/u;

/** A merge field as the templates write it: `{{debiteur.contact}}`. */
const CODE = /^[a-z0-9_]+(?:\.[a-z0-9_]+)*$/u;
const escape = (value: string) => value.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');

/**
 * The values of a preview with each one wrapped in its markers, named by its field (`debiteur.contact`). An empty value stays
 * empty, so that what depends on it reads the same.
 */
export function markedValues(values: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(Object.entries(values).map(([code, value]) => [code, value && CODE.test(code) ? `${START}${code}${VALUE}${value}${END}` : value]));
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
