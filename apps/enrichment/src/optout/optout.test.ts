import { describe, expect, it } from 'vitest';
import { Digests } from '../crypto/digest';
import { openDatabase } from '../storage/database';
import { normalizeDomain, normalizeEmail, normalizeSiren } from './normalize';
import { OptOutList } from './optout';

const list = () => {
  const db = openDatabase(':memory:');
  return { db, list: new OptOutList(db, new Digests('test-only-hash-key-0123456789abcdef')) };
};

describe('normalize', () => {
  it('reads a domain however it is written', () => {
    for (const text of ['exemple.fr', 'EXEMPLE.FR.', 'https://www.exemple.fr/contact?x=1', 'http://exemple.fr:8080', ' www.Exemple.fr '])
      expect(normalizeDomain(text)).toBe('exemple.fr');
    expect(normalizeDomain('société-exemple.fr')).toBe('xn--socit-exemple-ehbb.fr');
    for (const text of ['localhost', 'exemple', '-exemple.fr', '127.0.0.1', '', 'exem ple.fr']) expect(normalizeDomain(text)).toBeNull();
  });

  it('reads an address in lower case, its domain in ASCII', () => {
    expect(normalizeEmail(' Marie.Durand@Exemple.FR ')).toBe('marie.durand@exemple.fr');
    expect(normalizeEmail("o'brien+devis@société-exemple.fr")).toBe("o'brien+devis@xn--socit-exemple-ehbb.fr");
    for (const text of ['marie', 'marie@', '@exemple.fr', 'ma rie@exemple.fr', 'marie..d@exemple.fr', '.marie@exemple.fr', 'marie@localhost'])
      expect(normalizeEmail(text)).toBeNull();
  });

  it('reads a SIREN, or the SIREN of a SIRET', () => {
    expect(normalizeSiren('552 100 554')).toBe('552100554');
    expect(normalizeSiren('552 100 554 00021')).toBe('552100554');
    expect(normalizeSiren('5521')).toBeNull();
  });
});

describe('OptOutList', () => {
  it('refuses an e-mail by its own entry, or by the entry of its domain', () => {
    const { list: optOut } = list();
    optOut.add('email', 'marie.durand@exemple.fr', 'k');
    optOut.add('domain', 'https://www.refus.fr', 'k');
    expect(optOut.refusals({ email: 'MARIE.DURAND@exemple.fr' })).toEqual(['email']);
    expect(optOut.refusals({ email: 'paul@refus.fr' })).toEqual(['domain']);
    expect(optOut.refusals({ domain: 'refus.fr' })).toEqual(['domain']);
    expect(optOut.refusals({ email: 'paul@exemple.fr', domain: 'exemple.fr' })).toEqual([]);
  });

  it('is not escaped by another writing of the same address', () => {
    const db = openDatabase(':memory:');
    const list = new OptOutList(db, new Digests('test-only-hash-key-0123456789abcdef'));
    list.add('email', 'jean.dupont@exemple.fr', 'k');
    expect(list.refusesEmail('"jean.dupont"@exemple.fr')).toBe(true);
    expect(list.refusesEmail('"jean\\.dupont"@Exemple.fr')).toBe(true);
    expect(list.add('email', 'Jérôme@exemple.fr', 'k')).toBe(true);
    expect(list.refusesEmail('jérôme@exemple.fr')).toBe(true);
    list.add('domain', 'refuse.fr', 'k');
    for (const email of ['"a b"@refuse.fr', 'é(note)@refuse.fr', 'x@mail.refuse.fr']) expect(list.refusals({ email })).toEqual(['domain']);
  });

  it('refuses a company by its SIREN, given as a SIRET too', () => {
    const { list: optOut } = list();
    optOut.add('siren', '552100554', 'k');
    expect(optOut.refusals({ siren: '55210055400021' })).toEqual(['siren']);
    expect(optOut.refusals({ siren: '732829320' })).toEqual([]);
  });

  it('keeps no value in clear, and the same digest for the same value', () => {
    const { db, list: optOut } = list();
    optOut.add('email', 'Marie.Durand@exemple.fr', 'k');
    optOut.add('email', 'marie.durand@EXEMPLE.fr', 'k');
    optOut.add('domain', 'exemple.fr', 'k');
    optOut.add('siren', '552100554', 'k');
    const rows = db.prepare('SELECT * FROM optout').all();
    expect(rows).toHaveLength(3);
    const dump = JSON.stringify(rows);
    for (const value of ['marie', 'durand', 'exemple', '552100554']) expect(dump.toLowerCase()).not.toContain(value);
  });

  it('a digest depends on the key: the list cannot be checked without it', () => {
    const one = new Digests('test-only-hash-key-0123456789abcdef').of('optout:email', 'a@exemple.fr');
    const two = new Digests('another-test-key-0123456789abcdef!').of('optout:email', 'a@exemple.fr');
    expect(one).not.toBe(two);
  });

  it('removes an entry, and says whether it was there', () => {
    const { list: optOut } = list();
    optOut.add('domain', 'exemple.fr', 'k');
    expect(optOut.remove('domain', 'www.exemple.fr')).toBe(true);
    expect(optOut.remove('domain', 'exemple.fr')).toBe(false);
    expect(optOut.remove('domain', 'pas un domaine')).toBeNull();
  });
});
