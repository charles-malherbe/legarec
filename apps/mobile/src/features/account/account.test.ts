import { describe, expect, it } from 'vitest';
import { ApiError } from '../../lib/client';
import { levelOf, weeksOf } from './activity';
import { passwordErrors, rulesOf } from './password';

describe('password', () => {
  const met = (next: string, again = next) => rulesOf('prenom.nom@legarec.fr', next, again).map(([, done]) => done);
  it('ticks each rule as it is typed', () => {
    expect(met('')).toEqual([false, false, false, false, false]);
    expect(met('prenom.nom')).toEqual([false, false, true, false, true]);
    expect(met('cheval-pile-42')).toEqual([true, true, true, true, true]);
    expect(met('cheval-pile-42', 'cheval')).toEqual([true, true, true, true, false]);
  });
  it('says a refusal under the field it is about', () => {
    expect(passwordErrors(new ApiError(422, { code: 'INVALID_CREDENTIALS' }))).toEqual({ current: 'Mot de passe actuel incorrect.' });
    expect(passwordErrors(new ApiError(422, { code: 'INVALID' })).next).toContain('adresse e-mail');
    expect(passwordErrors(new ApiError(423, null)).current).toContain('15 minutes');
    expect(passwordErrors(new ApiError(401, null))).toEqual({});
    expect(passwordErrors(new Error('network')).current).toContain('ne répond pas');
  });
});

describe('activity', () => {
  it('starts each week on Monday, and names a month once', () => {
    // A Wednesday to the Sunday of the next week.
    const weeks = weeksOf('2026-11-25', '2026-12-06');
    expect(weeks.map(({ days }) => days)).toEqual([
      [null, null, '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'],
      ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'],
    ]);
    expect(weeks.map(({ month }) => month)).toEqual(['nov.', '']);
  });
  it('is the darkest on the busiest day', () => {
    expect([0, 1, 5, 6, 20].map((value) => levelOf(value, 20))).toEqual([0, 1, 1, 2, 4]);
    expect(levelOf(0, 0)).toBe(0);
  });
});
