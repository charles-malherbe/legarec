import { domainToASCII } from 'node:url';

export type OptOutKind = 'email' | 'domain' | 'siren';

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/u;

/** « https://www.Exemple.fr/contact », « EXEMPLE.FR. », « exemple.fr »: the same domain, as DNS knows it; null if it is not one. */
export function normalizeDomain(text: string): string | null {
  let host = text.trim().toLowerCase();
  if (!host) return null;
  host = host
    .replace(/^[a-z][a-z0-9+.-]*:\/\//u, '')
    .replace(/[/?#].*$/u, '')
    .replace(/:\d+$/u, '')
    .replace(/\.$/u, '');
  if (host.startsWith('www.')) host = host.slice(4);
  const ascii = domainToASCII(host.normalize('NFC'));
  if (!ascii || ascii.length > 253) return null;
  const labels = ascii.split('.');
  if (labels.length < 2 || !labels.every((label) => LABEL.test(label))) return null;
  if (/^\d+$/u.test(labels.at(-1) ?? '')) return null;
  return ascii;
}

/** An address as it is compared: trimmed, lower case, its domain in ASCII. Null if it is not an address. */
export function normalizeEmail(text: string): string | null {
  const value = text.trim().normalize('NFC').toLowerCase();
  const at = value.lastIndexOf('@');
  if (at <= 0 || at > 64 || value.length > 254) return null;
  const local = value.slice(0, at);
  if (!/^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+$/u.test(local) || local.startsWith('.') || local.endsWith('.') || local.includes('..')) return null;
  const domain = normalizeDomain(value.slice(at + 1));
  return domain ? `${local}@${domain}` : null;
}

/**
 * An address as the opt-out list compares it, wider than what we would write ourselves: « "jean.dupont"@exemple.fr » is
 * jean.dupont@exemple.fr, and a local part may carry accents (RFC 6531). What a server might accept, the list must know.
 */
export function comparableEmail(text: string): string | null {
  const value = text.trim().normalize('NFC').toLowerCase();
  const at = value.lastIndexOf('@');
  if (at <= 0 || value.length > 320) return null;
  const written = value.slice(0, at).trim();
  const local = /^".*"$/su.test(written) ? written.slice(1, -1).replace(/\\(.)/gsu, '$1') : written;
  const domain = normalizeDomain(value.slice(at + 1));
  return domain && /^[^\s@"(),:;<>[\]\\]+$/u.test(local) ? `${local}@${domain}` : null;
}

/** Nine digits; a SIRET gives its SIREN. Spaces (non-breaking ones included) and dots are allowed between them. */
export function normalizeSiren(text: string): string | null {
  const digits = text.replace(/[\s.]/gu, '');
  if (/^\d{9}$/u.test(digits)) return digits;
  if (/^\d{14}$/u.test(digits)) return digits.slice(0, 9);
  return null;
}

export function normalize(kind: OptOutKind, value: string): string | null {
  return kind === 'email' ? comparableEmail(value) : kind === 'domain' ? normalizeDomain(value) : normalizeSiren(value);
}
