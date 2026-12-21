import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/max';
import type { Source, SourceContext } from '../../enrich/source';

export type PhoneType = 'FIXED' | 'MOBILE' | 'VOIP' | 'SPECIAL' | 'UNKNOWN';
export interface Phone {
  e164: string;
  type: PhoneType;
}

const TYPES: Record<string, PhoneType> = {
  FIXED_LINE: 'FIXED',
  MOBILE: 'MOBILE',
  PERSONAL_NUMBER: 'MOBILE',
  VOIP: 'VOIP',
  PREMIUM_RATE: 'SPECIAL',
  TOLL_FREE: 'SPECIAL',
  SHARED_COST: 'SPECIAL',
  UAN: 'SPECIAL',
  PAGER: 'SPECIAL',
  VOICEMAIL: 'SPECIAL',
};

/** A number that exists in the numbering plan of its country, or null. `country`: the one of a number written without prefix. */
export function readPhone(text: string, country: string): Phone | null {
  // « +33 (0)1 23 45 67 89 »: the zero between brackets is not dialled after a prefix.
  const written = /^\s*(?:\+|00)/u.test(text) ? text.replace(/\(0\)/gu, '') : text;
  const number = parsePhoneNumberFromString(written, country as CountryCode);
  if (!number?.isValid() || number.ext) return null;
  return { e164: number.number, type: TYPES[number.getType() ?? ''] ?? 'UNKNOWN' };
}

/**
 * The phone number of the record, given or found by an earlier source: its E.164 writing and its type. Nobody is called nor
 * asked: the numbering plan says whether a number may exist, not whether somebody answers.
 */
export class PhoneSource implements Source {
  readonly id = 'numbering-plan';
  readonly provides = ['phone', 'phoneE164', 'phoneType'] as const;

  applies({ known }: Pick<SourceContext, 'known'>): boolean {
    return known('phone') !== null;
  }

  run(context: SourceContext): Promise<void> {
    const phone = readPhone(context.known('phone') as string, context.record.country);
    if (phone) {
      const confidence = Math.min(0.99, context.trust('phone') ?? 0);
      const provenance = { method: 'numbering-plan', confidence, verifies: confidence >= 0.9 };
      context.report('phoneE164', { ...provenance, value: phone.e164 });
      if (phone.type !== 'UNKNOWN') context.report('phoneType', { ...provenance, value: phone.type });
    } else if (context.record.phone) context.refute('phone', { method: 'numbering-plan' });
    return Promise.resolve();
  }
}
