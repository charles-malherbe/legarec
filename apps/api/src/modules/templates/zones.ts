import { checkTextTemplate, type Zones } from '@legarec/contracts';
import { catalogueZones, specOf, TEMPLATE_CATALOGUE, zonesOfStored, type StoredTemplate } from '@legarec/contracts/templateCatalogue';

/** What a template written in Handlebars before 15/12/2026 cannot become as text: a condition, a loop, a reach outside it. */
const LOGIC = /\{\{~?\s*[#^]|\{\{~?\s*else\b|@root/u;
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '’', nbsp: ' ', '#39': '’' };
const decoded = (text: string) => text.replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/gu, (_, name: string) => ENTITIES[name] ?? '');

/**
 * A version of before as text (15/12/2026, end of Handlebars): when its source holds no `{{#…}}`, `{{^…}}`, `{{else}}` nor
 * `@root`, its words become the zones of its template: the tags removed, the paragraphs kept (`<br>` a line break), the
 * blocks `{{> …}}` dropped (Legarec lays them out), the subject that of the catalogue (it was never written by the firm).
 * Null when it holds what text cannot say, or what it says is refused by the checks of its template; a document of
 * Facturation always (its page was a whole layout).
 */
export function convertLegacy(item: StoredTemplate, source: string): Zones | null {
  if (item.category === 'BILLING' || LOGIC.test(source)) return null;
  const words = source.replace(/\{\{!--[\s\S]*?--\}\}|\{\{![\s\S]*?\}\}/gu, '').replace(/\{\{>\s*[\w-]+\s*\}\}/gu, '');
  let text: string;
  if (item.kind === 'SMS')
    text = decoded(words.replace(/<[^>]*>/gu, ' '))
      .replace(/\s+/gu, ' ')
      .trim();
  else {
    const body = /<body[^>]*>([\s\S]*)<\/body>/iu.exec(words)?.[1] ?? words;
    text = decoded(
      body
        .replace(/<(head|style|title)[^>]*>[\s\S]*?<\/\1>/giu, '')
        // As HTML reads it: a line break of the source is a space; a <br> a line, the end of a block a paragraph.
        .replace(/\s+/gu, ' ')
        .replace(/<br\s*\/?>/giu, '\n')
        .replace(/<\/(?:p|div|h[1-6]|li|tr|table|ul|ol|blockquote|section|header|footer)>/giu, '\n\n')
        .replace(/<[^>]*>/gu, ''),
    )
      .split('\n')
      .map((line) => line.trim())
      .join('\n')
      .replace(/\n{3,}/gu, '\n\n')
      .trim();
  }
  const catalogue = catalogueZones(item);
  const zones: Zones = item.kind === 'SMS' ? { texte: text } : { objet: catalogue.objet ?? '', corps: text };
  return checkTextTemplate(specOf(item), zones).accepted ? zones : null;
}

/** A row of `template_versions`: its source and how it is written. */
export interface VersionRow {
  source: string;
  format: string;
}

/**
 * The zones of a version: those it keeps (`text`), or those of a version of before not converted yet, read as the worker
 * converts it; null when it cannot be read as text (a condition, a loop: archived by the conversion).
 */
export function zonesOfVersion(item: StoredTemplate, row: VersionRow): Zones | null {
  if (row.format === 'text') return zonesOfStored(row.source);
  return convertLegacy(item, row.source);
}

/** The zones in service: those of the version published, else the catalogue's. */
export const servedZones = (item: StoredTemplate, row: VersionRow | null | undefined): Zones => (row && zonesOfVersion(item, row)) ?? catalogueZones(item);

/** A template of the catalogue by its code. */
export const catalogueItem = (code: string) => TEMPLATE_CATALOGUE.find((entry) => entry.id === code);
