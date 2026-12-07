import { describe, expect, it } from 'vitest';
import { addMonths, claimDeadline, claimDeadlineText, insolvencyDetail, insolvencyHeadline, insolvencyLiftBody } from './insolvency';

describe('a collective procedure on the case (watch of the BODACC)', () => {
  it('counts two months from the publication, to the last day of a shorter month', () => {
    expect(addMonths('2026-12-04', 2)).toBe('2027-02-04');
    expect(addMonths('2026-12-31', 2)).toBe('2027-02-28');
    expect(addMonths('2027-12-30', 2)).toBe('2028-02-29');
    expect(addMonths('2026-11-20', 2)).toBe('2027-01-20');
  });

  it('gives a day to declare the claim before for a notice that opens a procedure, and for no other', () => {
    const notice = { kind: 'ANNOUNCEMENT', nature: 'OPENING_RECOVERY', publishedOn: '2026-12-04' } as const;
    expect(claimDeadline(notice)).toBe('2027-02-04');
    expect(claimDeadline({ ...notice, nature: 'OPENING_SAFEGUARD' })).toBe('2027-02-04');
    expect(claimDeadline({ ...notice, nature: 'RESOLUTION_LIQUIDATION' })).toBe('2027-02-04');
    // A correction or a cancellation does not open the two months again; nor does a plan, a closure or a filing.
    expect(claimDeadline({ ...notice, kind: 'CORRECTION' })).toBeNull();
    expect(claimDeadline({ ...notice, kind: 'CANCELLATION' })).toBeNull();
    for (const nature of ['PLAN_RECOVERY', 'CLOSURE_NO_ASSETS', 'CLAIMS_FILED', 'CONVERSION_LIQUIDATION'] as const)
      expect(claimDeadline({ ...notice, nature })).toBeNull();
  });

  it('says the day to declare the claim before, until that day included, then that it is over', () => {
    expect(claimDeadlineText('2027-01-20', '2026-12-07')).toBe('déclarer la créance avant le 20/01/2027');
    expect(claimDeadlineText('2027-01-20', '2027-01-20')).toBe('déclarer la créance avant le 20/01/2027');
    expect(claimDeadlineText('2027-01-20', '2027-01-21')).toBe('le délai de déclaration de la créance a expiré le 20/01/2027');
    expect(claimDeadlineText(null, '2026-12-07')).toBeNull();
  });

  it('words the notice as the alert and the history say it', () => {
    const notice = { kind: 'ANNOUNCEMENT', nature: 'OPENING_RECOVERY', judgedOn: '2026-12-01', publishedOn: '2026-12-04' } as const;
    expect(insolvencyHeadline(notice)).toBe('Redressement judiciaire ouvert le 01/12/2026');
    expect(insolvencyDetail(notice)).toBe('Redressement judiciaire ouvert le 01/12/2026 (BODACC du 04/12/2026)');
    expect(insolvencyHeadline({ ...notice, kind: 'CORRECTION', nature: 'CONVERSION_LIQUIDATION' })).toBe(
      'Rectificatif : Procédure convertie en liquidation judiciaire le 01/12/2026',
    );
    expect(insolvencyHeadline({ ...notice, kind: 'CANCELLATION', nature: 'PLAN_TRANSFER', judgedOn: null })).toBe(
      'Annulation de l’avis « Plan de cession arrêté »',
    );
  });

  it('lifts the suspension with a reason of ten characters at least, without control characters', () => {
    const body = { notice: '0193a1c2-7d4e-7f00-8000-000000000001', count: 1 };
    expect(insolvencyLiftBody.parse({ ...body, reason: '  Accord du mandataire  ' }).reason).toBe('Accord du mandataire');
    expect(insolvencyLiftBody.safeParse({ ...body, reason: 'Accord' }).success).toBe(false);
    expect(insolvencyLiftBody.safeParse({ ...body, reason: 'Accord du\u0007mandataire' }).success).toBe(false);
    expect(insolvencyLiftBody.safeParse({ ...body, reason: 'x'.repeat(501) }).success).toBe(false);
    expect(insolvencyLiftBody.safeParse({ ...body, count: 0, reason: 'Accord du mandataire' }).success).toBe(false);
  });
});
