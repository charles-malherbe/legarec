import { describe, expect, it } from 'vitest';
import { Digests } from '../src/crypto/digest';
import { Throttle } from '../src/net/throttle';
import { frenchVatNumber } from '../src/sources/vat/vat';
import { ViesClient, ViesUnavailable } from '../src/sources/vat/vies';
import { Cache } from '../src/storage/cache';
import { openDatabase } from '../src/storage/database';

const vies = new ViesClient({
  cache: new Cache(openDatabase(':memory:'), new Digests('test-only-hash-key-0123456789abcdef'), 1),
  throttle: new Throttle(1),
  userAgent: 'enrichment-integration-test/1.0',
});

/** VIES is often busy or late: the test then fails with its reason, rather than pass without having checked anything. */
describe('VIES, for real', () => {
  it.each([
    ['the number of La Poste is active', frenchVatNumber('356000000'), true],
    ['the same SIREN with a wrong key is not', 'FR00356000000', false],
  ])('%s', { timeout: 120_000 }, async (_title, number, active) => {
    const result = await vies.check(number).catch((error: unknown) => error);
    if (result instanceof ViesUnavailable) return expect.soft(result.reason, 'VIES did not answer: run again later').toBe('');
    expect(result).toMatchObject({ active });
  });
});
