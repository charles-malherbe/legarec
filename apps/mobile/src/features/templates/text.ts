import type { TemplateDetail, Zones } from '@legarec/contracts';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '’', nbsp: '\u00a0' };
/** A numeric reference, or one of the few names that the rendered pages write; any other is left as it is. */
const decoded = (text: string) =>
  text.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/giu, (whole, decimal?: string, hex?: string, name?: string) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? whole;
    const code = decimal ? Number(decimal) : Number.parseInt(hex!, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
/**
 * The words of a page rendered by the API, one paragraph a line: the application has no window for web pages, and runs
 * nothing of what an imported file contains. The page itself is read in its PDF or on the web portal.
 */
export function wordsOf(html: string): string {
  const bare = html
    .replace(/<!--[\s\S]*?-->/gu, '')
    .replace(/<(head|style|script|title)\b[\s\S]*?<\/\1\s*>/giu, '')
    .replace(/\s+/gu, ' ')
    .replace(/<br\s*\/?>/giu, '\n')
    .replace(/<\/(?:p|div|h\d|li|tr|table|ul|ol|section|header|footer|address|article|dd|dt)\s*>/giu, '\n\n')
    .replace(/<\/t[dh]\s*>/giu, ' ')
    .replace(/<[^>]*>/gu, '');
  return decoded(bare)
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
}
/** Written at the cursor, or in place of what is selected. */
export const inserted = (text: string, { start, end }: { start: number; end: number }, added: string) => text.slice(0, start) + added + text.slice(end);

/** The zones of the version in service, by name. */
export const zonesOf = (item: Pick<TemplateDetail, 'zones'>): Zones => Object.fromEntries(item.zones.map((zone) => [zone.name, zone.text]));
export const changedZones = (zones: TemplateDetail['zones'], previous: Zones, current: Zones) =>
  zones.filter((zone) => (previous[zone.name] ?? '') !== (current[zone.name] ?? ''));
/** « relance-v3.txt » → « relance-v4.txt »: the name of the version that the text written here becomes. */
export const nextFileName = ({ fileName, version }: Pick<TemplateDetail, 'fileName' | 'version'>) => fileName.replace(/-v\d+\.txt$/u, `-v${version + 1}.txt`);
