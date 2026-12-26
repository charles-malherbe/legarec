import { describe, expect, it } from 'vitest';
import { generatePassword, siteAddress, vaultEntryBody } from './personalVault';

const ENTRY = { name: 'Impôts', site: 'https://www.impots.gouv.fr', login: 'cabinet', password: ' mot de passe ', note: '' };

describe('the entry of a vault', () => {
  it('keeps the password as typed, spaces included', () => {
    expect(vaultEntryBody.parse(ENTRY).password).toBe(' mot de passe ');
  });
  it.each(['', 'https://www.impots.gouv.fr/connexion?a=1', 'http://intranet.legarec.fr:8080'])('accepts the site « %s »', (site) => {
    expect(vaultEntryBody.safeParse({ ...ENTRY, site }).success).toBe(true);
  });
  it.each(['javascript:alert(1)', 'https://nom:secret@site.fr', 'ftp://site.fr', 'site.fr', 'https://', 'data:text/html,x'])(
    'refuses the site « %s »',
    (site) => {
      expect(vaultEntryBody.safeParse({ ...ENTRY, site }).success).toBe(false);
    },
  );
  it('asks a note for its text, everything else for its password or its code', () => {
    const said = (body: object) => vaultEntryBody.safeParse({ ...ENTRY, ...body }).error?.issues.map((issue) => issue.message);
    expect(said({ kind: 'NOTE', password: '', note: 'Un texte' })).toBeUndefined();
    expect(said({ kind: 'NOTE', password: '', note: ' ' })).toEqual(['Écrivez la note.']);
    expect(said({ kind: 'CODE', password: '' })).toEqual(['Saisissez le code.']);
    // An application installed before the kinds names none.
    expect(said({ password: '' })).toEqual(['Saisissez le mot de passe.']);
    expect(said({ name: '', password: '' })).toHaveLength(2);
  });
  it('completes an address typed without its beginning, and changes no other', () => {
    expect(siteAddress(' www.impots.gouv.fr ')).toBe('https://www.impots.gouv.fr');
    expect(siteAddress('http://site.fr')).toBe('http://site.fr');
    expect(siteAddress('')).toBe('');
    // Not completed into something harmless looking: refused as it is.
    expect(vaultEntryBody.safeParse({ ...ENTRY, site: siteAddress('javascript:alert(1)') }).success).toBe(false);
  });
});

describe('generatePassword', () => {
  it('draws twenty characters of the four kinds, none that reads as another, never twice the same', () => {
    const drawn = Array.from({ length: 200 }, () => generatePassword());
    for (const password of drawn) {
      expect(password).toHaveLength(20);
      for (const kind of [/[a-z]/u, /[A-Z]/u, /\d/u, /[^A-Za-z\d]/u]) expect(password).toMatch(kind);
      expect(password).not.toMatch(/[lIO01]/u);
    }
    expect(new Set(drawn).size).toBe(drawn.length);
  });
});
