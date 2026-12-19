import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * One keyed digest for everything the service must recognise without keeping: an API key, an opt-out e-mail, domain or
 * SIREN. HMAC-SHA-256 under `ENRICHMENT_HASH_KEY`, with a label per use, so that a digest of one kind never matches another.
 * Without the key, the list cannot be checked against a list of addresses.
 */
export class Digests {
  constructor(private readonly key: string) {}

  of(label: string, value: string): string {
    return createHmac('sha256', this.key).update(`${label}\u0000${value}`).digest('base64url');
  }

  same(a: string, b: string): boolean {
    const left = Buffer.from(a);
    const right = Buffer.from(b);
    return left.length === right.length && timingSafeEqual(left, right);
  }
}

/** A secret of 256 bits, as text that survives a header, a shell and a CSV: `lgr_` and 43 characters of base64url. */
export function drawToken(): string {
  return `lgr_${randomBytes(32).toString('base64url')}`;
}
