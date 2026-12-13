import type { ScenarioStep } from '@legarec/contracts';
import { describe, expect, it } from 'vitest';
import { scenarioSteps, type ScenarioFacts } from './scenario';

/** The steps of the scenarios of the catalogue, as a firm that changed nothing has them (J+60, the formal notice, off). */
const CATALOGUE: ScenarioStep[] = [
  { day: -3, channel: 'EMAIL', title: 'Rappel avant échéance', active: true },
  { day: 7, channel: 'EMAIL', title: 'Relance n°1, rappel amiable', active: true },
  { day: 21, channel: 'SMS', title: 'Relance SMS', active: true },
  { day: 30, channel: 'EMAIL', title: 'Relance n°2, relance ferme', active: true },
  { day: 45, channel: 'CALL', title: 'Appel du gestionnaire', active: true },
  { day: 60, channel: 'REGISTERED_LETTER', title: 'Mise en demeure', active: false },
];
const ALL_ON = CATALOGUE.map((step) => ({ ...step, active: true }));

const facts = (some: Partial<ScenarioFacts> = {}): ScenarioFacts => ({
  today: '2026-12-13',
  openedOn: '2026-11-02',
  oldestDue: '2026-10-31',
  firstLetter: true,
  stopped: false,
  suspended: false,
  emails: new Map(),
  sms: [],
  calls: [],
  letters: [],
  formalNotice: null,
  ...some,
});

describe('the scenario of a case (13/12/2026)', () => {
  it('lists the active steps of its scenario, counted from the oldest due date, the first not done coming next', () => {
    expect(scenarioSteps(CATALOGUE, facts({ emails: new Map([[1, '2026-11-09']]) }))).toEqual([
      { label: 'Relance n°1, rappel amiable (e-mail)', when: 'J+7 · faite le 09/11/2026', state: 'DONE' },
      { label: 'Relance SMS', when: 'J+21 · à faire depuis le 21/11/2026', state: 'NEXT' },
      { label: 'Relance n°2, relance ferme (e-mail)', when: 'J+30 · prévue le 30/11/2026', state: 'TODO' },
      { label: 'Appel du gestionnaire', when: 'J+45 · prévue le 15/12/2026', state: 'TODO' },
    ]);
  });

  it('marks a step done only when the case proves it, channel by channel, never because its day has passed', () => {
    const steps = scenarioSteps(
      ALL_ON,
      facts({ emails: new Map([[2, '2026-12-01']]), sms: ['2026-11-22'], calls: ['2026-12-10'], formalNotice: '2026-12-12' }),
    );
    expect(steps.map((step) => [step.label, step.state, step.when])).toEqual([
      // The friendly reminder never left: the e-mail of level 2 proves the second e-mail step, not the first one.
      ['Relance n°1, rappel amiable (e-mail)', 'NEXT', 'J+7 · à faire depuis le 07/11/2026'],
      ['Relance SMS', 'DONE', 'J+21 · faite le 22/11/2026'],
      ['Relance n°2, relance ferme (e-mail)', 'DONE', 'J+30 · faite le 01/12/2026'],
      ['Appel du gestionnaire', 'DONE', 'J+45 · faite le 10/12/2026'],
      ['Mise en demeure (LRAR)', 'DONE', 'J+60 · faite le 12/12/2026'],
    ]);
  });

  it('reads a scenario of the firm in the order of its days, the k-th step of a channel proven by its k-th sending', () => {
    const own: ScenarioStep[] = [
      { day: 25, channel: 'EMAIL', title: 'Relance e-mail', active: true },
      { day: 14, channel: 'SMS', title: 'Second SMS', active: true },
      { day: 7, channel: 'SMS', title: 'Premier SMS', active: true },
      { day: 10, channel: 'CALL', title: 'Appel de courtoisie', active: false },
      { day: 20, channel: 'LETTER', title: 'Courrier simple de relance', active: true },
    ];
    expect(scenarioSteps(own, facts({ sms: ['2026-11-08'], letters: ['2026-11-21'] }))).toEqual([
      { label: 'Premier SMS', when: 'J+7 · faite le 08/11/2026', state: 'DONE' },
      { label: 'Second SMS', when: 'J+14 · à faire depuis le 14/11/2026', state: 'NEXT' },
      { label: 'Courrier simple de relance', when: 'J+20 · faite le 21/11/2026', state: 'DONE' },
      { label: 'Relance e-mail', when: 'J+25 · prévue le 25/11/2026', state: 'TODO' },
    ]);
  });

  it('keeps a step before the due date only for a case opened before it, and never shows it done', () => {
    expect(scenarioSteps(ALL_ON, facts()).map((step) => step.label)).not.toContain('Rappel avant échéance (e-mail)');
    const early = facts({ openedOn: '2026-10-20', oldestDue: '2026-10-31', today: '2026-10-25', emails: new Map([[1, '2026-10-24']]) });
    expect(scenarioSteps(ALL_ON, early).slice(0, 2)).toEqual([
      { label: 'Rappel avant échéance (e-mail)', when: 'J−3 · prévue le 28/10/2026', state: 'NEXT' },
      { label: 'Relance n°1, rappel amiable (e-mail)', when: 'J+7 · faite le 24/10/2026', state: 'DONE' },
    ]);
  });

  it('names no next step before the first letter, nor while suspended, nor once the case stopped', () => {
    expect(scenarioSteps(CATALOGUE, facts({ firstLetter: false })).every((step) => step.state === 'TODO')).toBe(true);
    const suspended = scenarioSteps(CATALOGUE, facts({ suspended: true }));
    expect(suspended.every((step) => step.state === 'TODO')).toBe(true);
    expect(suspended[0]?.when).toBe('J+7 · scénario suspendu');
    expect(suspended[1]?.when).toBe('J+21 · prévue le 21/11/2026');
    // A closed case shows what was done, and nothing to come.
    expect(scenarioSteps(CATALOGUE, facts({ stopped: true, emails: new Map([[1, '2026-11-09']]) }))).toEqual([
      { label: 'Relance n°1, rappel amiable (e-mail)', when: 'J+7 · faite le 09/11/2026', state: 'DONE' },
    ]);
  });

  it('gives no date once everything is paid, and nothing when every step is off', () => {
    expect(scenarioSteps(CATALOGUE, facts({ oldestDue: null }))[0]).toEqual({ label: 'Relance n°1, rappel amiable (e-mail)', when: 'J+7', state: 'NEXT' });
    expect(
      scenarioSteps(
        CATALOGUE.map((step) => ({ ...step, active: false })),
        facts(),
      ),
    ).toEqual([]);
  });
});
