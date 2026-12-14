import Handlebars from 'handlebars';
import type { z } from 'zod';
import { LIST_FIELDS, MANDATORY_BLOCKS, MERGE_FIELD_CODES, MERGE_FIELDS } from './mergeFields';
import { measureSms } from './sms';
import type { templateKind, TemplateCheck } from './templates';

/**
 * Controls run by the API on an imported template file. Allow lists only:
 * the Handlebars syntax tree for the fields, a strict grammar for the HTML.
 */
const BAILIFF_TERMS =
  /\b(sommations?|commandements?|saisies?(?:[- ][a-z]+)?|exploits?|significations?|huissiers?|commissaires? de justice|titres? exécutoires?)\b/giu;
const BLOCK_HELPERS = new Set(['if', 'unless', 'each']);
const FIRST_LETTER = ['dossier.premier_courrier_reference', 'dossier.premier_courrier_date'];
const ACCESS_CODE = 'debiteur.code_acces';
/** Where each field has a value: one of the recovery is empty in an invoice, a quote or a contract. */
const SCOPE_OF = new Map<string, string>(MERGE_FIELDS.map((item) => [item.code, item.scope]));
/** The fields of an item of a list, written in its loop alone (`{{#each lignes}}{{designation}}{{/each}}`). */
const ITEM_FIELDS = new Set(Object.values(LIST_FIELDS).flat());
/** The blocks each family of templates holds: another one would not render (a letter has no `mentions_facture`). */
const BLOCKS_OF = { SMS: ['mention_sms'], COLLECTION: ['en_tete', 'mentions_recouvrement'], BILLING: ['en_tete', 'mentions_facture'] } as const;
const asCode = (codes: readonly string[]) => codes.map((code) => `{{${code}}}`).join(', ');
const TAGS = new Set(
  'html head body title style meta p br hr div span b strong i em u small sub sup h1 h2 h3 h4 ul ol li table thead tbody tfoot tr th td caption colgroup col img a blockquote section header footer main article'.split(
    ' ',
  ),
);
const ATTRIBUTES = new Set(
  'style class id align valign width height bgcolor border cellpadding cellspacing colspan rowspan scope role lang alt title charset name content href src'.split(
    ' ',
  ),
);
const FIELD = '';

const lineOf = (source: string, index: number) => source.slice(0, index).split('\n').length;
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
}
/** The closest of some codes to a code mistyped, when one is near enough; a guess only for a code of a sensible length, as the distance costs the product of both lengths. */
export const closestOf = (code: string, codes: readonly string[]) =>
  code.length > 60
    ? undefined
    : codes
        .map((item) => ({ item, score: distance(code, item) }))
        .filter((entry) => entry.score <= 4)
        .sort((a, b) => a.score - b.score)[0]?.item;
const closest = (code: string) => closestOf(code, MERGE_FIELD_CODES);

/**
 * A syntax error of Handlebars, said in French with its line and what to do (14/12/2026): the message of the parser is in
 * English and names tokens (« Expecting 'ID', got 'EOF' ») nobody of the firm reads.
 */
export function syntaxError(error: unknown, what = 'des champs'): { label: string; detail: string } {
  const message = error instanceof Error ? error.message : '';
  const line = /on line (\d+)/u.exec(message)?.[1] ?? / - (\d+):\d+$/u.exec(message)?.[1];
  const label = `Syntaxe ${what} incorrecte${line ? `, ligne ${line}` : ''}`;
  const mismatch = /^(\S+) doesn't match (\S+)/u.exec(message);
  if (mismatch)
    return {
      label,
      detail: `{{#${mismatch[1]}}} est fermé par {{/${mismatch[2]}}} : chaque bloc se ferme par son nom, {{#if …}} par {{/if}}, {{#each …}} par {{/each}}, {{#unless …}} par {{/unless}}.`,
    };
  if (/got 'EOF'/u.test(message))
    return {
      label,
      detail:
        'Le fichier se termine avant la fin d’un champ ou d’un bloc : vérifiez que chaque {{#if}}, {{#each}} ou {{#unless}} a son {{/…}}, et que chaque champ se termine par }}.',
    };
  return {
    label,
    detail: 'Une accolade manque ou est en trop près de cette ligne : un champ s’écrit {{nom.du_champ}}, une condition {{#if nom.du_champ}} … {{/if}}.',
  };
}

/**
 * What a construct refused by the grammar of the HTML is, and how to correct it (14/12/2026): the label says the kind of
 * problem, the detail what was found and what is accepted in its place. The grammar itself is unchanged.
 */
export function htmlProblem(found: string): { label: string; detail: string } {
  if (found.startsWith('<!--')) return { label: 'Commentaire HTML', detail: 'Un commentaire s’écrit {{!-- … --}}, jamais <!-- … -->.' };
  const tag = /^<\/?([a-z][a-z0-9]*)/iu.exec(found)?.[1]?.toLowerCase();
  if (tag && TAGS.has(tag))
    return {
      label: 'Balise mal écrite',
      detail: `${found} : chaque attribut s’écrit nom="valeur", entre guillemets droits, sans champ ni accolade au milieu d’un nom.`,
    };
  if (found.startsWith('<') || found === 'balise HTML')
    return {
      label: 'Script, formulaire ou ressource externe',
      detail: `Élément non autorisé : ${found}. Retirez cette balise : un modèle ne contient ni script, ni formulaire, ni cadre, ni objet extérieur.`,
    };
  if (found.startsWith('attribut ') && found.endsWith(' répété'))
    return { label: 'Attribut répété', detail: `L’${found.replace(' répété', '')} est écrit deux fois dans la même balise : gardez-en un.` };
  if (found.startsWith('attribut '))
    return {
      label: 'Attribut non autorisé',
      detail: `L’${found} n’est pas permis : retirez-le. Une balise accepte style, class, id, align, width, height, colspan, alt, title, et href ou src pour un lien ou une image.`,
    };
  if (found.startsWith('href '))
    return {
      label: 'Script, formulaire ou ressource externe',
      detail: `Lien non autorisé : ${found.slice(5)}. Un lien mène à une page de legarec.fr, à une adresse e-mail @legarec.fr ou à un numéro (tel:).`,
    };
  if (found.startsWith('src '))
    return {
      label: 'Script, formulaire ou ressource externe',
      detail: `Image non autorisée : ${found.slice(4)}. Une image vient de https://media.legarec.fr/ ; aucune autre adresse n’est chargée.`,
    };
  if (found.startsWith('meta '))
    return {
      label: 'Attribut non autorisé',
      detail: `Balise meta non autorisée : ${found.slice(5)}. Seules celles du jeu de caractères, de la largeur et des couleurs sont permises.`,
    };
  if (found.startsWith('valeur de '))
    return { label: 'Attribut non autorisé', detail: `La ${found} contient un « & » ou un caractère réservé : écrivez la valeur en clair.` };
  if (found.startsWith('couleur illisible') || found.startsWith('bgcolor '))
    return {
      label: 'Couleur illisible',
      detail: `${found.replace(/^couleur illisible /u, 'Couleur ')} : le texte doit rester lisible sur son fond ; choisissez une couleur plus foncée, ou un fond plus clair.`,
    };
  if (found.startsWith('champ ou bloc dans '))
    return { label: 'Champ mal placé', detail: `Un champ ou un bloc ne s’écrit pas dans ${found.slice(19)} : sortez-le de cette balise.` };
  if (found.endsWith(' non fermé')) return { label: 'Balise mal écrite', detail: `${found} : ajoutez la balise fermante.` };
  if (found === '<title>') return { label: 'Balise mal écrite', detail: 'Le titre contient une balise : il ne contient que du texte.' };
  return {
    label: 'Style non autorisé',
    detail: `${found} : seules les règles courantes sont permises (marges, bordures, polices, couleurs, tailles, alignements), sans url(), sans valeur négative ni taille minuscule.`,
  };
}

/** Marks a block boundary, a comment or a partial in the scanned text. */
const BLOCK = '\uE001';
// And the markers of a preview (`templateRender.ts`): a file never carries them.
const MARKERS = /[\uE000\uE001\uE010-\uE012]/u;
const PROPERTIES = new Set(
  'margin margin-top margin-right margin-bottom margin-left padding padding-top padding-right padding-bottom padding-left border border-top border-right border-bottom border-left border-width border-style border-color border-radius border-collapse border-spacing width min-width max-width height min-height line-height font-family font-size font-weight font-style color background-color text-align text-decoration text-transform letter-spacing vertical-align white-space list-style list-style-type table-layout word-break overflow-wrap display page-break-before page-break-after page-break-inside break-before break-after break-inside size'.split(
    ' ',
  ),
);
const SHOWN = new Set(['block', 'inline', 'inline-block', 'table', 'table-row', 'table-cell', 'list-item']);
const NAMED: Record<string, string> = { black: '#000000', white: '#ffffff' };

function luminance(color: string): number | null {
  const named = NAMED[color.toLowerCase()] ?? color;
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/iu.exec(named)?.[1];
  if (!hex) return null;
  const full = hex.length === 3 ? [...hex].map((char) => char + char).join('') : hex;
  const [r, g, b] = [0, 2, 4].map((at) => {
    const value = parseInt(full.slice(at, at + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
/** The text must stay readable on its own background (white and near-black by default). */
function unreadable(color: string | undefined, background: string | undefined): boolean {
  const front = luminance(color ?? '#222222');
  const back = luminance(background ?? '#ffffff');
  if (front === null || back === null) return true;
  return (Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05) < 3;
}
/** Allowed properties and plain values only: no function, no escape, no negative nor tiny size. */
function forbiddenDeclarations(css: string, email = false): string | null {
  if (!/^[\w\s.,%#"':;-]*$/u.test(css)) return css.trim().slice(0, 40) || 'style';
  const found: Record<string, string> = {};
  for (const declaration of css
    .split(';')
    .map((item) => item.trim())
    .filter(Boolean)) {
    const [, name = '', value = ''] = /^([a-z-]+)\s*:\s*(.+)$/iu.exec(declaration) ?? [];
    const property = name.toLowerCase();
    if (!PROPERTIES.has(property)) return declaration.slice(0, 40);
    if (/(?:^|[\s,])-[\d.]/u.test(value)) return declaration;
    if (property === 'display' && !SHOWN.has(value.toLowerCase())) return declaration;
    // An e-mail of the kit sizes its spacers to nothing and spaces its badges widely: neither runs nor fetches anything.
    if (email) continue;
    if (property === 'font-size' && !(/^(?:[6-9]|[1-7]\d)(?:\.\d+)?(?:px|pt)$/u.test(value) || /^(?:0\.[6-9]\d*|[1-4](?:\.\d+)?)(?:em|rem)$/u.test(value)))
      return declaration;
    if (property === 'line-height' && !/^(?:normal|0\.[89]\d*|[1-3](?:\.\d+)?|(?:[89]|[1-9]\d)px)$/u.test(value)) return declaration;
    if (
      /^(?:max-)?(?:width|height)$/u.test(property) &&
      !/^(?:auto|none|(?:100|[1-9]\d)(?:\.\d+)?%|[1-9]\d{0,3}(?:\.\d+)?(?:px|pt|mm|cm|em)|(?:[1-9]\d?)%)$/u.test(value)
    )
      return declaration;
    if (property === 'letter-spacing' && !/^(?:normal|[0-4](?:\.\d+)?px|0(?:\.\d+)?em)$/u.test(value)) return declaration;
    if (property === 'color' || property === 'background-color') found[property] = value;
  }
  return !email && (found.color || found['background-color']) && unreadable(found.color, found['background-color'])
    ? `couleur illisible (${found.color ?? found['background-color']})`
    : null;
}
function forbiddenSheet(css: string, email = false): string | null {
  let rest = css;
  while (rest.trim()) {
    const rule = /^\s*(@page\s*|[a-z][\w\s.#,>-]*|[.#][\w\s.#,>-]*)\{([^{}]*)\}/iu.exec(rest);
    if (!rule) return rest.trim().slice(0, 40);
    const problem = forbiddenDeclarations(rule[2]!, email);
    if (problem) return problem;
    rest = rest.slice(rule[0].length);
  }
  return null;
}

function checkAttribute(tag: string, name: string, value: string, email = false): string | null {
  if (!ATTRIBUTES.has(name)) return `attribut ${name}`;
  if (value.includes('&') || MARKERS.test(value)) return `valeur de ${name}`;
  if (name === 'style') return forbiddenDeclarations(value, email);
  if (name === 'bgcolor') return !email && unreadable(undefined, value) ? `bgcolor ${value}` : null;
  if (name === 'width' || name === 'height') return /^[1-9]\d{0,3}%?$/u.test(value) ? null : `${name} ${value}`;
  if (name === 'src') return tag === 'img' && /^(?:https:\/\/media\.legarec\.fr\/[\w./-]+|cid:[\w.@-]+)$/u.test(value) ? null : `src ${value}`;
  if (name === 'href')
    return tag === 'a' && /^(?:https:\/\/(?:[a-z]+\.)?legarec\.fr(?:\/[\w./-]*)?|mailto:[\w.-]+@legarec\.fr|tel:\+?\d+)$/u.test(value) ? null : `href ${value}`;
  if (tag === 'meta' && name === 'content') return /^(?:text\/html; ?charset=utf-8|width=device-width[\w=., -]*|light)$/iu.test(value) ? null : `meta ${value}`;
  if (tag === 'meta' && name === 'name') return /^(?:viewport|color-scheme|supported-color-schemes)$/u.test(value) ? null : `meta ${value}`;
  return null;
}

/** Elements whose content is not shown as ordinary text: no field, block nor partial inside. */
const RAW = new Set(['style', 'title', 'colgroup']);

/**
 * Returns the first construct outside the grammar, with its position.
 * A tag holds no marker, so it is whole in every branch: what is scanned is what is rendered. `email`: neither the
 * sizes nor the colours of a letter (read against white), as an e-mail of the kit puts the background of a button on its cell
 * and its colour on the link inside, and sizes its spacers to nothing.
 */
export function scanHtml(html: string, email = false): { index: number; found: string } | null {
  // Once: read again at each tag, it made a large file slow to check.
  const lower = html.toLowerCase();
  let index = 0;
  while (index < html.length) {
    const open = html.indexOf('<', index);
    if (open < 0) return null;
    // A tag is read within its first characters, never the whole rest of the file each time.
    const rest = html.slice(open, open + 20_000);
    const doctype = /^<!doctype html>/iu.exec(rest);
    if (doctype) {
      index = open + doctype[0].length;
      continue;
    }
    const closing = /^<\/([a-z][a-z0-9]*)\s*>/iu.exec(rest);
    if (closing && TAGS.has(closing[1]!.toLowerCase())) {
      index = open + closing[0].length;
      continue;
    }
    const tag = /^<([a-z][a-z0-9]*)((?:[ \t\r\n]+[a-z][a-z-]*(?:="[^"<>\uE000\uE001]*")?)*)[ \t\r\n]*\/?>/iu.exec(rest);
    if (!tag || !TAGS.has(tag[1]!.toLowerCase())) return { index: open, found: rest.slice(0, 40).split('\n')[0] ?? '<' };
    const name = tag[1]!.toLowerCase();
    const seen = new Set<string>();
    for (const attribute of tag[2]!.matchAll(/([a-z][a-z-]*)(?:="([^"]*)")?/giu)) {
      const key = attribute[1]!.toLowerCase();
      const problem = seen.has(key) ? `attribut ${key} répété` : checkAttribute(name, key, attribute[2] ?? '', email);
      if (problem) return { index: open, found: problem };
      seen.add(key);
    }
    index = open + tag[0].length;
    if (RAW.has(name)) {
      const end = lower.indexOf(`</${name}>`, index);
      const content = html.slice(index, end < 0 ? undefined : end);
      const problem =
        end < 0
          ? `<${name}> non fermé`
          : MARKERS.test(content)
            ? `champ ou bloc dans <${name}>`
            : name === 'style'
              ? forbiddenSheet(content, email)
              : name === 'title' && content.includes('<')
                ? '<title>'
                : null;
      if (problem) return { index, found: problem };
      if (name !== 'colgroup') index = end;
    }
  }
  return null;
}

type Node = hbs.AST.Statement;
export function checkTemplate(
  template: { kind: z.infer<typeof templateKind>; category: 'COLLECTION' | 'BILLING'; isReminder: boolean; block: string },
  source: string,
): { accepted: boolean; checks: TemplateCheck[]; fields: string[] } {
  const errors: TemplateCheck[] = [];
  const warnings: TemplateCheck[] = [];
  const passed: TemplateCheck[] = [];
  const fail = (label: string, detail = '') => errors.push({ level: 'ERROR', label, detail });
  const pass = (label: string, detail = '') => passed.push({ level: 'OK', label, detail });
  const result = (fields: Set<string>) => ({ accepted: errors.length === 0, checks: [...errors, ...warnings, ...passed], fields: [...fields] });
  const sms = template.kind === 'SMS';
  const fields = new Set<string>();
  /** Shown whatever the data: outside any condition or loop. */
  const always = new Set<string>();
  const blocks = new Set<string>();

  if (source.includes('�') || source.includes('\0') || MARKERS.test(source)) fail('Fichier illisible', 'Enregistrez-le en UTF-8');
  else pass(`Fichier HBS${sms ? ' en texte brut' : ''} valide, encodé en UTF-8`);

  // Whitespace control would make the rendered text differ from the one checked here.
  if (/\{\{\{?~|~\}?\}\}/u.test(source)) fail('Contrôle des espaces interdit', 'Retirez les tildes {{~ et ~}}');

  let program: hbs.AST.Program;
  try {
    program = Handlebars.parseWithoutProcessing(source);
  } catch (error) {
    const problem = syntaxError(error);
    fail(problem.label, problem.detail);
    return result(fields);
  }
  /**
   * A field the template may read where it is: in a loop over a list (`list`), the fields of its items alone; elsewhere, the
   * fields of the catalogue, and in an invoice, a quote or a contract none of the recovery (they would print empty).
   */
  const knownField = (expression: hbs.AST.Expression, line: number, shown: string, list: string | null): string | null => {
    const path = expression as hbs.AST.PathExpression;
    // `{{@root.dossier.reference}}` (14/12/2026): a field of the document named from inside a loop, checked as written outside it.
    const rooted = path.type === 'PathExpression' && path.data && path.depth === 0 && path.parts[0] === 'root' && path.parts.length > 1;
    if (rooted) {
      const code = path.parts.slice(1).join('.');
      if (!MERGE_FIELD_CODES.includes(code) || ITEM_FIELDS.has(code)) {
        const guess = closest(code);
        fail(`Champ inconnu, ligne ${line}`, `{{${path.original}}}${guess ? ` : vouliez-vous dire {{@root.${guess}}} ?` : ' : ce champ n’existe pas'}`);
        return null;
      }
      return knownField({ ...path, data: false, parts: path.parts.slice(1), original: code } as hbs.AST.PathExpression, line, shown, null);
    }
    const plain = path.type === 'PathExpression' && !path.data && path.depth === 0;
    if (plain && list && (LIST_FIELDS[list] ?? []).includes(path.original)) return path.original;
    if (plain && list && MERGE_FIELD_CODES.includes(path.original)) {
      fail(
        `Champ hors de la liste, ligne ${line}`,
        `Entre {{#each ${list}}} et {{/each}}, seuls ${asCode(LIST_FIELDS[list] ?? [])} sont permis : pour {{${path.original}}}, écrivez {{@root.${path.original}}}, ou placez-le hors de la boucle`,
      );
      return null;
    }
    if (plain && !list && ITEM_FIELDS.has(path.original)) {
      const owner = Object.keys(LIST_FIELDS).find((key) => LIST_FIELDS[key]!.includes(path.original)) ?? '';
      fail(`Champ de liste hors de sa boucle, ligne ${line}`, `{{${path.original}}} s’écrit entre {{#each ${owner}}} et {{/each}}`);
      return null;
    }
    if (!plain || !MERGE_FIELD_CODES.includes(path.original)) {
      const code = path.type === 'PathExpression' ? path.original : shown;
      const guess = closest(code);
      fail(
        `Champ inconnu, ligne ${line}`,
        `{{${code}}}${guess ? ` : vouliez-vous dire {{${guess}}} ?` : ' : ce champ n’existe pas ; la liste des champs est dans Paramètres › Champs de fusion'}`,
      );
      return null;
    }
    if (path.original === ACCESS_CODE && template.kind !== 'LETTER') {
      fail(`Code d’accès interdit, ligne ${line}`, 'Le code d’accès n’est pas autorisé dans un modèle importé de ce type');
      return null;
    }
    if (template.category === 'BILLING' && SCOPE_OF.get(path.original) === 'Recouvrement') {
      fail(`Champ du recouvrement, ligne ${line}`, `{{${path.original}}} n’a pas de valeur dans une facture, un devis ou un contrat`);
      return null;
    }
    return path.original;
  };
  const lines = source.split('\n');
  /** Character that follows a field: the link to the portal must fill the whole attribute. */
  const afterField = (node: Node) => lines[node.loc.end.line - 1]?.[node.loc.end.column];
  const simple = (node: { params: unknown[]; hash?: hbs.AST.Hash }) => node.params.length === 0 && !node.hash?.pairs.length;
  let html = '';
  const family = sms ? 'SMS' : template.category;
  const walk = (body: Node[], root: boolean, list: string | null) => {
    for (const node of body) {
      const line = node.loc.start.line;
      switch (node.type) {
        case 'ContentStatement':
          html += (node as hbs.AST.ContentStatement).original;
          break;
        case 'CommentStatement':
          // A comment shows nothing, and hides no markup either: it would reach the preview as it is.
          if (/[<>]/u.test((node as hbs.AST.CommentStatement).value)) fail(`Commentaire refusé, ligne ${line}`, 'Un commentaire ne contient aucune balise');
          html += BLOCK + '\n'.repeat(node.loc.end.line - line);
          break;
        case 'MustacheStatement': {
          const mustache = node as hbs.AST.MustacheStatement;
          const written = (lines[line - 1] ?? '').slice(node.loc.start.column);
          if (!mustache.escaped || /^\{\{~?[{&]/u.test(written)) {
            fail(`Champ non protégé, ligne ${line}`, 'Utilisez deux accolades');
            break;
          }
          if (!simple(mustache)) fail(`Champ inconnu, ligne ${line}`, 'Un champ ne prend aucun paramètre');
          const code = knownField(mustache.path as hbs.AST.Expression, line, 'expression', list);
          // A list is walked through, never written as a value.
          if (code && code in LIST_FIELDS) fail(`Liste écrite comme un champ, ligne ${line}`, `{{${code}}} se lit avec {{#each ${code}}}…{{/each}}`);
          else if (code) {
            fields.add(code);
            if (root) always.add(code);
            // The only field allowed inside a tag: the link to the debtors' portal.
            html +=
              code === 'paiement.lien' && /<a(?:\s+[a-z-]+="[^"]*")*\s+href="$/u.test(html) && afterField(node) === '"' ? 'https://paiement.legarec.fr' : FIELD;
          }
          break;
        }
        case 'PartialStatement': {
          const partial = node as hbs.AST.PartialStatement;
          const name = partial.name.type === 'PathExpression' ? (partial.name as hbs.AST.PathExpression).original : '';
          if (!MANDATORY_BLOCKS.some((item) => item.code === name) || !simple(partial)) fail(`Bloc inconnu, ligne ${line}`, `{{> ${name || '?'}}}`);
          else if (!(BLOCKS_OF[family] as readonly string[]).includes(name)) fail(`Bloc non prévu pour ce modèle, ligne ${line}`, `{{> ${name}}}`);
          else if (root) blocks.add(name);
          html += BLOCK;
          break;
        }
        case 'BlockStatement': {
          const block = node as hbs.AST.BlockStatement;
          const helper = block.path.type === 'PathExpression' ? block.path.original : '';
          if (!BLOCK_HELPERS.has(helper) || block.params.length !== 1 || block.hash?.pairs.length || block.program.blockParams?.length) {
            fail(`Bloc inconnu, ligne ${line}`, `{{#${helper || '?'}}}`);
            break;
          }
          const over = knownField(block.params[0]!, line, 'expression', list);
          html += BLOCK;
          // In a loop over a list, the fields of its items; its {{else}} (an empty list) reads those around it.
          walk(block.program.body, false, helper === 'each' && over && over in LIST_FIELDS ? over : list);
          html += BLOCK;
          if (block.inverse) walk(block.inverse.body, false, list);
          html += BLOCK;
          break;
        }
        default:
          fail(`Instruction interdite, ligne ${line}`, node.type);
      }
    }
  };
  walk(program.body, true, null);
  if (errors.every((item) => !/^(Champ|Bloc|Code|Liste)/u.test(item.label)))
    pass(`${fields.size} champ${fields.size > 1 ? 's' : ''} de fusion reconnu${fields.size > 1 ? 's' : ''}`);

  // An invoice, a quote or a contract has its header too (logo, issuer, client): both blocks are fixed (13/12/2026).
  for (const required of new Set([...(template.category === 'BILLING' ? ['en_tete'] : []), template.block])) {
    if (blocks.has(required)) pass('Bloc imposé présent', `{{> ${required}}}`);
    else fail('Bloc imposé absent', `{{> ${required}}} doit figurer dans le fichier, hors de toute condition`);
  }

  const problem = sms ? (/<[a-z!/]/iu.test(html) ? { index: html.search(/<[a-z!/]/iu), found: 'balise HTML' } : null) : scanHtml(html);
  if (problem) {
    const said = htmlProblem(problem.found);
    fail(`${said.label}, ligne ${lineOf(html, problem.index)}`, said.detail);
  } else pass('Aucun script, formulaire ni ressource externe');

  if (template.isReminder) {
    const missing = FIRST_LETTER.filter((code) => !always.has(code));
    if (missing.length > 0) fail('Rappel du premier courrier absent', `Ajoutez ${missing.map((code) => `{{${code}}}`).join(' et ')}, hors de toute condition`);
    else pass('Référence et date du premier courrier présentes');
  }
  if (template.category === 'COLLECTION') {
    const plain = html
      .replace(/<[^>]*>|[\uE000\uE001]/gu, '')
      .replace(/&nbsp;|&#160;|\u00a0|\u202f/giu, ' ')
      .replace(/&(?:shy|zwnj|zwj);|[\u00ad\u200b-\u200d]/giu, '')
      .replace(/\s+/gu, ' ');
    const terms = [...new Set([...plain.matchAll(BAILIFF_TERMS)].map((match) => match[0].toLowerCase()))];
    if (terms.length > 0)
      warnings.push({
        level: 'WARNING',
        label: 'Termes proches d’un acte de commissaire de justice',
        detail: `${terms.join(', ')} : à valider avant de soumettre`,
      });
  }
  if (sms) {
    const measure = measureSms(html.replace(/[\uE000\uE001]/gu, ''));
    if (measure.unicode)
      warnings.push({ level: 'WARNING', label: 'SMS limité à 70 caractères', detail: `Caractères en cause : ${measure.unicodeChars.join(' ')}` });
  }
  return result(fields);
}
