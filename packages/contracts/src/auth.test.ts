import { describe, expect, it } from 'vitest';
import { normalizeSignInId, staffLogin, staffLoginRequest } from './auth';

describe('« Identifiant » of the espace (19/12/2026)', () => {
  it.each([
    ['jean.dupont', 'jean.dupont'],
    ['  Jean.Dupont  ', 'jean.dupont'],
    ['JÉRÔME.D’ARC', 'jerome.d-arc'],
    ["jérôme.d'arc", 'jerome.d-arc'],
    ['marie claire.dupont', 'marie-claire.dupont'],
    ['Cœur.Æsir', 'coeur.aesir'],
    ['jean.dupont2', 'jean.dupont2'],
    ['jean.-dupont-', 'jean.dupont'],
  ])('writes %j as %j', (typed, expected) => {
    expect(normalizeSignInId(typed)).toBe(expected);
  });

  it('keeps an address as an address', () => {
    expect(normalizeSignInId(' CL@Legarec.fr ')).toBe('cl@legarec.fr');
  });

  it('takes the identifier or the address, never nothing', () => {
    for (const identifier of ['camille.laurent', 'cl@legarec.fr', 'Jérôme D’Arc'])
      expect(staffLoginRequest.safeParse({ identifier, password: 'x', portal: 'espace' }).success).toBe(true);
    expect(staffLoginRequest.safeParse({ identifier: '  ', password: 'x', portal: 'espace' }).success).toBe(false);
    expect(staffLoginRequest.safeParse({ email: 'cl@legarec.fr', password: 'x', portal: 'espace' }).success).toBe(false);
  });

  it('accepts as a new identifier only what the sign-in can find again', () => {
    expect(staffLogin.parse(' Hugo.Bénali-Roux ')).toBe('hugo.benali-roux');
    for (const wrong of ['ab', 'hugo@benali', '.hugo', 'hugo.', 'a'.repeat(61)]) expect(staffLogin.safeParse(wrong).success, wrong).toBe(false);
  });
});
