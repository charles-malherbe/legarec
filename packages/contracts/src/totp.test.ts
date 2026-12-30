import { describe, expect, it } from 'vitest';
import { readTotp, totpCode, totpLeft, totpText, type TotpKey } from './totp';

/** The keys and codes published with RFC 6238: « 1234567890 » repeated. */
const KEYS = {
  SHA1: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
  SHA256: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZA',
  SHA512: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNA',
};
const usual = (key: string): TotpKey => ({ key, digits: 6, period: 30, algorithm: 'SHA1' });

describe('the codes of a second factor', () => {
  it.each([
    ['SHA1', 59, '94287082'],
    ['SHA256', 59, '46119246'],
    ['SHA512', 59, '90693936'],
    ['SHA1', 1111111109, '07081804'],
    ['SHA1', 20000000000, '65353130'],
    ['SHA512', 20000000000, '47863826'],
  ] as const)('are those of the standard (%s, %d)', async (algorithm, seconds, code) => {
    expect(await totpCode({ key: KEYS[algorithm], digits: 8, period: 30, algorithm }, seconds * 1000)).toBe(code);
  });
  it('say how long they are good for', () => {
    expect([0, 1000, 29_999, 30_000].map((now) => totpLeft({ period: 30 }, now))).toEqual([30, 29, 1, 30]);
  });
});

describe('the key a site gives', () => {
  it('is read in groups, in small letters, or in the address of its QR code', () => {
    expect(readTotp(' gezd gnbv-gy3t qojq ')).toEqual(usual('GEZDGNBVGY3TQOJQ'));
    expect(readTotp('otpauth://totp/Exemple:cabinet%40exemple.fr?secret=GEZDGNBVGY3TQOJQ&issuer=Exemple')).toEqual(usual('GEZDGNBVGY3TQOJQ'));
    expect(readTotp('otpauth://totp/A?secret=GEZDGNBVGY3TQOJQ&digits=8&period=60&algorithm=sha256')).toEqual({
      key: 'GEZDGNBVGY3TQOJQ',
      digits: 8,
      period: 60,
      algorithm: 'SHA256',
    });
  });
  it.each([
    '123 456',
    'GEZD',
    'GEZDGNBVGY3TQOJ1',
    'otpauth://hotp/A?secret=GEZDGNBVGY3TQOJQ&counter=1',
    'otpauth://totp/A',
    'otpauth://totp/A?secret=GEZDGNBVGY3TQOJQ&digits=40',
    'otpauth://totp/A?secret=GEZDGNBVGY3TQOJQ&period=0',
    'otpauth://totp/A?secret=GEZDGNBVGY3TQOJQ&algorithm=MD5',
  ])('is refused when it is something else: « %s »', (typed) => {
    expect(readTotp(typed)).toBeNull();
  });
  it('is kept without the site nor the account, and reads the same again', () => {
    expect(totpText(usual('GEZDGNBVGY3TQOJQ'))).toBe('GEZDGNBVGY3TQOJQ');
    const other = readTotp('otpauth://totp/Exemple:moi?secret=GEZDGNBVGY3TQOJQ&digits=8&period=60&algorithm=SHA512')!;
    expect(totpText(other)).not.toContain('moi');
    expect(readTotp(totpText(other))).toEqual(other);
  });
});
