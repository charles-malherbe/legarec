import { describe, expect, it } from 'vitest';
import { isSiren, isSiret } from './siren';

describe('SIREN and SIRET', () => {
  it('checks the key of a SIREN', () => {
    for (const siren of ['552100554', '732829320', '356000000']) expect(isSiren(siren)).toBe(true);
    for (const siren of ['552100555', '123456789', '000000000', '55210055', '5521005540']) expect(isSiren(siren)).toBe(false);
  });

  it('checks the key of a SIRET, and of the SIREN inside', () => {
    expect(isSiret('73282932000074')).toBe(true);
    expect(isSiret('73282932000075')).toBe(false);
    expect(isSiret('00000000000000')).toBe(false);
    expect(isSiret('7328293200007')).toBe(false);
  });

  it('accepts the establishments of La Poste by their own rule, and only them', () => {
    expect(isSiret('35600000000048')).toBe(true); // head office: Luhn
    expect(isSiret('35600000041439')).toBe(true); // sum of the digits: 35
    expect(isSiret('35600000041438')).toBe(false);
    // Sum of the digits 45, wrong key, another company.
    expect(isSiret('73282932000081')).toBe(false);
  });
});
