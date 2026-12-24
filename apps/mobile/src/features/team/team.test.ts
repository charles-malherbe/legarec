import type { Agent, Member } from '@legarec/contracts';
import { describe, expect, it } from 'vitest';
import { activityFigures, addressProblem, agentFacts, byMonth, goalText, isOfKind, memberFigures, rightsOn, type Team } from './team';

const agent = {
  id: 'cl',
  calls: 10,
  goal: 40,
  reached: 5,
  promises: 2,
  promisedAmount: 100_000,
  cashed: 50_000,
  average: '3 min',
  book: '24 dossiers',
} as Agent;
const team = (more: Partial<Team>): Team => ({ agents: [agent], calls: [], callsTotal: 0, alerts: [], ...more });
const member = (more: Partial<Member>) =>
  ({ role: 'CLAIMS_OFFICER', status: 'ACTIVE', twoFactor: true, twoFactorRequired: false, creditor: null, ...more }) as Member;

describe('team', () => {
  it('never shows as known what only the telephony knows', () => {
    const values = (more: Partial<Team>) => activityFigures(team(more), 'day').map(({ value }) => value);
    expect(values({ telephony: true, summary: { promisesKept: 80, averageDuration: '4 min' } }).slice(0, 2)).toEqual(['10 / 40', '50 %']);
    expect(values({}).filter((value) => value === '—')).toHaveLength(4);
    expect(values({ promises: true }).filter((value) => value === '—')).toHaveLength(3);
    expect(agentFacts(agent, team({})).map(({ label }) => label)).toEqual(['Portefeuille suivi', 'Encaissé']);
  });
  it('sets the goal of collections against the 30 days only', () => {
    const sub = (period: 'week' | 'month') => activityFigures(team({ cashGoal: 1_000_000 }), period)[3]!.sub;
    expect(sub('week')).toBe('paiements reçus sur la période');
    expect(sub('month')).toContain('objectif');
  });
  it('sorts the accounts, and counts those without a second factor', () => {
    const members = [
      member({}),
      member({ status: 'DISABLED' }),
      member({ role: 'DEVELOPER', twoFactor: false, twoFactorRequired: true }),
      member({ role: 'CREDITOR', creditor: 'Médiatel' }),
      member({ status: 'INVITED', twoFactor: false }),
    ];
    expect(members.filter((item) => isOfKind('team', item))).toHaveLength(3);
    expect(memberFigures(members).map(({ value }) => value)).toEqual(['2 / 3', '1', '1', '1']);
    expect(memberFigures(members)[2]!.sub).toBe('dont 1 obligatoire');
  });
  it('adds the activity by month, and says how far a goal is', () => {
    const day = (on: string, calls: number) => ({ day: on, calls, reminders: 1, messages: 0, payments: 0 });
    expect(byMonth({ days: [day('2026-12-02', 2), day('2026-11-30', 1), day('2026-12-01', 3)] })).toEqual([
      { label: 'Novembre 2026', total: 2 },
      { label: 'Décembre 2026', total: 7 },
    ]);
    expect(goalText({ id: 'calls', done: 3, goal: 10, percent: 30 })).toBe('3 sur 10 attendus depuis le début du mois');
  });
  it('opens on an account only what the web portal opens', () => {
    const rights = { canDisable: true, canSupport: true };
    const manager = { userId: 'cl', role: 'COLLECTION_MANAGER' as const };
    const own = member({ id: 'cl', role: 'COLLECTION_MANAGER' });
    expect(rightsOn(own, rights, manager)).toMatchObject({ roleLocked: 'Vous ne pouvez pas changer votre propre rôle.', removable: false, supported: false });
    const director = member({ id: 'md', role: 'DIRECTOR' });
    expect(rightsOn(director, rights, manager)).toMatchObject({ editable: false, supported: false, removable: false, followed: false });
    expect(rightsOn(member({ id: 'ah' }), rights, manager)).toMatchObject({ roleLocked: '', removable: true, resets: false, followed: true });
    expect(rightsOn(member({ id: 'ah' }), { canDisable: false, canSupport: false }, manager).removable).toBe(false);
  });
  it('refuses an address that is not the one of a person', () => {
    expect(addressProblem('cl@legarec.fr', false)).toBeUndefined();
    expect(addressProblem('dpo@legarec.fr', false)).toContain('réservée');
    expect(addressProblem('cl@gmail.com', false)).toContain('@legarec.fr attendue');
    expect(addressProblem('cl@gmail.com', true)).toBeUndefined();
  });
});
