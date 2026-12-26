import { describe, expect, it } from 'vitest';
import { canonicalOf, sealMatches, sealOf, type SignatureFacts } from './plan-seal';

const facts: SignatureFacts = {
  id: 'a',
  planId: 'b',
  caseId: 'c',
  creditorId: 'd',
  signerName: 'Marc Lefèvre',
  signedAt: new Date('2026-12-12T10:00:00.000Z'),
  ip: null,
  userAgent: 'Test',
  codeChannel: 'SMS',
  codeDestinationMasked: '06 •• •• •• 78',
  consentText: 'Lu',
  consentVersion: '2026-12-12',
  documentSha256: 'e'.repeat(64),
  signerPhone: null,
};
const key = Buffer.alloc(32, 7);

describe('the seal of a signature', () => {
  it('keeps the first form without a phone number: the seals written before 26/12/2026 still match', () => {
    expect(canonicalOf(facts)).toBe(
      JSON.stringify([
        'legarec-plan-signature-v1',
        ...['a', 'b', 'c', 'd', 'Marc Lefèvre', '2026-12-12T10:00:00.000Z', '', 'Test', 'SMS', '06 •• •• •• 78', 'Lu', '2026-12-12', 'e'.repeat(64)],
      ]),
    );
  });

  it('covers the phone number, changed as well as taken away', () => {
    const signed = { ...facts, signerPhone: '0612345678' };
    const seal = sealOf(key, signed);
    expect(sealMatches([key], signed, seal)).toBe(true);
    expect(sealMatches([key], { ...signed, signerPhone: '0612345679' }, seal)).toBe(false);
    expect(sealMatches([key], facts, seal)).toBe(false);
  });
});
