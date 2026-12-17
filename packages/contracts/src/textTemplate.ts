import { closestOf } from './closest';
import { measureSms } from './sms';
import type { TemplateCheck } from './templates';

/**
 * The « texte à champs » (15/12/2026, end of Handlebars): what the firm writes in a template. Named zones of plain text, a
 * blank line between two paragraphs, a field written `{{dossier.reference}}`. No HTML, no condition, no loop: the layout,
 * the lists and what depends on the data are the React components of `@legarec/documents`.
 */
export interface ZoneSpec {
  /** Its key in the stored version and the file (`## corps`). */
  name: string;
  /** As the espace shows it (« Corps du courrier »). */
  label: string;
  /** Characters at most, the fields counted as written. */
  max: number;
  /** One line only: a subject, a preview. */
  singleLine?: boolean;
  /** Fields that must be written in this zone (the first letter's reference in a reminder). */
  required?: readonly string[];
  /** May hold the access code of the debtor (a letter, the body of reminders 1 to 3), never a subject. */
  accessCode?: boolean;
}
export interface TextTemplateSpec {
  zones: readonly ZoneSpec[];
  /** Every field the template may name. */
  fields: readonly string[];
  /** The fields of the access code, refused outside a zone marked `accessCode`. */
  accessCodeFields?: readonly string[];
  /** A text message: one zone measured as an SMS (1 600 characters, Unicode warned). */
  sms?: boolean;
  /** A template of the recovery: a bailiff's word is warned of. */
  collection?: boolean;
}
export type Zones = Record<string, string>;

export const SMS_TEXT_MAX = 1600;
const FIELD = /\{\{\s*([^{}]*?)\s*\}\}/gu;
const CODE = /^[a-z_][a-z0-9_]*(?:\.[a-z0-9_]+)*$/u;
const BAILIFF_TERMS =
  /\b(sommations?|commandements?|saisies?(?:[- ][a-z]+)?|exploits?|significations?|huissiers?|commissaires? de justice|titres? exécutoires?)\b/giu;

/** The fields a text names, in order, each once. */
export const fieldsOf = (text: string): string[] => [...new Set([...text.matchAll(FIELD)].map((match) => match[1] ?? ''))];

/** Paragraphs of a zone: a blank line between two; a single line break is kept inside a paragraph. */
export const paragraphsOf = (text: string): string[] =>
  text
    .replace(/\r\n?/gu, '\n')
    .split(/\n[ \t]*\n/u)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

/**
 * A text with its fields replaced by their values, as plain text: React escapes it where it is shown. `missing` lists the
 * fields without a value, which a sending refuses (a preview shows them empty).
 */
export function fill(text: string, values: Readonly<Record<string, string | undefined>>): { text: string; missing: string[] } {
  const missing: string[] = [];
  const filled = text.replace(FIELD, (_, code: string) => {
    const value = values[code];
    if (value === undefined) missing.push(code);
    return value ?? '';
  });
  return { text: filled, missing: [...new Set(missing)] };
}

/** The checks of a text, zone by zone, said as the editor of the espace reads them (« …, ligne 3 »). */
export function checkTextTemplate(spec: TextTemplateSpec, zones: Zones): { accepted: boolean; checks: TemplateCheck[]; fields: string[] } {
  const errors: TemplateCheck[] = [];
  const warnings: TemplateCheck[] = [];
  const passed: TemplateCheck[] = [];
  const used = new Set<string>();
  const known = new Set(spec.fields);
  const accessCode = new Set(spec.accessCodeFields ?? []);
  const fail = (label: string, detail = '') => errors.push({ level: 'ERROR', label, detail });

  const unknownZones = Object.keys(zones).filter((name) => !spec.zones.some((zone) => zone.name === name));
  if (unknownZones.length) fail('Partie inconnue', `${unknownZones.map((name) => `« ${name} »`).join(', ')} : ce modèle ne l’a pas`);

  for (const zone of spec.zones) {
    const text = zones[zone.name] ?? '';
    const where = (line: number) => `dans « ${zone.label} », ligne ${line}`;
    if (!text.trim()) {
      fail(`« ${zone.label} » vide`, 'Écrivez le texte de cette partie');
      continue;
    }
    if (/[�\0\uE010-\uE012]/u.test(text)) fail(`Texte illisible dans « ${zone.label} »`, 'Enregistrez le fichier en UTF-8');
    if (zone.singleLine && /\n/u.test(text.trim())) fail(`« ${zone.label} » sur plusieurs lignes`, 'Écrivez-la sur une seule ligne');
    if ([...text].length > zone.max) fail(`« ${zone.label} » trop longue`, `${[...text].length} caractères pour ${zone.max} au plus`);
    text.split('\n').forEach((line, index) => {
      if (/<\/?[a-z!]/iu.test(line)) fail(`HTML ${where(index + 1)}`, 'Le texte ne contient pas de HTML : la mise en page est faite par Legarec');
      // An opening without its closing, or the other way round: a field written wrong.
      const opened = (line.match(/\{\{/gu) ?? []).length;
      const closed = (line.match(/\}\}/gu) ?? []).length;
      // Three braces would read as a field between two stray ones.
      if (opened !== closed || /\{\{\{|\}\}\}/u.test(line)) fail(`Champ mal fermé ${where(index + 1)}`, 'Un champ s’écrit entre {{ et }}, sur une seule ligne');
      for (const match of line.matchAll(FIELD)) {
        const code = match[1] ?? '';
        if (!CODE.test(code)) {
          fail(`Écriture non acceptée ${where(index + 1)}`, `{{${code}}} : seuls les champs s’écrivent entre {{ et }}, sans condition ni boucle`);
          continue;
        }
        if (!known.has(code)) {
          const guess = closestOf(code, spec.fields);
          fail(`Champ inconnu ${where(index + 1)}`, `{{${code}}}${guess ? ` : vouliez-vous dire {{${guess}}} ?` : ' : ce champ n’existe pas pour ce modèle'}`);
          continue;
        }
        if (accessCode.has(code) && !zone.accessCode) {
          fail(`Code d’accès non autorisé ${where(index + 1)}`, `{{${code}}} ne s’écrit pas dans « ${zone.label} »`);
          continue;
        }
        used.add(code);
      }
    });
    const named = new Set(fieldsOf(text));
    const absent = (zone.required ?? []).filter((code) => !named.has(code));
    if (absent.length) fail(`Champ obligatoire absent de « ${zone.label} »`, absent.map((code) => `{{${code}}}`).join(', '));
  }

  if (spec.sms) {
    const text = Object.values(zones).join(' ');
    if ([...text].length > SMS_TEXT_MAX) fail('SMS trop long', `${[...text].length} caractères pour ${SMS_TEXT_MAX} au plus`);
    const measure = measureSms(text.replace(FIELD, ''));
    if (measure.unicode)
      warnings.push({ level: 'WARNING', label: 'SMS limité à 70 caractères', detail: `Caractères en cause : ${measure.unicodeChars.join(' ')}` });
  }
  if (spec.collection) {
    const plain = Object.values(zones).join('\n').replace(FIELD, '');
    const terms = [...new Set([...plain.matchAll(BAILIFF_TERMS)].map((match) => match[0].toLowerCase()))];
    if (terms.length)
      warnings.push({
        level: 'WARNING',
        label: 'Vocabulaire de procédure',
        detail: `${terms.join(', ')} : un recouvrement amiable n’emploie pas les mots d’une procédure`,
      });
  }

  if (!errors.length) {
    passed.push({ level: 'OK', label: 'Texte sans HTML, encodé en UTF-8', detail: '' });
    passed.push({ level: 'OK', label: `${used.size} champ${used.size > 1 ? 's' : ''} de fusion reconnu${used.size > 1 ? 's' : ''}`, detail: '' });
  }
  return { accepted: errors.length === 0, checks: [...errors, ...warnings, ...passed], fields: [...used] };
}

/**
 * The file of a template, to download and import again (question 465): a section `## <partie>` per zone, its text under it.
 * A line starting with `##` inside a text cannot be written: the file would be read back otherwise.
 */
export const writeTemplateFile = (zones: Zones, spec: Pick<TextTemplateSpec, 'zones'>): string =>
  `${spec.zones.map((zone) => `## ${zone.name}\n${(zones[zone.name] ?? '').trim()}\n`).join('\n')}`;

/** A file read back into its zones; `null` when it holds no section at all (not a file of a template). */
export function readTemplateFile(file: string): Zones | null {
  const zones: Zones = {};
  let current: string | null = null;
  for (const line of file
    .replace(/^\uFEFF/u, '')
    .replace(/\r\n?/gu, '\n')
    .split('\n')) {
    const head = /^##\s+([a-z0-9_-]+)\s*$/iu.exec(line);
    if (head) {
      current = head[1]!.toLowerCase();
      zones[current] = '';
    } else if (current !== null) zones[current] += `${zones[current] ? '\n' : ''}${line}`;
  }
  if (current === null) return null;
  return Object.fromEntries(Object.entries(zones).map(([name, text]) => [name, text.trim()]));
}
