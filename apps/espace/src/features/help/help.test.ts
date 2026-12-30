import { firmGroups, technicalGroups } from '@legarec/contracts';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ARTICLES, CATEGORIES, articleLinks } from './articles';

/** Vitest runs from the root of the repository. The routes of the espace, read from App.tsx: `<Route path="debiteurs/:id" …>`. */
const app = readFileSync(resolve(process.cwd(), 'apps/espace/src/app/App.tsx'), 'utf8');
const routes = [...app.matchAll(/<Route\s+(?:index\s)?[^>]*?path="([^"]+)"/gu)].map((match) => `/${(match[1] ?? '').replace(/^\//u, '')}`).concat('/');
/** The screens of the mockup (scripts/ecrans.json) and those made since (e2e/extra.json): every link must lead to one of their parts. */
const screens = ['scripts/ecrans.json', 'e2e/extra.json'].flatMap((file) =>
  Object.values(JSON.parse(readFileSync(resolve(process.cwd(), file), 'utf8')) as Record<string, { app?: string; route?: string }>),
);
const espace = screens.flatMap((item) => (item.app === 'espace' && item.route ? [item.route] : []));
const sections = new Set([...firmGroups(), ...technicalGroups()].flatMap((group) => group.items.map((item) => item.id)));

const matchesRoute = (path: string) =>
  routes.some((route) => {
    const parts = route.split('/');
    const asked = path.split('/');
    return parts.length === asked.length && parts.every((part, index) => part.startsWith(':') || part === asked[index]);
  });

function check(href: string) {
  const [path = ''] = href.split(/[?#]/u);
  if (path.startsWith('/aide/')) return ARTICLES.some((item) => `/aide/${item.slug}` === path) ? null : `article inconnu : ${href}`;
  if (!matchesRoute(path)) return `aucune route de l’espace : ${href}`;
  const first = `/${path.split('/')[1] ?? ''}`;
  if (!espace.some((route) => route === path || route === first || route.startsWith(`${first}/`))) return `hors de scripts/ecrans.json : ${href}`;
  const section = /^\/parametres\/(?:techniques\/)?([^/]+)$/u.exec(path)?.[1];
  if (section && !['techniques', 'champs-de-fusion'].includes(section) && !sections.has(section)) return `section de Paramètres inconnue : ${href}`;
  return null;
}

describe('centre d’aide', () => {
  it('chaque thème a au moins un article, et chaque article un thème', () => {
    for (const category of CATEGORIES)
      expect(
        ARTICLES.some((item) => item.category === category.id),
        category.label,
      ).toBe(true);
    for (const article of ARTICLES)
      expect(
        CATEGORIES.some((item) => item.id === article.category),
        article.slug,
      ).toBe(true);
  });

  it('chaque article a un identifiant unique, des sections et une date de mise à jour', () => {
    expect(new Set(ARTICLES.map((item) => item.slug)).size).toBe(ARTICLES.length);
    for (const article of ARTICLES) {
      expect(article.sections.length, article.slug).toBeGreaterThan(0);
      expect(article.updated, article.slug).toMatch(/^\d{2}\/\d{2}\/\d{4}$/u);
      expect(new Set(article.sections.map((section) => section.id)).size, article.slug).toBe(article.sections.length);
    }
  });

  it('chaque lien d’article mène à un écran existant ou à un autre article', () => {
    const errors = ARTICLES.flatMap((article) =>
      [...article.screens.map((screen) => screen.href), ...articleLinks(article), ...article.related.map((slug) => `/aide/${slug}`)].flatMap(
        (href) => check(href) ?? [],
      ),
    );
    expect(errors).toEqual([]);
  });

  it('refuse un lien vers une route qui n’existe pas', () => {
    expect(check('/debiteurs/import')).toBeNull();
    expect(check('/parametres/regles')).toBeNull();
    expect(check('/inexistant')).not.toBeNull();
    expect(check('/parametres/inconnu')).not.toBeNull();
    expect(check('/aide/inconnu')).not.toBeNull();
  });
});
