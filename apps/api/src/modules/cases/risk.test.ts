import { formatCents } from '@legarec/contracts';
import { describe, expect, it } from 'vitest';
import { riskOf, type RiskFacts } from './risk';

const facts = (some: Partial<RiskFacts> = {}): RiskFacts => ({ scored: true, broken: 0, daysLate: 0, amount: 100_000, insolvent: false, ...some });
const euros = (cents: number) => formatCents(cents, { decimals: 'never' });

describe('the score of risk (questions 102 and 350)', () => {
  it('is never given to whoever is not scored: an individual, a sole trader, a legal form unknown', () => {
    expect(riskOf(facts({ scored: false, broken: 3, daysLate: 200, amount: 5_000_000, insolvent: true }))).toBeNull();
  });

  it('is « Élevé » for a collective procedure, two promises not kept, or more than 90 days late with more than 10 000 € left', () => {
    expect(riskOf(facts({ insolvent: true }))).toEqual({ level: 'HIGH', label: 'Élevé', reason: 'Procédure collective publiée au BODACC' });
    expect(riskOf(facts({ broken: 2 }))).toEqual({ level: 'HIGH', label: 'Élevé', reason: '2 promesses non tenues' });
    expect(riskOf(facts({ daysLate: 91, amount: 1_200_000 }))).toEqual({
      level: 'HIGH',
      label: 'Élevé',
      reason: `Retard de 91 jours et ${euros(1_200_000)} dus`,
    });
    // Every fact that gives the level, in the order of the rules.
    expect(riskOf(facts({ insolvent: true, broken: 3, daysLate: 120, amount: 2_000_000 }))?.reason).toBe(
      `Procédure collective publiée au BODACC, 3 promesses non tenues, retard de 120 jours et ${euros(2_000_000)} dus`,
    );
  });

  it('is « Moyen » for one promise not kept, or more than 60 days late', () => {
    expect(riskOf(facts({ broken: 1 }))).toEqual({ level: 'MEDIUM', label: 'Moyen', reason: 'Une promesse non tenue' });
    expect(riskOf(facts({ daysLate: 61 }))).toEqual({ level: 'MEDIUM', label: 'Moyen', reason: 'Retard de 61 jours' });
    // More than 90 days with 10 000 € left, not more; 90 days with more.
    expect(riskOf(facts({ broken: 1, daysLate: 95, amount: 1_000_000 }))).toEqual({
      level: 'MEDIUM',
      label: 'Moyen',
      reason: 'Une promesse non tenue, retard de 95 jours',
    });
    expect(riskOf(facts({ daysLate: 90, amount: 5_000_000 }))).toEqual({ level: 'MEDIUM', label: 'Moyen', reason: 'Retard de 90 jours' });
  });

  it('is « Faible » otherwise, with what keeps it so', () => {
    expect(riskOf(facts({ daysLate: 60, amount: 9_000_000 }))).toEqual({
      level: 'LOW',
      label: 'Faible',
      reason: 'Retard de 60 jours, aucune promesse non tenue',
    });
    expect(riskOf(facts())).toEqual({ level: 'LOW', label: 'Faible', reason: 'Aucun retard, aucune promesse non tenue' });
  });
});
