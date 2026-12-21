import { describe, expect, it } from 'vitest';
import { readPhone } from './phone';

/** Numbers of the range kept for fiction (01 99 00…), or plainly made up. */
describe('readPhone', () => {
  it.each([
    ['01 99 00 12 34', 'FR', '+33199001234', 'FIXED'],
    ['01.99.00.12.34', 'FR', '+33199001234', 'FIXED'],
    ['+33 (0)1 99 00 12 34', 'FR', '+33199001234', 'FIXED'],
    ['0033 1 99 00 12 34', 'FR', '+33199001234', 'FIXED'],
    ['06 12 34 56 78', 'FR', '+33612345678', 'MOBILE'],
    ['0800 123 456', 'FR', '+33800123456', 'SPECIAL'],
    ['09 70 00 12 34', 'FR', '+33970001234', 'VOIP'],
    ['02 555 12 34', 'BE', '+3225551234', 'FIXED'],
  ])('%s (%s) → %s, %s', (text, country, e164, type) => expect(readPhone(text, country)).toEqual({ e164, type }));
  it.each(['12 34', '01 99 00 12', '00 00 00 00 00', 'bonjour', '3949'])('%s is not a number one can call', (text) => expect(readPhone(text, 'FR')).toBeNull());
});
