import { describe, expect, it } from 'vitest';
import { withoutCode, withoutCodes } from './code-out';

describe('the code taken out of a received text', () => {
  it('masks the code given, however it was written', () => {
    expect(withoutCode('Mon code est kxpm, merci', 'KXPM')).toBe('Mon code est ••••, merci');
    expect(withoutCodes('K X P M puis K.X.P.M', ['KXPM'])).toBe('•••• puis ••••');
    expect(withoutCodes('KXPMA reste', ['KXPM'])).toBe('KXPMA reste');
  });
  it('masks what looks like a code after the word « code », for a sender nobody knows', () => {
    expect(withoutCodes('Mon code d’accès : KXPM. Merci', [])).toBe('Mon code d’accès : ••••. Merci');
    expect(withoutCodes('CODE ABCD ou EFGH', [])).toBe('CODE •••• ou ••••');
    expect(withoutCodes('Code : K X P M', [])).toBe('Code : ••••');
  });
  it('leaves the rest of the text as it is', () => {
    for (const text of ['Code postal 75001 PARIS', 'Mon code IBAN est FR76', 'Facture KXPM sans le mot', 'code abcd en minuscules', 'Le code\nKXPM'])
      expect(withoutCodes(text, [])).toBe(text);
  });
});
