import { SERVICE_SECRETS, type SecretItem, type SettingField, type SettingTable } from '@legarec/contracts';
import { describe, expect, it } from 'vitest';
import { budgetEuros, budgetFigure, budgetUse, decisionOf, groupsOf } from './ai';
import { auditRows, peopleOf } from './audit';
import { changesOf, limitOptions, questionOf } from './form';
import { parseRate, percent, semesterLabel, semesters } from './rates';
import { checkedScenario, dayValue, draftOf } from './scenarios';
import { keyState, secretRows } from './secrets';

const field = (id: string, more: Partial<SettingField> = {}): SettingField =>
  ({ id, label: id, kind: 'text', value: '', checked: false, description: '', options: [], locked: false, ...more }) as SettingField;
const plain = (text: string) => text.replace(/[\u00a0\u202f]/gu, ' ');

describe('the form of a section', () => {
  const fields = [field('days', { value: '3' }), field('auto', { kind: 'switch', checked: true })];
  it('keeps only what differs from what is saved, with the former values', () => {
    expect(changesOf(fields, { days: '5', auto: true, other: 'x' })).toEqual({ changed: { days: '5' }, former: { days: '3' } });
  });
  it('saves an ordinary setting without a question, and offers to undo it', () => {
    expect(questionOf('firm', 'regles', fields, { days: '5' })).toEqual({ question: null, undoable: true });
  });
  it('asks before the bank details change, naming each value, and gives no way to undo', () => {
    const { question, undoable } = questionOf('firm', 'cabinet', [field('iban', { label: 'IBAN' })], { iban: 'FR76' });
    expect(question).toMatchObject({ tone: 'danger', title: 'Modifier les identifiants du cabinet ?', details: [{ k: 'IBAN', v: 'FR76' }] });
    expect(undoable).toBe(false);
  });
  it('asks before Legarec closes for maintenance', () => {
    const { question } = questionOf('techniques', 'maintenance', [field('enabled', { kind: 'switch' })], { enabled: true });
    expect(question).toMatchObject({ tone: 'danger', confirmLabel: 'Activer le mode maintenance' });
  });
  it('asks before a service goes to production', () => {
    const { question, undoable } = questionOf('techniques', 'smspartner', [field('mode', { value: 'Simulé' })], { mode: 'Production' });
    expect(question?.tone).toBe('danger');
    expect(undoable).toBe(false);
  });
  it('says the unit of a contact limit', () => {
    expect(limitOptions(field('sms', { options: ['10', '2'], description: 'Par débiteur et par mois' }))).toEqual([
      { value: '2', label: '2 par mois' },
      { value: '10', label: '10 par mois' },
    ]);
  });
});

describe('the keys of the services', () => {
  const [first, second] = Object.keys(SERVICE_SECRETS) as (keyof typeof SERVICE_SECRETS)[];
  const saved = (name: string, status: SecretItem['status'] = 'VALID') => ({ id: name, name, service: name, status, internal: false }) as SecretItem;
  it('lists the saved keys and the missing ones, in the order of the catalogue', () => {
    const { rows, active, missing } = secretRows([saved(second!), saved(first!, 'REVOKED')]);
    expect(rows[0]).toMatchObject({ name: first, item: null });
    expect(rows[1]).toMatchObject({ name: second, item: { name: second } });
    expect({ active, missing }).toEqual({ active: 1, missing: Object.keys(SERVICE_SECRETS).length - 1 });
  });
  it('says whether what a service needs is there', () => {
    expect(keyState([saved(first!), saved(second!)], [first!, second!], true).state).toBe('Enregistrée');
    expect(keyState([saved(first!)], [first!, second!], true)).toEqual({ state: 'Incomplet', tone: 'warning' });
    expect(keyState([], [first!], false)).toEqual({ state: 'Non saisie', tone: 'neutral' });
  });
});

describe('the assistant', () => {
  it('warns from 80 % of the budget and pauses from 100 %', () => {
    expect([budgetUse(100, 79).tone, budgetUse(100, 80).tone, budgetUse(100, 100).tone]).toEqual(['success', 'warning', 'danger']);
    expect(plain(budgetEuros(40_000_000))).toBe('40 €');
    expect(budgetFigure(0, { monthSpentMicro: 0 } as never).tone).toBe('danger');
  });
  it('puts a feature of no group under the others', () => {
    expect(groupsOf([field('ia1'), field('ia99')]).map((group) => group.label)).toEqual(['Appels, e-mails et SMS', 'Autres fonctions']);
  });
  it('says what was decided, or why nothing was suggested', () => {
    expect(decisionOf({ outcome: 'SUGGESTED', decision: 'ACCEPTED' } as never).tone).toBe('success');
    expect(decisionOf({ outcome: 'FAILED', decision: 'PENDING' } as never).tone).toBe('danger');
  });
});

describe('the rates', () => {
  it('reads a rate typed with a comma or a point', () => {
    expect([parseRate('2,15'), parseRate('2.1 %'), parseRate('10'), parseRate('deux')]).toEqual([215, 210, 1000, null]);
    expect(plain(percent(215))).toBe('2,15 %');
  });
  it('offers the semester before, the current one and the next two', () => {
    expect(semesters('2026-12-24')).toEqual(['2026-01-01', '2026-07-01', '2027-01-01', '2027-07-01']);
    expect(semesterLabel('2027-01-01')).toBe('1er semestre 2027');
  });
});

describe('the scenarios', () => {
  it('reads a day before or after the due date', () => {
    expect([dayValue('7'), dayValue('−3'), dayValue('+21')]).toEqual([7, -3, 21]);
    expect(dayValue('J+7')).toBeNaN();
  });
  it('says what is wrong under its field', () => {
    const draft = draftOf(null);
    const { body, problems } = checkedScenario(draft);
    expect(body).toBeNull();
    expect(Object.keys(problems)).toEqual(expect.arrayContaining(['name', `${draft.steps[0]!.key}.title`]));
  });
});

describe('the audit journal', () => {
  const table = {
    rows: [
      ['24/12', 'Alice', '', 'Connexion', ''],
      ['24/12', { text: 'Bruno', tone: 'info' }, '', 'Échéancier soumis à validation', ''],
    ],
  } as unknown as SettingTable;
  it('filters by person and by kind', () => {
    expect(peopleOf(table)).toEqual(['Alice', 'Bruno']);
    expect(auditRows(table, 'Bruno', '')).toHaveLength(1);
    expect(auditRows(table, '', 'Validations')).toHaveLength(1);
    expect(auditRows(table, 'Alice', 'Validations')).toHaveLength(0);
  });
});
