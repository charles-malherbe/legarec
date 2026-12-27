import { describe, expect, it } from 'vitest';
import { beyondBar, creationsOf, hasActions, menuOf, shownCount, spoken } from './menu';

const officer = { userId: 'u1', role: 'CLAIMS_OFFICER' as const, activeDelegations: [] };
const director = { ...officer, role: 'DIRECTOR' as const };
const counts = { teamOnline: 2, remindersToday: 0, litigationUrgent: 0, callQueue: 5, unreadEmails: 1, unreadSms: 0 };
const titles = (user: Parameters<typeof menuOf>[0]) => menuOf(user).map(({ title }) => title);

describe('menu', () => {
  it('shows the money only to who may read it', () => {
    expect(titles(officer)).toEqual(['Portefeuille', 'Recouvrement', 'Communication', 'Cabinet']);
    expect(titles(director)).toEqual(['Portefeuille', 'Recouvrement', 'Communication', 'Finances', 'Cabinet']);
  });
  it('opens the money to the manager who holds the delegation', () => {
    expect(titles({ ...officer, role: 'COLLECTION_MANAGER' })).not.toContain('Finances');
    expect(titles({ ...officer, role: 'COLLECTION_MANAGER', activeDelegations: ['ADMINISTRATIVE'] })).toContain('Finances');
  });
  it('offers to create only what the role may open', () => {
    expect(creationsOf(officer).map(({ label }) => label)).toEqual(['Courrier']);
    expect(creationsOf({ ...officer, role: 'COLLECTION_MANAGER' })).toHaveLength(3);
    expect(creationsOf(director)).toHaveLength(4);
  });
  it('is gold only for what waits for an action', () => {
    expect(hasActions(menuOf(officer, counts))).toBe(false);
    expect(hasActions(menuOf(officer, { ...counts, remindersToday: 3 }))).toBe(true);
  });
  it('leaves out of the page « Menu » what the bar at the bottom opens', () => {
    const labels = beyondBar(menuOf(officer, { ...counts, remindersToday: 3, litigationUrgent: 0 })).flatMap(({ items }) => items.map(({ label }) => label));
    expect(labels).toEqual([
      'Créanciers',
      'Appels',
      'Échéanciers',
      'Contentieux',
      'Suivi des courriers',
      'Tous les documents',
      'Rapports',
      'Paramètres',
      'Aide',
    ]);
    // The reminders of the day are on their own tab: the dot of « Menu » is for the rest.
    expect(hasActions(beyondBar(menuOf(officer, { ...counts, remindersToday: 3 })))).toBe(false);
    expect(hasActions(beyondBar(menuOf(officer, { ...counts, litigationUrgent: 1 })))).toBe(true);
  });
  it('says its counter aloud, and no counter of nothing', () => {
    const [reminders, calls] = menuOf(officer, counts)[1]!.items;
    expect(reminders!.count).toBeUndefined();
    expect(spoken(calls!)).toContain('Appels, 5 appels en file');
    expect(shownCount(120)).toBe('99+');
  });
});
