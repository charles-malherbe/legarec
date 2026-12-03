import { describe, expect, it } from 'vitest';
import { addressLine, addressParts, ibanGroups, openingParts, openingText, phoneGroups, ribOf, sirenGroups } from './firm';

describe('the values of the firm, as they are written', () => {
  it('reads and writes an address on one line', () => {
    expect(addressParts('18 rue de la Paix, 75002 Paris')).toEqual({ address: '18 rue de la Paix', postalCode: '75002', city: 'Paris' });
    expect(addressParts('[ADRESSE DU CABINET]')).toEqual({ address: '', postalCode: '', city: '' });
    expect(addressParts('Boîte postale 12')).toEqual({ address: 'Boîte postale 12', postalCode: '', city: '' });
    expect(addressLine({ address: '18 rue de la Paix ', postalCode: '75002', city: 'Paris' })).toBe('18 rue de la Paix, 75002 Paris');
  });

  it('reads and writes the opening hours, or leaves a text written otherwise', () => {
    expect(openingParts('Lundi au vendredi, 9 h – 19 h')).toEqual({ from: 'Lundi', to: 'Vendredi', opens: '09:00', closes: '19:00' });
    expect(openingText({ from: 'Mardi', to: 'Mardi', opens: '08:30', closes: '12:00' })).toBe('Mardi, 8 h 30 – 12 h');
    expect(openingParts(openingText({ from: 'Lundi', to: 'Samedi', opens: '09:15', closes: '18:45' }))).toEqual({
      from: 'Lundi',
      to: 'Samedi',
      opens: '09:15',
      closes: '18:45',
    });
    expect(openingParts('Du lundi au vendredi de 9 h à 19 h')).toBeNull();
  });

  it('groups the numbers as they are printed', () => {
    expect(ibanGroups('fr7630006000011234567890189')).toBe('FR76 3000 6000 0112 3456 7890 189');
    expect(ribOf('FR76 3000 6000 0112 3456 7890 189')).toEqual({ bank: '30006', branch: '00001', account: '12345678901', key: '89' });
    expect(ribOf('GB82 WEST 1234 5698 7654 32')).toBeNull();
    expect(sirenGroups('512384920')).toBe('512 384 920');
    expect(phoneGroups('+33187880298')).toBe('01 87 88 02 98');
    expect(phoneGroups('+44 20 7946 0958')).toBe('+44 20 7946 0958');
  });
});
