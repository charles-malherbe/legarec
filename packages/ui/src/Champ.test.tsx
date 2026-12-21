import { describe, expect, it } from 'vitest';
import { masked } from './Champ';

describe('the masks of a VAT number and a BIC (20/12/2026)', () => {
  it('write a French VAT number by its groups and a BIC in capitals, whatever is typed or pasted', () => {
    expect(masked('fr12512384920', 'vat')).toBe('FR 12 512 384 920');
    expect(masked('FR 12 512 384 920', 'vat')).toBe('FR 12 512 384 920');
    expect(masked('bnpa fr pp xxx', 'bic')).toBe('BNPAFRPPXXX');
    expect(masked('BNPAFRPP', 'bic')).toBe('BNPAFRPP');
    expect(masked('12345678', 'bic')).toBe('');
  });
});
