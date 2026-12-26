import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/**
 * The seal of a signature of a plan (question 449): HMAC-SHA-256, under a key derived from PLAN_SEAL_KEY, of its facts in a
 * canonical form. Whoever changes a fact afterwards, a date, a name, an address or the fingerprint of the PDF read, without
 * the key, leaves a seal that no longer matches. The one-time codes are digested under another key derived from the same.
 */
export const SEAL_VERSION = 'legarec-plan-signature-v1';
/** With the phone number the code went to (26/12/2026). Without one, the first form: the earlier seals still match. */
export const SEAL_VERSION_PHONE = 'legarec-plan-signature-v2';

export interface SignatureFacts {
  id: string;
  planId: string;
  caseId: string;
  creditorId: string;
  signerName: string;
  signedAt: Date;
  ip: string | null;
  userAgent: string;
  codeChannel: string;
  codeDestinationMasked: string;
  consentText: string;
  consentVersion: string;
  documentSha256: string;
  signerPhone: string | null;
}

const derived = (key: Buffer, usage: string) => createHmac('sha256', key).update(usage).digest();

/** One line of JSON, always in the same order: the same facts give the same bytes. */
export const canonicalOf = (facts: SignatureFacts): string =>
  JSON.stringify([
    facts.signerPhone === null ? SEAL_VERSION : SEAL_VERSION_PHONE,
    facts.id,
    facts.planId,
    facts.caseId,
    facts.creditorId,
    facts.signerName,
    facts.signedAt.toISOString(),
    facts.ip ?? '',
    facts.userAgent,
    facts.codeChannel,
    facts.codeDestinationMasked,
    facts.consentText,
    facts.consentVersion,
    facts.documentSha256,
    ...(facts.signerPhone === null ? [] : [facts.signerPhone]),
  ]);

export const sealOf = (key: Buffer, facts: SignatureFacts): Buffer => createHmac('sha256', derived(key, 'plan-seal')).update(canonicalOf(facts)).digest();

/** The seal kept matches the facts kept, under one of the values of the key (a renewal keeps the former ones). */
export const sealMatches = (keys: readonly Buffer[], facts: SignatureFacts, seal: Uint8Array | null): boolean =>
  seal !== null && seal.length === 32 && keys.some((key) => timingSafeEqual(sealOf(key, facts), Buffer.from(seal)));

/** The fingerprint of the certificate: SHA-256 of the canonical facts, printed on the signed PDF. */
export const certificateFingerprint = (facts: SignatureFacts): string => createHash('sha256').update(canonicalOf(facts)).digest('hex');

/** The digest of a code of six digits, bound to its case: the code itself is kept nowhere. */
export const codeDigest = (key: Buffer, caseId: string, code: string): Buffer =>
  createHmac('sha256', derived(key, 'plan-code')).update(`${caseId}:${code}`).digest();
