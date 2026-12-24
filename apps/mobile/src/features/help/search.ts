import { ARTICLES, articleText, categoryLabel, type Article, type CATEGORIES, type CategoryId } from '../../../../espace/src/features/help/articles';
import { matches } from '../../lib/text';
import type { IconName } from '../../ui/icons';
import type { Tone } from '../../ui/theme';

/** The articles are those of the web portal, read from its own file: nothing of them is written twice. */
export * from '../../../../espace/src/features/help/articles';

type Category = (typeof CATEGORIES)[number];
export const CATEGORY_ICONS: Record<Category['icon'], IconName> = {
  layers: 'home',
  eye: 'eye',
  user: 'user',
  building: 'building',
  upload: 'upload',
  calendar: 'calendar',
  cheque: 'euro',
  invoice: 'wallet',
  sms: 'message',
  gavel: 'scale',
  file: 'file',
  chart: 'chart',
  shield: 'shield',
  sliders: 'sliders',
  external: 'external',
};
/** « info-bg|info-fg » of the web portal is the tone « info » of the application. */
export function toneOf({ tone }: Pick<Category, 'tone'>): Tone {
  const [bg = ''] = tone.split('|');
  return bg === 'bleu-pale' ? 'marine' : bg === 'surface-3' ? 'neutral' : (bg.replace(/-bg$/u, '') as Tone);
}
export const articlesOf = (category: CategoryId) => ARTICLES.filter((article) => article.category === category);
export const counted = (total: number) => `${total} article${total > 1 ? 's' : ''}`;

const texts = new Map<string, string>();
const textOf = (article: Article) => {
  const known = texts.get(article.slug) ?? `${article.title} ${categoryLabel(article.category)} ${articleText(article)}`;
  texts.set(article.slug, known);
  return known;
};
/** Every word is found somewhere in the article; a title that matches comes first. Nothing typed: the most read, or the whole theme. */
export function found(query: string, category?: CategoryId): Article[] {
  const list = category ? articlesOf(category) : ARTICLES;
  if (!query.trim()) return category ? list : list.filter((article) => article.popular);
  const matching = list.filter((article) => matches(query, textOf(article)));
  const titled = (article: Article) => matches(query, article.title);
  return [...matching.filter(titled), ...matching.filter((article) => !titled(article))];
}

/** `[words](/route)` is a link; the rest stays text. */
export function partsOf(text: string): { text: string; href?: string }[] {
  const parts: { text: string; href?: string }[] = [];
  let last = 0;
  for (const match of text.matchAll(/\[([^\]]+)\]\(([^)]+)\)/gu)) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    parts.push({ text: match[1]!, href: match[2]! });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
