import { callQualification, type CallOutcome, type CallTarget } from '@legarec/contracts';
import { describe, expect, it } from 'vitest';
import { demoTargets } from '../../../../espace/src/features/calls/demo';
import { newDraft, phoneOf, problemsOf, recapBlocked, sheetOf } from './sheet';

const target: CallTarget = { ...demoTargets()[0]!, creditorAccounts: 2 };
const draft = newDraft(target, '2026-12-24');

describe('sheet of a call', () => {
  it.each(callQualification.shape.outcome.options)('is taken by the API: %s', (outcome: CallOutcome) => {
    const filled = { ...draft, outcome, paymentReference: 'VIR 1204' };
    expect(problemsOf(filled)).toEqual({});
    const { sheet } = sheetOf(filled, target, outcome);
    expect(callQualification.parse(sheet)).toEqual(sheet);
    expect(sheet.announced).toBe(false);
  });
  it('says what is missing', () => {
    expect(problemsOf(draft)).toHaveProperty('outcome');
    expect(Object.keys(problemsOf({ ...draft, outcome: 'PROMISE_TO_PAY', promise: '0', invoices: [] }))).toEqual(['promise', 'invoices']);
    expect(problemsOf({ ...draft, outcome: 'ALREADY_PAID' })).toHaveProperty('paymentReference');
  });
  it('tells everything that leaves, and nothing else', () => {
    expect(sheetOf(draft, target, 'NO_ANSWER').sendings).toEqual([]);
    expect(sheetOf({ ...draft, outcome: 'ABSENT', smsLink: true }, target, 'ABSENT').sendings).toEqual(['SMS avec le lien de l’espace paiement']);
    const dispute = { ...draft, outcome: 'DISPUTE' as const, recap: true };
    expect(recapBlocked(dispute, target)).toContain('litige');
    expect(sheetOf(dispute, target, 'DISPUTE').sendings).toEqual(['Demande d’avis dans l’espace créancier (2 comptes actifs, avertis par e-mail)']);
    const nobody = sheetOf(dispute, { ...target, creditorAccounts: 0 }, 'DISPUTE');
    expect(nobody.sheet.dispute).toMatchObject({ askCreditor: false });
    expect(nobody.sendings).toEqual([]);
  });
  it('never proposes a number known to be wrong', () => {
    const wrong = target.coordinates.map((item) => ({ ...item, status: 'INVALID' as const }));
    expect(phoneOf(target)?.primary).toBe(true);
    expect(phoneOf({ ...target, coordinates: wrong })).toBeUndefined();
  });
});
