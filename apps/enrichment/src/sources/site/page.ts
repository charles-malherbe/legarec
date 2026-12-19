import { parse, type DefaultTreeAdapterTypes } from 'parse5';

type Node = DefaultTreeAdapterTypes.Node;
type Element = DefaultTreeAdapterTypes.Element;

export interface Link {
  href: string;
  text: string;
}
/** A page, read once: the text a visitor sees, the links, the structured data. */
export interface Page {
  text: string;
  title: string;
  links: Link[];
  /** Every JSON-LD object, those of a `@graph` included. */
  data: Record<string, unknown>[];
}

/** What a page may weigh once read: beyond, it is written to tire its reader. The patterns that read it stay linear on this. */
const TEXT_MAX = 300_000;
const LINKS_MAX = 2_000;
const DATA_MAX = 200;

const HIDDEN = new Set(['script', 'style', 'noscript', 'template', 'svg', 'iframe', 'object']);
const INLINE = new Set('a abbr b bdi bdo cite code em font i ins label mark q s small span strong sub sup time u var wbr'.split(' '));

const attribute = (element: Element, name: string) => element.attrs.find((item) => item.name === name)?.value ?? '';
const children = (node: Node): Node[] => ('childNodes' in node ? node.childNodes : []);
const spaced = (text: string) =>
  text
    .replace(/[^\S\n]+/gu, ' ')
    .replace(/ ?\n[ \n]*/gu, '\n')
    .trim();

/**
 * An old French site is often in Windows-1252 and says so in its header or its first bytes. Unknown or absent: UTF-8, then
 * Windows-1252 if the bytes are not UTF-8.
 */
export function decode(body: Buffer, contentType: string | undefined): string {
  const named = /charset\s*=\s*["']?([\w-]+)/iu;
  const label = named.exec(contentType ?? '')?.[1] ?? named.exec(body.subarray(0, 2048).toString('latin1'))?.[1];
  if (label) {
    try {
      return new TextDecoder(label).decode(body);
    } catch {
      // A name nobody knows: judged on the bytes, below.
    }
  }
  try {
    // Streaming: a body cut in the middle of a letter is still UTF-8.
    return new TextDecoder('utf-8', { fatal: true }).decode(body, { stream: true });
  } catch {
    return new TextDecoder('windows-1252').decode(body);
  }
}

export function readPage(html: string): Page {
  const page: Page = { text: '', title: '', links: [], data: [] };
  const parts: string[] = [];
  // A stack, not a recursion: the depth of a page is not ours to trust.
  const stack: (Node | string)[] = [parse(html)];
  const open: { link: Link; from: number }[] = [];
  while (stack.length) {
    const node = stack.pop()!;
    if (typeof node === 'string') {
      if (node === '</a>') {
        const done = open.pop()!;
        done.link.text = spaced(parts.slice(done.from).join('')).slice(0, 300);
      } else parts.push(node);
      continue;
    }
    if (node.nodeName === '#text') {
      parts.push((node as DefaultTreeAdapterTypes.TextNode).value.replace(/\s+/gu, ' '));
      continue;
    }
    if (!('tagName' in node)) {
      stack.push(...children(node).toReversed());
      continue;
    }
    const { tagName } = node;
    if (tagName === 'script' && /^application\/ld\+json/iu.test(attribute(node, 'type'))) page.data.push(...structured(textOf(node)));
    if (HIDDEN.has(tagName)) continue;
    if (tagName === 'title') {
      page.title ||= spaced(textOf(node));
      continue;
    }
    if (tagName === 'br') {
      parts.push('\n');
      continue;
    }
    const block = !INLINE.has(tagName);
    if (block) {
      parts.push('\n');
      stack.push('\n');
    }
    if (tagName === 'a' && attribute(node, 'href') && page.links.length < LINKS_MAX) {
      const link = { href: attribute(node, 'href').trim().slice(0, 2_000), text: '' };
      page.links.push(link);
      open.push({ link, from: parts.length });
      stack.push('</a>');
    }
    stack.push(...children(node).toReversed());
  }
  page.text = spaced(parts.join('')).slice(0, TEXT_MAX);
  page.data.splice(DATA_MAX);
  return page;
}

function textOf(element: Element): string {
  return children(element)
    .map((node) => (node.nodeName === '#text' ? (node as DefaultTreeAdapterTypes.TextNode).value : ''))
    .join('');
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function structured(text: string): Record<string, unknown>[] {
  try {
    const value = JSON.parse(text) as unknown;
    return (Array.isArray(value) ? value : [value])
      .filter(isObject)
      .flatMap((item) => [item, ...(Array.isArray(item['@graph']) ? item['@graph'].filter(isObject) : [])]);
  } catch {
    // Badly written on the site: the text of the page remains.
    return [];
  }
}
