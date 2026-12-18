import { z } from 'zod';
import { normalizeDomain, normalizeEmail, normalizeSiren } from '../optout/normalize';

/** Everything an enrichment may answer about. A closed list: a source declares which of these it can provide. */
export const FIELDS = [
  'siren',
  'siret',
  'legalName',
  'nafCode',
  'nafLabel',
  'headcountRange',
  'createdOn',
  'address',
  'administrativeStatus',
  'managers',
  'vatNumber',
  'domain',
  'genericEmail',
  'email',
  'phone',
] as const;
export type FieldName = (typeof FIELDS)[number];
export type FieldValue = string | string[];

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value || undefined)
    .optional();

/** A contact or a company as the caller knows it. An empty cell is an absent value. */
export const recordInput = z
  .strictObject({
    firstName: text(100),
    lastName: text(100),
    company: text(200),
    /** A site, a URL or a bare domain. */
    website: text(500),
    siren: text(30),
    siret: text(30),
    email: text(320),
    phone: text(50),
    postalCode: text(20),
    city: text(100),
    /** ISO 3166-1, two letters. */
    country: z
      .string()
      .trim()
      .regex(/^[A-Za-z]{2}$/u)
      .transform((value) => value.toUpperCase())
      .default('FR'),
  })
  .refine(isUsable, { path: ['record'] });
export type RecordInput = z.infer<typeof recordInput>;

/** A first and a last name alone lead nowhere: something must name a company, a site, an address or a number. */
function isUsable(record: { company?: string; website?: string; siren?: string; siret?: string; email?: string; phone?: string }): boolean {
  return (
    /[\p{L}\p{N}]{2}/u.test(record.company ?? '') ||
    Boolean(record.website && normalizeDomain(record.website)) ||
    Boolean(record.siren && normalizeSiren(record.siren)) ||
    Boolean(record.siret && normalizeSiret(record.siret)) ||
    Boolean(record.email && normalizeEmail(record.email)) ||
    phoneKey(record.phone ?? '').length >= 6
  );
}

export function normalizeSiret(value: string): string | null {
  const digits = value.replace(/[\s.]/gu, '');
  return /^\d{14}$/u.test(digits) ? digits : null;
}

/** « +33 1 23 45 67 89 », « 0033123456789 » and « 01.23.45.67.89 » are the same number. */
function phoneKey(value: string): string {
  return value
    .replace(/\(0\)/gu, '')
    .replace(/[^\d+]/gu, '')
    .replace(/^(?:\+|00)33/u, '0')
    .replace(/\D/gu, '');
}

const folded = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** What the caller already holds, by field of the answer. */
export function givenValues(record: RecordInput): Partial<Record<FieldName, string>> {
  const given = { siren: record.siren, siret: record.siret, domain: record.website, email: record.email, phone: record.phone };
  return Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined));
}

/** False when the value cannot be what its field says, whatever a source may answer. */
export function isWellFormed(field: FieldName, value: string): boolean {
  switch (field) {
    case 'siren':
      return /^\d{9}$/u.test(value.replace(/[\s.]/gu, ''));
    case 'siret':
      return normalizeSiret(value) !== null;
    case 'domain':
      return normalizeDomain(value) !== null;
    case 'email':
    case 'genericEmail':
      return normalizeEmail(value) !== null;
    case 'phone':
      return phoneKey(value).length >= 6;
    default:
      return true;
  }
}

/** Two values with the same key are the same value, however they are written. */
export function comparisonKey(field: FieldName, value: FieldValue): string {
  if (Array.isArray(value)) return value.map(folded).sort().join('|');
  switch (field) {
    case 'siren':
    case 'siret':
    case 'vatNumber':
      return value.replace(/[\s.]/gu, '').toUpperCase();
    case 'domain':
      return normalizeDomain(value) ?? folded(value);
    case 'email':
    case 'genericEmail':
      return normalizeEmail(value) ?? value.trim().toLowerCase();
    case 'phone':
      return phoneKey(value);
    default:
      return folded(value);
  }
}
