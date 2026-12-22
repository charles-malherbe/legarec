import { describe, expect, it } from 'vitest';
import { guessContact } from './contacts';

describe('the name an address seems to give', () => {
  it.each([
    ['jean.dupont@societe.fr', 'Jean DUPONT'],
    ['DUPONT.Jean@societe.fr', 'Jean DUPONT'],
    ['j.dupont@societe.fr', 'J. DUPONT'],
    ['dupont.j@societe.fr', 'J. DUPONT'],
    ['marie-claire_le-goff+factures@orange.fr', 'Marie-Claire LE-GOFF'],
  ])('%s → %s', (address, name) => expect(guessContact(address)).toEqual({ name, role: null, known: false }));

  it.each(['garage.valmont@orange.fr', 'jdupont@societe.fr', 'jean@societe.fr', 'a.b@societe.fr', 'jean.dupont2@societe.fr', 'jean.dupont', ''])(
    'nothing is guessed from « %s »',
    (address) => expect(guessContact(address)).toEqual({ name: null, role: null, known: false }),
  );

  it('names a service rather than a person', () => {
    expect(guessContact('compta@societe.fr')).toEqual({ name: null, role: 'Comptabilité', known: false });
    expect(guessContact('contact.paris@societe.fr').role).toBe('Contact général');
    expect(guessContact('service-factures@societe.fr').role).toBe('Facturation');
  });

  it('prefers a person already known, when one alone fits', () => {
    const managers = [
      { name: 'Hélène LEFÈVRE', role: 'Présidente' },
      { name: 'Paul MEUNIER', role: '' },
    ];
    expect(guessContact('hlefevre@societe.fr', managers)).toEqual({ name: 'Hélène LEFÈVRE', role: 'Présidente', known: true });
    expect(guessContact('meunier@societe.fr', managers)).toEqual({ name: 'Paul MEUNIER', role: null, known: true });
    expect(guessContact('meunier@societe.fr', [...managers, { name: 'Luc MEUNIER', role: '' }]).name).toBeNull();
  });
});
