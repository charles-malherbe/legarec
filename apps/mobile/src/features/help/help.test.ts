import type { ServiceStatus } from '@legarec/contracts';
import { describe, expect, it } from 'vitest';
import { routeOf } from '../../lib/cases';
import { ARTICLES, articleLinks, articlesOf, CATEGORIES, CATEGORY_ICONS, found, partsOf, toneOf } from './search';
import { byFamily, summaryOf } from './services';

describe('articles', () => {
  it('are those of the web portal, each theme with its icon and its tone', () => {
    for (const category of CATEGORIES) {
      expect(articlesOf(category.id).length).toBeGreaterThan(0);
      expect(CATEGORY_ICONS[category.icon]).toBeTruthy();
      expect(['neutral', 'success', 'warning', 'danger', 'info', 'violet', 'teal', 'marine']).toContain(toneOf(category));
    }
  });
  it('are found by every word, a title first', () => {
    expect(found('').every((article) => article.popular)).toBe(true);
    expect(found('', 'billing')).toEqual(articlesOf('billing'));
    const results = found('echeancier');
    expect(results.length).toBeGreaterThan(1);
    const titled = results.map(({ title }) => title.toLowerCase().includes('échéancier'));
    expect(titled[0]).toBe(true);
    expect(titled.lastIndexOf(true)).toBeLessThan(titled.includes(false) ? titled.indexOf(false) : titled.length);
    expect(found('zzz-introuvable')).toEqual([]);
  });
  it('turn their links into parts, and leave no mark in the text', () => {
    expect(partsOf('Voir [Relances](/relances), puis [Aide](/aide).')).toEqual([
      { text: 'Voir ' },
      { text: 'Relances', href: '/relances' },
      { text: ', puis ' },
      { text: 'Aide', href: '/aide' },
      { text: '.' },
    ]);
    expect(partsOf('Sans lien')).toEqual([{ text: 'Sans lien' }]);
  });
  it('lead to each other inside the application', () => {
    const inside = ARTICLES.flatMap(articleLinks).filter((href) => href.startsWith('/aide'));
    expect(inside.length).toBeGreaterThan(0);
    expect(inside.filter((href) => routeOf(href) === null)).toEqual([]);
    expect(routeOf('/aide/statuts-dossier#fiche')).toBe('/aide/statuts-dossier?ancre=fiche');
  });
});

describe('services', () => {
  const services: ServiceStatus[] = [
    { id: 'APP', state: 'OPERATIONAL', reason: null },
    { id: 'EMAILS', state: 'OPERATIONAL', reason: null },
    { id: 'MAILBOXES', state: 'INCIDENT', reason: 'MAILBOX_NOT_READ' },
    { id: 'LETTERS', state: 'SIMULATED', reason: 'TEST_SERVER' },
  ];
  it('starts with what must be dealt with', () => {
    expect(summaryOf(services)).toEqual({ tone: 'danger', title: '1 service en incident : Messagerie (OVH)', text: '1 simulé · 2 en service' });
    expect(byFamily(services).map(({ family, services: list }) => [family, list.map(({ id }) => id)])).toEqual([
      ['Application', ['APP']],
      ['Messages', ['MAILBOXES', 'EMAILS']],
      ['Courriers', ['LETTERS']],
    ]);
  });
  it('says that all is well only when each one is', () => {
    expect(summaryOf(services.slice(0, 2))?.title).toBe('Tous les services sont en service');
    expect(summaryOf([])).toBeNull();
  });
});
