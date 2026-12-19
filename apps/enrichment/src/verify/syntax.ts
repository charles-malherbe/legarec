import emailAddresses from 'email-addresses';
import { domainToASCII } from 'node:url';

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/u;

/** The domain of an address as DNS knows it: lower case, IDN in punycode, a final dot dropped; null if it is not a host name. */
export function mailDomain(text: string): string | null {
  const ascii = domainToASCII(text.trim().toLowerCase().normalize('NFC').replace(/\.$/u, ''));
  if (!ascii || ascii.length > 253) return null;
  const labels = ascii.split('.');
  if (labels.length < 2 || !labels.every((label) => LABEL.test(label)) || /^\d+$/u.test(labels.at(-1) ?? '')) return null;
  return ascii;
}

export interface Address {
  /** The address as it is checked: local part as written, domain in lower case and in ASCII (punycode). */
  normalized: string;
  local: string;
  domain: string;
}

/**
 * The address of RFC 5322 (an addr-spec, parsed by the grammar of `email-addresses`, internationalised by RFC 6532), within
 * the lengths of RFC 5321 (64 for the local part, 254 in all), with a domain that DNS can know. Null if it is not one: no
 * display name, no group, no comment, no address literal (`[192.0.2.1]`).
 */
export function parseAddress(text: string): Address | null {
  const input = text.trim().normalize('NFC');
  if (!input || input.length > 320) return null;
  const parsed = emailAddresses.parseOneAddress({ input, rfc6532: true, rejectTLD: true });
  if (!parsed || parsed.type !== 'mailbox' || parsed.name) return null;
  // As written: a dot-atom, or a quoted string kept with its quotes; a comment or folding white space around is refused.
  const local = parsed.parts.local.tokens;
  const quoted = /^"(?:[^"\\]|\\.)*"$/u.test(local);
  if ((local !== parsed.local && !quoted) || parsed.parts.domain.tokens !== parsed.domain) return null;
  if (!local || [...new TextEncoder().encode(local)].length > 64) return null;
  if (parsed.domain.startsWith('[')) return null;
  const domain = mailDomain(parsed.domain);
  if (!domain) return null;
  const normalized = `${local}@${domain}`;
  if (normalized.length > 254) return null;
  return { normalized, local, domain };
}
