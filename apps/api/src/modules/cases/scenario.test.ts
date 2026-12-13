import { firmGroups } from '@legarec/contracts';
import { describe, expect, it } from 'vitest';
import { scenarioSteps, type ScenarioFacts, type ScenarioSetting } from './scenario';

/** The steps of the catalogue, as a firm that changed nothing has them (J+60, the formal notice, off). */
const CATALOGUE: ScenarioSetting[] = firmGroups()
  .flatMap((group) => group.items)
  .find((item) => item.id === 'scenarios')!
  .blocks.find((block) => block.id === 'steps')!
  .fields.flatMap((field) => (field.kind === 'switch' ? [{ id: field.id, label: field.label, checked: field.checked }] : []));
const ALL_ON = CATALOGUE.map((step) => ({ ...step, checked: true }));

const facts = (some: Partial<ScenarioFacts> = {}): ScenarioFacts => ({
  today: '2026-12-13',
  openedOn: '2026-11-02',
  oldestDue: '2026-10-31',
  firstLetter: true,
  stopped: false,
  suspended: false,
  emails: new Map(),
  sms: null,
  call: null,
  formalNotice: null,
  ...some,
});

describe('the scenario of a case (13/12/2026)', () => {
  it('lists the steps switched on in Paramètres, counted from the oldest due date, the first not done coming next', () => {
    expect(scenarioSteps(CATALOGUE, facts({ emails: new Map([[1, '2026-11-09']]) }))).toEqual([
      { label: 'Relance n°1, rappel amiable (e-mail)', when: 'J+7 · faite le 09/11/2026', state: 'DONE' },
      { label: 'Relance SMS (SMS)', when: 'J+21 · à faire depuis le 21/11/2026', state: 'NEXT' },
      { label: 'Relance n°2, relance ferme (e-mail)', when: 'J+30 · prévue le 30/11/2026', state: 'TODO' },
      { label: 'Appel du gestionnaire', when: 'J+45 · prévue le 15/12/2026', state: 'TODO' },
    ]);
  });

  it('marks a step done only when the case proves it, never because its day has passed', () => {
    const steps = scenarioSteps(ALL_ON, facts({ emails: new Map([[2, '2026-12-01']]), sms: '2026-11-22', call: '2026-12-10', formalNotice: '2026-12-12' }));
    expect(steps.map((step) => [step.label, step.state])).toEqual([
      ['Relance n°1, rappel amiable (e-mail)', 'NEXT'],
      ['Relance SMS (SMS)', 'DONE'],
      ['Relance n°2, relance ferme (e-mail)', 'DONE'],
      ['Appel du gestionnaire', 'DONE'],
      ['Mise en demeure (LRAR)', 'DONE'],
    ]);
    // A formal notice sent by e-mail (level 3) proves the last step as well.
    expect(scenarioSteps(ALL_ON, facts({ emails: new Map([[3, '2026-12-05']]) })).at(-1)).toEqual({
      label: 'Mise en demeure (LRAR)',
      when: 'J+60 · faite le 05/12/2026',
      state: 'DONE',
    });
  });

  it('keeps the reminder before the due date only for a case opened before it', () => {
    expect(scenarioSteps(ALL_ON, facts()).map((step) => step.label)).not.toContain('Rappel avant échéance (e-mail)');
    expect(scenarioSteps(ALL_ON, facts({ openedOn: '2026-10-20', oldestDue: '2026-10-31', today: '2026-10-25' }))[0]).toEqual({
      label: 'Rappel avant échéance (e-mail)',
      when: 'J−3 · prévue le 28/10/2026',
      state: 'NEXT',
    });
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
        CATALOGUE.map((step) => ({ ...step, checked: false })),
        facts(),
      ),
    ).toEqual([]);
  });
});
