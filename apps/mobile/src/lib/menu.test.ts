import { describe, expect, it } from 'vitest';
import { creationsOf, hasActions, menuOf, shownCount, spoken } from './menu';

const officer = { userId: 'u1', role: 'CLAIMS_OFFICER' as const, activeDelegations: [] };
const director = { ...officer, role: 'DIRECTOR' as const };
const counts = { teamOnline: 2, remindersToday: 0, litigationUrgent: 0, callQueue: 5, unreadEmails: 1, unreadSms: 0 };
const titles = (user: Parameters<typeof menuOf>[0]) => menuOf(user).map(({ title }) => title);

describe('menu', () => {
  it('shows the money only to who may read it', () => {
    expect(titles(officer)).toEqual(['Recouvrement', 'Communication', 'Cabinet']);
    expect(titles(director)).toEqual(['Recouvrement', 'Communication', 'Finances', 'Cabinet']);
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
  it('says its counter aloud, and no counter of nothing', () => {
    const [reminders, calls] = menuOf(officer, counts)[0]!.items;
    expect(reminders!.count).toBeUndefined();
    expect(spoken(calls!)).toContain('Appels, 5 appels en file');
    expect(shownCount(120)).toBe('99+');
  });
});
