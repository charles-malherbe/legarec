import { newCreditor } from '@legarec/contracts';
import { describe, expect, it } from 'vitest';
import { asMandate, asText, basisPoints, EMPTY_MANDATE, percentOf } from './mandate';

describe('mandate', () => {
  it('reads the rates as they are typed', () => {
    expect([basisPoints('7,5'), basisPoints('10'), basisPoints('10.15')]).toEqual([750, 1000, 1015]);
    expect(basisPoints('7,555')).toBeNaN();
    expect(percentOf(750)).toBe('7,5');
  });
  it('comes back the same from the form, and passes the contract', () => {
    const typed = { ...EMPTY_MANDATE, startsOn: '2026-12-24', amicableRate: '12', litigationRate: '15,5', openingFee: '15' };
    const mandate = newCreditor.shape.mandate.parse(asMandate(typed));
    expect(mandate).toMatchObject({ amicableRateBp: 1200, litigationRateBp: 1550, openingFeeCents: 1500, endsOn: null });
    expect(asMandate(asText(mandate))).toEqual(asMandate(typed));
  });
});
