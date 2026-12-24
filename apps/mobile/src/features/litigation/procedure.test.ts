import type { LitigationCase } from '@legarec/contracts';
import { describe, expect, it } from 'vitest';
import { nameOf, nextStage, outcomeOf } from './procedure';

const file = (part: Partial<LitigationCase>) => ({ stage: 0, consent: 'RECEIVED', balance: 100, debtor: '', identifier: '', ...part }) as LitigationCase;

describe('procedure', () => {
  it.each([
    ['PAYMENT_ORDER', {}],
    ['ENFORCEABLE_TITLE', { stage: 1, consent: 'NOT_NEEDED' }],
    // Closing has its own action, and nothing moves without the agreement of the creditor.
    [undefined, { stage: 2 }],
    [undefined, { stage: 3 }],
    [undefined, { consent: 'WAITING' }],
  ] as const)('goes next to: %s', (code, part) => expect(nextStage(file(part))?.code).toBe(code));
  it('closes as recovered only when nothing is left to pay', () => {
    expect(outcomeOf(file({ balance: 0 }))).toBe('SETTLED');
    expect(outcomeOf(file({ balance: 1 }))).toBe('LOST');
  });
  it('writes a person and a company each in their way', () => {
    expect(nameOf(file({ debtor: 'Marie Dubreuil', identifier: 'Particulier' }))).toBe('Marie DUBREUIL');
    expect(nameOf(file({ debtor: 'Studio Pixelia', identifier: 'SIRET 979 217 429 00013' }))).toBe('Studio Pixelia');
  });
});
