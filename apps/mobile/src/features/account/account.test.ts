import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/client';
import { levelOf, weeksOf } from './activity';
import { checkedEntry, EMPTY, foundIn, GONE, hostOf, opened, vaultFailure } from './entries';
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

describe('vault', () => {
  const entry = {
    id: 'v1',
    kind: 'LOGIN' as const,
    name: 'Impôts',
    site: 'https://www.impots.gouv.fr/accueil',
    login: 'cabinet',
    twoFactor: false,
    updatedOn: '2026-12-24T09:00:00.000Z',
  };
  it('finds an entry by its name, its address or its login, without the accents', () => {
    for (const query of ['', 'impots', ' IMPÔTS ', 'gouv', 'Cabinet']) expect(foundIn([entry], query)).toEqual([entry]);
    expect(foundIn([entry], 'infogreffe')).toEqual([]);
    expect([hostOf(entry.site), hostOf('')]).toEqual(['impots.gouv.fr', '']);
  });
  it('completes the address, and says what to correct', () => {
    expect(checkedEntry({ ...EMPTY, name: ' Impôts ', site: 'www.impots.gouv.fr', password: ' secret ' }).body).toMatchObject({
      name: 'Impôts',
      site: 'https://www.impots.gouv.fr',
      password: ' secret ',
    });
    expect(Object.keys(checkedEntry({ ...EMPTY, site: 'https://a:b@exemple.fr' }).errors ?? {}).sort()).toEqual(['name', 'password', 'site']);
  });
  it('keeps a note without a password, and nothing of what was typed before', () => {
    expect(checkedEntry({ ...EMPTY, kind: 'NOTE', name: 'Alarme', login: 'moi', password: 'oublié', note: 'Un texte' }).body).toMatchObject({
      kind: 'NOTE',
      login: '',
      password: '',
      note: 'Un texte',
    });
    expect(Object.keys(checkedEntry({ ...EMPTY, kind: 'NOTE', name: 'Alarme' }).errors ?? {})).toEqual(['note']);
  });
  it('keeps the key of the codes for a site only, and refuses the code itself', () => {
    const site = { ...EMPTY, name: 'Greffe', password: 'secret', totp: 'gezd gnbv gy3t qojq' };
    expect(checkedEntry(site).body).toMatchObject({ totp: 'gezd gnbv gy3t qojq' });
    expect(checkedEntry({ ...site, kind: 'CODE' }).body).toMatchObject({ totp: '' });
    expect(Object.keys(checkedEntry({ ...site, totp: '123 456' }).errors ?? {})).toEqual(['totp']);
  });
  it('asks once more for a password whose answer was lost, and only then', async () => {
    const lost = vi.fn().mockRejectedValueOnce(new ApiError(409, null)).mockResolvedValue('secret');
    await expect(opened(lost)).resolves.toBe('secret');
    expect(lost).toHaveBeenCalledTimes(2);
    const refused = vi.fn().mockRejectedValue(new ApiError(403, { code: 'PROOF_REQUIRED' }));
    await expect(opened(refused)).rejects.toMatchObject({ status: 403 });
    expect(refused).toHaveBeenCalledTimes(1);
  });
  it('says why nothing was kept', () => {
    expect(vaultFailure(new ApiError(409, { code: 'VAULT_FULL' }))).toContain('300 éléments au plus');
    expect(vaultFailure(new ApiError(404, null))).toBe(GONE);
    expect(vaultFailure(new Error('network'))).toContain('ne répond pas');
  });
});
