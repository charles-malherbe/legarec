import { describe, expect, it } from 'vitest';
import type { FieldName } from './fields';
import { settle, type Evidence, type Finding } from './settle';

const finding = (value: string, confidence: number, more: Partial<Finding> = {}): Finding => ({
  field: 'phone',
  value,
  confidence,
  verifies: false,
  candidate: false,
  label: null,
  source: 'website',
  sourceUrl: 'https://exemple.fr/contact',
  method: 'contact-page',
  checkedAt: '2026-12-18T10:00:00.000Z',
  ...more,
});
const evidence = (findings: Finding[], more: Partial<Evidence> = {}): Evidence => ({
  findings,
  refutation: null,
  unknown: null,
  pending: false,
  withheld: false,
  ...more,
});
const say = (given: string | null, findings: Finding[], more: Partial<Evidence> = {}, overwrite = false, field: FieldName = 'phone') =>
  settle(field, given, evidence(findings, more), overwrite);

describe('a field the caller left empty', () => {
  it('takes the value found, with its provenance', () => {
    expect(say(null, [finding('01 23 45 67 89', 0.95, { verifies: true })])).toEqual({
      value: '01 23 45 67 89',
      status: 'VERIFIED',
      confidence: 0.95,
      source: 'website',
      sourceUrl: 'https://exemple.fr/contact',
      method: 'contact-page',
      checkedAt: '2026-12-18T10:00:00.000Z',
      retryable: false,
    });
  });

  it('adds up independent sources, but nothing unverified ever looks verified', () => {
    const two = say(null, [finding('0123456789', 0.6), finding('+33 1 23 45 67 89', 0.5, { source: 'provider' })]);
    expect(two).toMatchObject({ status: 'PROBABLE', confidence: 0.8 });
    const many = ['a', 'b', 'c', 'd'].map((source) => finding('0123456789', 0.85, { source }));
    expect(say(null, many)).toMatchObject({ status: 'PROBABLE', confidence: 0.89 });
  });

  it('counts a source that repeats itself once', () => {
    expect(say(null, [finding('0123456789', 0.6), finding('0123456789', 0.6)])).toMatchObject({ confidence: 0.6 });
  });

  it('a method that verifies with too little confidence verifies nothing', () => {
    expect(say(null, [finding('0123456789', 0.85, { verifies: true })])).toMatchObject({ status: 'PROBABLE' });
  });

  it('does not choose between two close values, nor among candidates, even a single one', () => {
    const close = say(null, [finding('0123456789', 0.7), finding('0199999999', 0.6, { source: 'provider' })]);
    expect(close).toMatchObject({ value: null, status: 'AMBIGUOUS', confidence: null });
    expect(close.candidates?.map((item) => item.value)).toEqual(['0123456789', '0199999999']);
    const one = say(null, [finding('552100554', 0.8, { candidate: true, label: 'Exemple, Paris' })], {}, false, 'siren');
    expect(one).toMatchObject({ value: null, status: 'AMBIGUOUS', candidates: [{ value: '552100554', label: 'Exemple, Paris' }] });
  });

  it('a candidate confirmed by another source is settled', () => {
    const settled = say(
      null,
      [
        finding('552100554', 0.6, { candidate: true, source: 'registry' }),
        finding('732829320', 0.6, { candidate: true, source: 'registry' }),
        finding('552100554', 0.95, { verifies: true }),
      ],
      {},
      false,
      'siren',
    );
    expect(settled).toMatchObject({ value: '552100554', status: 'VERIFIED', source: 'website' });
  });

  it('a verified value wins over a probable one', () => {
    expect(say(null, [finding('0199999999', 0.89), finding('0123456789', 0.9, { verifies: true, source: 'registry' })])).toMatchObject({
      value: '0123456789',
      status: 'VERIFIED',
    });
  });

  it('leaves out what is too weak', () => {
    expect(say(null, [finding('0123456789', 0.4)])).toMatchObject({ value: null, status: 'NOT_FOUND', confidence: null });
  });

  it('tells what was not found from what could not be looked for', () => {
    expect(say(null, [])).toMatchObject({ status: 'NOT_FOUND', retryable: false });
    expect(say(null, [], { unknown: { retryable: true } })).toMatchObject({ status: 'UNKNOWN', retryable: true });
    expect(say(null, [], { pending: true })).toMatchObject({ status: 'INCOMPLETE', retryable: true });
    expect(say(null, [], { withheld: true })).toMatchObject({ value: null, status: 'OPTED_OUT', retryable: false });
  });
});

describe('a field the caller already holds', () => {
  const found = finding('0199999999', 0.95, { verifies: true });

  it('is confirmed as it was written', () => {
    expect(say('01.99.99.99.99', [found])).toMatchObject({ value: '01.99.99.99.99', status: 'VERIFIED', source: 'website' });
  });

  it('is never replaced: the disagreement is said, with the value found and its source', () => {
    const result = say('0123456789', [found]);
    expect(result).toMatchObject({ value: '0123456789', status: 'CONFLICT', confidence: null, source: null });
    expect(result.found).toEqual({
      value: '0199999999',
      status: 'VERIFIED',
      confidence: 0.95,
      source: 'website',
      sourceUrl: 'https://exemple.fr/contact',
      method: 'contact-page',
      checkedAt: '2026-12-18T10:00:00.000Z',
    });
  });

  it('is replaced with overwrite, and said to be', () => {
    expect(say('0123456789', [found], {}, true)).toMatchObject({ value: '0199999999', status: 'VERIFIED', replaced: '0123456789' });
  });

  it('stays, even with overwrite, when nothing or no single value was found', () => {
    expect(say('0123456789', [], {}, true)).toMatchObject({ value: '0123456789', status: 'UNVERIFIED' });
    const several = [finding('0199999999', 0.7), finding('0188888888', 0.7, { source: 'provider' })];
    expect(say('0123456789', several, {}, true)).toMatchObject({ value: '0123456789', status: 'AMBIGUOUS' });
  });

  it('settles an ambiguity it is part of', () => {
    const several = [finding('0199999999', 0.7), finding('0123456789', 0.65, { source: 'provider' })];
    expect(say('0123456789', several)).toMatchObject({ value: '0123456789', status: 'PROBABLE', confidence: 0.65 });
  });

  it('refuted, stays and is said invalid, even if another source still publishes it', () => {
    const refutation = { source: 'smtp', sourceUrl: null, method: 'rcpt', checkedAt: '2026-12-18T10:00:00.000Z' };
    expect(say('0123456789', [finding('0123456789', 0.8)], { refutation })).toMatchObject({
      value: '0123456789',
      status: 'INVALID',
      source: 'smtp',
      method: 'rcpt',
    });
    expect(say('0123456789', [found], { refutation })).toMatchObject({ value: '0123456789', status: 'CONFLICT', found: { value: '0199999999' } });
  });

  it('stays when the sources are late or silent', () => {
    expect(say('0123456789', [], { pending: true })).toMatchObject({ value: '0123456789', status: 'INCOMPLETE', retryable: true });
    expect(say('0123456789', [], { unknown: { retryable: false } })).toMatchObject({ value: '0123456789', status: 'UNKNOWN', retryable: false });
  });
});
