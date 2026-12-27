import Handlebars from 'handlebars';
import type { z } from 'zod';
import {
  contactMessageEmail,
  creditorRequestContactEmail,
  creditorRequestEmail,
  EMAIL_CONFIG_FIELDS,
  emailConfig,
  emailSchemas,
  planSignatureCodeEmail,
  planSignedEmail,
  reminderBeforeDueEmail,
  reportNoticeEmail,
  scheduledReportEmail,
  staffMessage,
} from './emails';
import { closestOf, htmlProblem, scanHtml, syntaxError } from './templateCheck';
import type { TemplateCheck } from './templates';
import { REMINDER_EMAILS, splitEmailFile } from './transactionalEmails';

/**
 * Controls run by the API on the file of a transactional e-mail imported by the firm (request of the user, 13/12/2026, lot
 * H3). Allow lists only, as for a letter (`templateCheck.ts`): the fields its data give (`emailSchemas`, and the additions
 * outside the kit) and the values of the firm (`config.*`); the layout of the kit around it (`{{#> layout}}`); the grammar of
 * the HTML of a letter, nothing run nor fetched; the access code in the body of the three reminders alone, never in the
 * subject; a subject on one line.
 */

/** What an e-mail is filled with: a value, a group of values, or a list. */
type Shape = { kind: 'leaf' } | { kind: 'object'; fields: Map<string, Shape> } | { kind: 'list'; item: Shape };
const LEAF: Shape = { kind: 'leaf' };
type Def = { type: string; innerType?: z.ZodType; shape?: Record<string, z.ZodType>; element?: z.ZodType; options?: z.ZodType[]; in?: z.ZodType };
const defOf = (schema: z.ZodType) => (schema as unknown as { _zod: { def: Def } })._zod.def;
function shapeOf(schema: z.ZodType): Shape {
  const def = defOf(schema);
  if (def.innerType) return shapeOf(def.innerType);
  if (def.type === 'pipe' && def.in) return shapeOf(def.in);
  if (def.type === 'object') return { kind: 'object', fields: new Map(Object.entries(def.shape ?? {}).map(([key, value]) => [key, shapeOf(value)])) };
  if (def.type === 'array' && def.element) return { kind: 'list', item: shapeOf(def.element) };
  if (def.type === 'union' && def.options) {
    // One of several shapes (a block of a message): any of their fields.
    const shapes = def.options.map(shapeOf);
    if (shapes.every((shape) => shape.kind === 'object'))
      return { kind: 'object', fields: new Map(shapes.flatMap((shape) => [...(shape as { fields: Map<string, Shape> }).fields])) };
  }
  return LEAF;
}

/** The data of each e-mail: the kit's, then the additions outside it. */
const DATA: Record<string, z.ZodType> = {
  ...emailSchemas,
  'scheduled-report': scheduledReportEmail,
  'creditor-report-available': reportNoticeEmail,
  'creditor-request': creditorRequestEmail,
  'creditor-request-contact': creditorRequestContactEmail,
  'contact-message': contactMessageEmail,
  'plan-signature-code': planSignatureCodeEmail,
  'plan-signed': planSignedEmail,
  'staff-message': staffMessage,
  'reminder-0': reminderBeforeDueEmail,
};
/** The blocks a file defines for the layout; `mentions` replaces « merci de ne pas y répondre », so only where the kit does. */
const REGIONS = new Set(['content', 'accent', 'preheader', 'mentions']);
const WITH_MENTIONS = new Set<string>([...REMINDER_EMAILS, 'staff-message', 'contact-message']);
/** The fixed blocks an e-mail may quote: the signature of a colleague, the mentions of a reminder. */
const PARTIALS = new Set(['signature', 'mentions_recouvrement']);
const BLOCK_HELPERS = new Set(['if', 'unless', 'each', 'with']);
const ACCESS_CODE = 'case.access_code';
const FIELD = '';
const MARKERS = /[-]/u;
/** What a field becomes inside a link, for the grammar of the HTML: a page of Legarec, a number, an address of the firm. */
const IN_LINK = { url: 'https://legarec.fr', tel: '0187880298', mailto: 'contact@legarec.fr' };
const COLOUR = /^#[\da-f]{6}$/iu;
const isLink = (code: string) => /(?:^|[._])url$/u.test(code);

/** Every value the file of an e-mail may name, but those of the firm (`config.*`): `invoices[].number` in a list. */
export function emailFields(id: string): string[] {
  const schema = DATA[id];
  if (!schema) return [];
  const found: string[] = [];
  const walk = (shape: Shape, path: string) => {
    if (shape.kind === 'object') for (const [key, value] of shape.fields) walk(value, path ? `${path}.${key}` : key);
    else if (shape.kind === 'list') walk(shape.item, `${path}[]`);
    else if (path) found.push(path);
  };
  walk(shapeOf(schema), '');
  return found.filter((code) => code !== ACCESS_CODE || (REMINDER_EMAILS as readonly string[]).includes(id));
}
export const isKnownEmail = (id: string) => id in DATA;

/** The blocks of the common layout of the kit: Legarec puts them around the message itself. */
const LAYOUT_BLOCKS = new Set(['en_tete', 'content', 'preheader', 'accent', 'mentions']);
/** The head of a whole page: the common layout pasted into the message rather than its content alone. */
const PAGE_HEAD = /<(?:!doctype|html|head|body|meta|title)\b/iu;
const PASTED_LAYOUT =
  'Legarec ajoute lui-même autour du message le gabarit commun (<html>, <head>, <meta>, en-tête et pied de page) : ne gardez que le contenu du message, entre {{#*inline "content"}} et {{/inline}}.';

type Node = hbs.AST.Statement;
type Mode = 'root' | 'html' | 'accent' | 'text' | 'subject';
/**
 * What the data hold where a path is read, and where that is from the root (`case`, in `{{#with case}}`); null in an item
 * of a list. The access code is found by where it is, however it is named (`{{../case.access_code}}`, `{{@root.…}}`).
 */
type Scope = { shape: Shape; at: string | null };
export function checkEmailTemplate(id: string, source: string): { accepted: boolean; checks: TemplateCheck[]; fields: string[] } {
  const errors: TemplateCheck[] = [];
  const passed: TemplateCheck[] = [];
  const fail = (label: string, detail = '') => {
    if (!errors.some((item) => item.label === label && item.detail === detail)) errors.push({ level: 'ERROR', label, detail });
  };
  const pass = (label: string, detail = '') => passed.push({ level: 'OK', label, detail });
  const fields = new Set<string>();
  const result = () => ({ accepted: errors.length === 0, checks: [...errors, ...passed], fields: [...fields] });
  const schema = DATA[id];
  if (!schema) {
    fail('E-mail inconnu');
    return result();
  }
  const reminder = (REMINDER_EMAILS as readonly string[]).includes(id);
  const root: Shape = {
    kind: 'object',
    fields: new Map([...(shapeOf(schema) as { fields: Map<string, Shape> }).fields, ['config', shapeOf(emailConfig)], ['subject', LEAF]]),
  };

  if (source.includes('�') || source.includes('\0') || MARKERS.test(source)) fail('Fichier illisible', 'Enregistrez-le en UTF-8');
  else pass('Fichier encodé en UTF-8');
  if (/\{\{\{?~|~\}?\}\}/u.test(source)) fail('Contrôle des espaces interdit', 'Retirez les tildes {{~ et ~}}');

  const { subject } = splitEmailFile(source);
  if (subject === null) fail('Objet absent', 'La première ligne du fichier donne l’objet : {{!-- Objet : … --}}');
  else if (/[\r\n]/u.test(subject)) fail('Objet sur plusieurs lignes', 'L’objet tient sur une seule ligne');
  else if (!subject) fail('Objet vide', 'Écrivez l’objet après « Objet : »');
  else if (subject.length > 250) fail('Objet trop long', '250 caractères au plus');

  let html = '';
  let accents = 0;
  let layouts = 0;
  const regions = new Set<string>();

  /** Where the text written so far ends: in a tag, and in which attribute and value. */
  const inTag = () => {
    const open = html.lastIndexOf('<');
    if (open < 0 || open < html.lastIndexOf('>')) return null;
    const value = /\s([a-z][a-z-]*)="([^"]*)$/iu.exec(html.slice(open));
    return { attribute: value?.[1]?.toLowerCase() ?? null, value: value?.[2] ?? '' };
  };
  /** Follows the parts of a path from a shape: what they lead to, or null. */
  const follow = (from: Shape | undefined, parts: string[]): Shape | null => {
    let shape = from;
    for (const part of parts) {
      if (!shape) return null;
      if (shape.kind === 'object') shape = shape.fields.get(part);
      else if (shape.kind === 'list' && /^\d+$/u.test(part)) shape = shape.item;
      else return null;
    }
    return shape ?? null;
  };
  /** A path read in its scope: its shape and where it is from the root, or null when the data never give it. */
  const resolve = (expression: hbs.AST.Expression, scopes: Scope[], loops: number): { shape: Shape; code: string | null } | null => {
    const path = expression as hbs.AST.PathExpression;
    if (path.type !== 'PathExpression') return null;
    if (path.data) {
      if (loops > 0 && path.parts.length === 1 && ['index', 'first', 'last', 'key'].includes(path.parts[0]!)) return { shape: LEAF, code: null };
      // `{{@root.case.deadline}}` (14/12/2026): a field of the e-mail, from inside a loop.
      if (path.parts[0] === 'root' && path.parts.length > 1) {
        const shape = follow(scopes[0]!.shape, path.parts.slice(1));
        return shape ? { shape, code: path.parts.slice(1).join('.') } : null;
      }
      return null;
    }
    const scope = scopes[scopes.length - 1 - path.depth];
    const shape = scope ? follow(scope.shape, path.parts) : null;
    if (!shape) return null;
    return { shape, code: scope!.at === null ? null : [scope!.at, ...path.parts].filter(Boolean).join('.') };
  };
  const known = (expression: hbs.AST.Expression, scopes: Scope[], loops: number, line: number, mode: Mode): Shape | null => {
    const path = expression as hbs.AST.PathExpression;
    const code = path.type === 'PathExpression' ? path.original : 'expression';
    const found = resolve(expression, scopes, loops);
    if (!found) {
      // A field of the e-mail written inside a loop, where the item of the list is read (14/12/2026).
      if (path.type === 'PathExpression' && !path.data && path.depth === 0 && scopes.length > 1 && follow(scopes[0]!.shape, path.parts)) {
        fail(
          `Champ hors de la liste, ligne ${line}`,
          `Entre {{#each …}} et {{/each}}, un champ se lit sur l’élément de la liste en cours : pour {{${code}}}, champ de l’e-mail, écrivez {{@root.${code}}}, ou placez-le hors de la boucle`,
        );
        return null;
      }
      const guess =
        path.type === 'PathExpression' && !path.data
          ? closestOf(code, [...emailFields(id).filter((item) => !item.includes('[]')), ...EMAIL_CONFIG_FIELDS])
          : undefined;
      fail(
        `Champ inconnu, ligne ${line}`,
        `{{${code}}} : ce champ n’existe pas pour cet e-mail${guess && guess !== code ? ` ; vouliez-vous dire {{${guess}}} ?` : ''}`,
      );
      return null;
    }
    if (found.code === ACCESS_CODE && (mode === 'subject' || !reminder)) {
      fail(
        mode === 'subject' ? 'Code d’accès interdit dans l’objet' : `Code d’accès interdit, ligne ${line}`,
        'Le code d’accès n’est permis que dans le texte des relances par e-mail, jamais dans l’objet',
      );
      return null;
    }
    if (found.code) fields.add(found.code);
    return found.shape;
  };
  const simple = (node: { params: unknown[]; hash?: hbs.AST.Hash }) => node.params.length === 0 && !node.hash?.pairs.length;
  /** Adds what the body writes: in the HTML of the message, or only its lines elsewhere, so that a line said is the file's. */
  const write = (text: string, mode: Mode) => {
    html += mode === 'html' ? text : '\n'.repeat(text.split('\n').length - 1);
  };

  const walk = (body: Node[], mode: Mode, scopes: Scope[], loops: number) => {
    for (const node of body) {
      const line = node.loc.start.line;
      switch (node.type) {
        case 'ContentStatement': {
          const text = (node as hbs.AST.ContentStatement).value;
          if (mode === 'root' && text.trim())
            fail(
              PAGE_HEAD.test(text) ? `Gabarit commun collé dans le fichier, ligne ${line}` : `Texte hors du message, ligne ${line}`,
              PAGE_HEAD.test(text)
                ? PASTED_LAYOUT
                : `« ${text.trim().slice(0, 40)} » : le texte de l’e-mail s’écrit entre {{#*inline "content"}} et {{/inline}}, à l’intérieur de {{#> layout}}`,
            );
          else if (mode === 'accent' && text.trim() && !COLOUR.test(text.trim()))
            fail(`Couleur du bandeau, ligne ${line}`, `${text.trim().slice(0, 40)} : la couleur du bandeau s’écrit #RRVVBB, par exemple #002B74`);
          if ((mode === 'text' || mode === 'subject') && /[<>]/u.test(text))
            fail(`Balise interdite, ligne ${line}`, 'L’objet et le texte d’aperçu sont du texte seul');
          write(text, mode);
          break;
        }
        case 'CommentStatement':
          // A comment shows nothing, and hides no markup either.
          if (/[<>]/u.test((node as hbs.AST.CommentStatement).value)) fail(`Commentaire refusé, ligne ${line}`, 'Un commentaire ne contient aucune balise');
          write((node as hbs.AST.CommentStatement).value, mode === 'html' ? 'root' : mode);
          break;
        case 'MustacheStatement': {
          const mustache = node as hbs.AST.MustacheStatement;
          if (mode === 'root' || mode === 'accent') {
            fail(mode === 'root' ? `Texte hors du message, ligne ${line}` : `Couleur du bandeau, ligne ${line}`, 'Un champ n’y a pas sa place');
            break;
          }
          if (!mustache.escaped) {
            fail(`Champ non protégé, ligne ${line}`, 'Utilisez deux accolades');
            break;
          }
          if (!simple(mustache)) fail(`Champ inconnu, ligne ${line}`, 'Un champ ne prend aucun paramètre');
          const shape = known(mustache.path as hbs.AST.Expression, scopes, loops, line, mode);
          if (!shape) break;
          const code = (mustache.path as hbs.AST.PathExpression).original;
          if (shape.kind !== 'leaf') {
            fail(`Champ inconnu, ligne ${line}`, `{{${code}}} est un groupe de valeurs : nommez l’une d’elles`);
            break;
          }
          if (mode !== 'html') break;
          const tag = inTag();
          if (!tag) html += FIELD;
          // Inside a tag, only the whole link of a button, a telephone number or an address of the firm.
          else if (tag.attribute === 'href' && tag.value === '' && isLink(code)) html += IN_LINK.url;
          else if (tag.attribute === 'href' && tag.value === 'tel:' && code === 'config.phone_href') html += IN_LINK.tel;
          else if (tag.attribute === 'href' && tag.value === 'mailto:' && /^config\.\w+_email$/u.test(code)) html += IN_LINK.mailto;
          else fail(`Champ dans une balise, ligne ${line}`, `{{${code}}} : seul un lien entier, un numéro ou une adresse du cabinet`);
          break;
        }
        case 'PartialStatement':
        case 'PartialBlockStatement': {
          const partial = node as hbs.AST.PartialStatement | hbs.AST.PartialBlockStatement;
          const name = partial.name.type === 'PathExpression' ? (partial.name as hbs.AST.PathExpression).original : '';
          if (name === 'layout' && mode === 'root' && simple(partial)) {
            layouts += 1;
            if (node.type === 'PartialBlockStatement') walk((node as hbs.AST.PartialBlockStatement).program.body, 'root', scopes, loops);
            break;
          }
          if (node.type === 'PartialStatement' && PARTIALS.has(name) && simple(partial) && mode === 'html' && !inTag()) {
            html += '';
            break;
          }
          if (LAYOUT_BLOCKS.has(name)) fail(`Bloc du gabarit commun, ligne ${line}`, `{{> ${name}}} : ${PASTED_LAYOUT}`);
          else fail(`Bloc inconnu, ligne ${line}`, `{{> ${name || '?'}}} : seuls {{> signature}} et {{> mentions_recouvrement}} se placent dans un e-mail`);
          break;
        }
        case 'DecoratorBlock': {
          const block = node as unknown as hbs.AST.BlockStatement;
          const helper = block.path.type === 'PathExpression' ? block.path.original : '';
          const name = (block.params[0] as hbs.AST.StringLiteral | undefined)?.value ?? '';
          if (helper !== 'inline' || mode !== 'root' || block.params.length !== 1 || !REGIONS.has(name) || (name === 'mentions' && !WITH_MENTIONS.has(id))) {
            fail(`Bloc inconnu, ligne ${line}`, `{{#*${helper || '?'} "${name}"}}`);
            break;
          }
          if (regions.has(name)) fail(`Bloc répété, ligne ${line}`, `{{#*inline "${name}"}}`);
          regions.add(name);
          if (name === 'accent') accents += 1;
          const region: Mode = name === 'accent' ? 'accent' : name === 'preheader' ? 'text' : 'html';
          // Each block of HTML is read on its own: a tag never straddles two of them.
          if (region === 'html') html += '';
          walk(block.program.body, region, scopes, loops);
          if (region === 'html') html += '';
          break;
        }
        case 'BlockStatement': {
          const block = node as hbs.AST.BlockStatement;
          const helper = block.path.type === 'PathExpression' ? block.path.original : '';
          if (mode === 'root' || !BLOCK_HELPERS.has(helper) || block.params.length !== 1 || block.hash?.pairs.length || block.program.blockParams?.length) {
            fail(`Bloc inconnu, ligne ${line}`, `{{#${helper || '?'}}}`);
            break;
          }
          if (mode === 'accent' && helper !== 'if' && helper !== 'unless') {
            fail(`Couleur du bandeau, ligne ${line}`, `{{#${helper}}}`);
            break;
          }
          const shape = known(block.params[0]!, scopes, loops, line, mode);
          if (!shape) break;
          const tag = mode === 'html' ? inTag() : null;
          if (tag) {
            // In a link: a condition between two links, the one or the other whole (« {{#if action_url}}{{action_url}}{{else}}… »).
            const links = [block.program, block.inverse].every((part) => {
              const only = part?.body.length === 1 ? (part.body[0] as hbs.AST.MustacheStatement) : null;
              if (only?.type !== 'MustacheStatement' || !only.escaped || !simple(only)) return false;
              const code = (only.path as hbs.AST.PathExpression).original;
              return isLink(code) && known(only.path as hbs.AST.Expression, scopes, loops, line, mode)?.kind === 'leaf';
            });
            // In a colour: a condition between two colours (« color:{{#if plan.approved}}#15803D{{else}}#C2410C{{/if}} »).
            const colours = [block.program, block.inverse].every(
              (part) => part?.body.length === 1 && part.body[0]!.type === 'ContentStatement' && COLOUR.test((part.body[0] as hbs.AST.ContentStatement).value),
            );
            const colourAt =
              (tag.attribute === 'bgcolor' && tag.value === '') || (tag.attribute === 'style' && /(?:^|;)\s*(?:background-)?color:\s*$/u.test(tag.value));
            // In a style: whole declarations, written out, kept or not (« {{#unless @first}}border-top:1px solid #E2E8F0;{{/unless}} »).
            const texts = [block.program, block.inverse].map((part) =>
              part?.body.every((item) => item.type === 'ContentStatement') ? part.body.map((item) => (item as hbs.AST.ContentStatement).value).join('') : null,
            );
            const declarations = texts.every((text) => text === null || /^(?:[^"<>{};]+;)*$/u.test(text)) && texts[0] !== null;
            if (helper === 'if' && tag.attribute === 'href' && tag.value === '' && links) html += IN_LINK.url;
            else if (colours && colourAt) html += '#000000';
            else if (declarations && tag.attribute === 'style' && /(?:^|;)\s*$/u.test(tag.value)) html += texts.join('');
            else fail(`Condition dans une balise, ligne ${line}`, `{{#${helper}}} : seulement entre deux liens entiers, deux couleurs ou des règles de style`);
            break;
          }
          if (helper === 'each' && shape.kind !== 'list') {
            fail(`Liste inconnue, ligne ${line}`, `{{#each ${(block.params[0] as hbs.AST.PathExpression).original}}}`);
            break;
          }
          if (helper === 'with' && shape.kind === 'leaf') {
            fail(`Groupe inconnu, ligne ${line}`, `{{#with ${(block.params[0] as hbs.AST.PathExpression).original}}}`);
            break;
          }
          const at = resolve(block.params[0]!, scopes, loops)?.code ?? null;
          const inner: Scope[] =
            helper === 'each' && shape.kind === 'list' ? [...scopes, { shape: shape.item, at: null }] : helper === 'with' ? [...scopes, { shape, at }] : scopes;
          if (mode === 'html') html += '';
          walk(block.program.body, mode, inner, loops + (helper === 'each' ? 1 : 0));
          if (mode === 'html') html += '';
          if (block.inverse) walk(block.inverse.body, mode, scopes, loops);
          if (mode === 'html') html += '';
          break;
        }
        default:
          fail(`Instruction interdite, ligne ${line}`, node.type);
      }
    }
  };

  let program: hbs.AST.Program;
  try {
    program = Handlebars.parseWithoutProcessing(source);
  } catch (error) {
    const problem = syntaxError(error);
    fail(problem.label, problem.detail);
    return result();
  }
  walk(program.body, 'root', [{ shape: root, at: '' }], 0);
  if (subject) {
    try {
      walk(Handlebars.parseWithoutProcessing(subject).body, 'subject', [{ shape: root, at: '' }], 0);
    } catch (error) {
      const problem = syntaxError(error, 'de l’objet');
      fail(problem.label.replace(/, ligne \d+$/u, ''), problem.detail);
    }
  }
  if (errors.every((item) => !/^(Champ|Code|Liste|Groupe)/u.test(item.label)))
    pass(`${fields.size} champ${fields.size > 1 ? 's' : ''} de fusion reconnu${fields.size > 1 ? 's' : ''}`);
  if (subject && !errors.some((item) => item.label.startsWith('Objet'))) pass('Objet sur une ligne');

  if (layouts === 1) pass('Gabarit commun présent', '{{#> layout}}');
  else fail('Gabarit commun absent', '{{#> layout}} … {{/layout}} entoure le message une fois, hors de toute condition');
  if (regions.has('content')) pass('Texte du message présent', '{{#*inline "content"}}');
  else fail('Texte du message absent', 'Le message s’écrit dans {{#*inline "content"}} … {{/inline}}');
  if (accents > 1) fail('Couleur du bandeau répétée');

  // `target="_blank"` opens a link in a new window, as every button of the kit: nothing more. The colours are the firm's:
  // the kit sets the background of a button on its cell, and the colour of its words on the link inside.
  const scanned = html.replace(/ target="_blank"/gu, '');
  const problem = scanHtml(scanned, true);
  if (problem) {
    // The whole layout pasted in the message: its head is refused, and is said as such rather than by its first attribute.
    const head = PAGE_HEAD.exec(scanned);
    const said = head ? { label: 'Gabarit commun collé dans le message', detail: PASTED_LAYOUT } : htmlProblem(problem.found);
    fail(`${said.label}, ligne ${scanned.slice(0, head?.index ?? problem.index).split('\n').length}`, said.detail);
  } else pass('Aucun script, formulaire ni ressource externe');
  return result();
}
