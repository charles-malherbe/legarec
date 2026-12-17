import { closestOf } from './closest';

/**
 * What the checks of a transactional e-mail (`emailTemplateCheck.ts`) share: the words of a syntax error of Handlebars, a
 * strict grammar for the HTML. The templates of Paramètres › Modèles are texts with fields since 15/12/2026, checked by
 * `checkTextTemplate` (`textTemplate.ts`); the transactional e-mails keep this grammar until they are written with React
 * Email (lot 2), then this file goes.
 */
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
export { closestOf };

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

// The marks of a field or a block in the scanned text, and the markers of a preview (`templateRender.ts`): a file never carries them.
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
