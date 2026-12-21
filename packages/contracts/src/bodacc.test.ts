import { describe, expect, it } from 'vitest';
import { BODACC_FACTORS, BODACC_SCALE, bodaccBand, bodaccFactor, bodaccLevel, bodaccScore, cappedScore, levelOf, type ScoredAnnouncement } from './bodacc';

const TODAY = '2026-12-17';
let number = 0;
const one = (family: ScoredAnnouncement['family'], publishedOn: string, more: Partial<ScoredAnnouncement> = {}): ScoredAnnouncement => ({
  bodaccId: `A2026${String((number += 1)).padStart(8, '0')}`,
  kind: 'ANNOUNCEMENT',
  family,
  publishedOn,
  nature: null,
  changes: [],
  seller: false,
  accountsClosedOn: null,
  registeredOn: null,
  ...more,
});
const points = (result: ReturnType<typeof bodaccScore>) => Object.fromEntries(result.factors.map((factor) => [factor.factor, factor.points]));
const SAS = { today: TODAY, legalForm: '5710' };

describe('the score drawn from the BODACC', () => {
  it('says the level of each band, from the lowest', () => {
    expect([0, 24, 25, 49, 50, 74, 75, 100].map(levelOf)).toEqual(['LOW', 'LOW', 'MEDIUM', 'MEDIUM', 'HIGH', 'HIGH', 'CRITICAL', 'CRITICAL']);
  });

  it('is low for an old company that files its accounts, and lists every factor with its finding', () => {
    const result = bodaccScore(
      [one('ACCOUNTS', '2026-06-30', { accountsClosedOn: '2025-12-31' }), one('CREATION', '2009-04-08', { registeredOn: '2009-03-30' })],
      SAS,
    );
    expect(result).toMatchObject({ score: 0, level: 'LOW' });
    expect(result.factors.map((factor) => factor.factor)).toEqual(['PROCEDURE', 'REMOVAL', 'DISSOLUTION', 'SALE', 'ACCOUNTS', 'CHANGES', 'AGE']);
    expect(result.factors.find((factor) => factor.factor === 'AGE')?.finding).toBe('Immatriculée le 30/03/2009 (17 ans)');
  });

  it('counts the receivership in progress, the recent change of management and the age', () => {
    const result = bodaccScore(
      [
        one('COLLECTIVE', '2026-12-04', { nature: 'OPENING_RECOVERY' }),
        one('CHANGE', '2026-10-29', { changes: ['MANAGEMENT'] }),
        one('ACCOUNTS', '2025-05-12', { accountsClosedOn: '2024-12-31' }),
        one('CREATION', '2018-03-14', { registeredOn: '2018-03-02' }),
      ],
      SAS,
    );
    expect(points(result)).toEqual({ PROCEDURE: 60, REMOVAL: 0, DISSOLUTION: 0, SALE: 0, ACCOUNTS: 0, CHANGES: 5, AGE: 0 });
    expect(result).toMatchObject({ score: 65, level: 'HIGH' });
    expect(result.factors[0]?.finding).toBe('Redressement judiciaire en cours (BODACC du 04/12/2026)');
  });

  it('reads the procedure from its latest judgment that changes its state', () => {
    const plan = bodaccScore(
      [one('COLLECTIVE', '2026-05-01', { nature: 'PLAN_RECOVERY' }), one('COLLECTIVE', '2025-11-01', { nature: 'OPENING_RECOVERY' })],
      SAS,
    );
    expect(points(plan).PROCEDURE).toBe(40);
    const ended = bodaccScore(
      [one('COLLECTIVE', '2026-05-01', { nature: 'END_OF_PROCEDURE' }), one('COLLECTIVE', '2025-11-01', { nature: 'OPENING_SAFEGUARD' })],
      SAS,
    );
    expect(points(ended).PROCEDURE).toBe(0);
    const closed = bodaccScore(
      [one('COLLECTIVE', '2026-12-17', { nature: 'CLOSURE_NO_ASSETS' }), one('COLLECTIVE', '2026-05-12', { nature: 'OPENING_LIQUIDATION' })],
      SAS,
    );
    expect(points(closed).PROCEDURE).toBe(90);
    // A filing alone: a procedure is in progress.
    expect(points(bodaccScore([one('COLLECTIVE', '2026-05-01', { nature: 'CLAIMS_FILED' })], SAS)).PROCEDURE).toBe(60);
  });

  it('is critical for a company removed from the register, with its dissolution and its business sold, capped at 100', () => {
    const result = bodaccScore(
      [
        one('REMOVAL', '2026-11-20'),
        one('CHANGE', '2026-08-05', { changes: ['DISSOLUTION', 'SEAT', 'CAPITAL', 'MANAGEMENT'] }),
        one('SALE', '2026-05-22', { seller: true }),
        one('REGISTRATION', '2014-02-10', { registeredOn: '2014-02-03' }),
      ],
      SAS,
    );
    expect(points(result)).toMatchObject({ REMOVAL: 80, DISSOLUTION: 40, SALE: 25, CHANGES: 15, ACCOUNTS: 15 });
    expect(result).toMatchObject({ score: 100, level: 'CRITICAL' });
  });

  it('leaves out a cancellation, a sale where the debtor buys, an old sale and old changes', () => {
    const result = bodaccScore(
      [
        one('REMOVAL', '2026-11-20', { kind: 'CANCELLATION' }),
        one('SALE', '2026-05-22', { seller: false }),
        one('SALE', '2023-05-22', { seller: true }),
        one('CHANGE', '2025-10-01', { changes: ['SEAT'] }),
        one('ACCOUNTS', '2026-06-30', { accountsClosedOn: '2025-12-31' }),
      ],
      SAS,
    );
    expect(points(result)).toMatchObject({ REMOVAL: 0, SALE: 0, CHANGES: 0 });
  });

  it('asks the accounts only of a company bound to file them, registered for two years or of unknown age', () => {
    expect(points(bodaccScore([], SAS)).ACCOUNTS).toBe(15);
    expect(points(bodaccScore([], { today: TODAY, legalForm: '6540' })).ACCOUNTS).toBe(0);
    expect(points(bodaccScore([], { today: TODAY, legalForm: null })).ACCOUNTS).toBe(0);
    const young = bodaccScore([one('CREATION', '2025-09-01', { registeredOn: '2025-08-20' })], SAS);
    expect(points(young)).toMatchObject({ ACCOUNTS: 0, AGE: 10 });
    expect(points(bodaccScore([one('CREATION', '2023-01-01', { registeredOn: '2022-12-20' })], SAS)).AGE).toBe(5);
    // Accounts of a year closed more than two years ago.
    expect(points(bodaccScore([one('ACCOUNTS', '2024-06-30', { accountsClosedOn: '2023-12-31' })], SAS)).ACCOUNTS).toBe(15);
  });

  it('is the same for the same announcements, whatever their order', () => {
    const lines = [one('CHANGE', '2026-10-29', { changes: ['CAPITAL'] }), one('COLLECTIVE', '2026-12-04', { nature: 'OPENING_SAFEGUARD' })];
    expect(bodaccScore(lines, SAS)).toEqual(bodaccScore([...lines].reverse(), SAS));
  });

  it('publishes a scale that says what the score counts (19/12/2026)', () => {
    for (const factor of bodaccFactor.options) {
      const points = BODACC_SCALE[factor].rules.map((rule) => rule.points);
      expect(Math.max(...points), factor).toBe(BODACC_FACTORS[factor].max);
      expect(points, factor).toEqual([...points].sort((a, b) => b - a));
      expect(points.at(-1), factor).toBe(0);
    }
    const said = (factor: keyof typeof BODACC_SCALE, when: string) => BODACC_SCALE[factor].rules.find((rule) => rule.when === when)?.points;
    const all = points(
      bodaccScore(
        [
          one('COLLECTIVE', '2026-12-04', { nature: 'OPENING_LIQUIDATION' }),
          one('REMOVAL', '2026-12-01'),
          one('CHANGE', '2026-10-29', { changes: ['MANAGEMENT', 'SEAT', 'DISSOLUTION'] }),
          one('SALE', '2026-01-10', { seller: true }),
          one('CREATION', '2023-01-10', { registeredOn: '2023-01-02' }),
        ],
        SAS,
      ),
    );
    expect(all).toEqual({
      PROCEDURE: said('PROCEDURE', 'Liquidation judiciaire en cours'),
      REMOVAL: said('REMOVAL', 'Radiation publiée'),
      DISSOLUTION: said('DISSOLUTION', 'Dissolution publiée'),
      SALE: said('SALE', 'Fonds vendu ou cédé depuis moins de deux ans'),
      ACCOUNTS: said('ACCOUNTS', 'Aucun dépôt récent, société de plus de deux ans ou d’âge inconnu'),
      CHANGES: said('CHANGES', 'Deux ont changé'),
      AGE: said('AGE', 'De deux à cinq ans'),
    });
    expect(cappedScore(Object.values(all))).toBe(100);
  });

  it('gives each level its band, without a gap', () => {
    expect(bodaccLevel.options.map(bodaccBand)).toEqual([
      [0, 24],
      [25, 49],
      [50, 74],
      [75, 100],
    ]);
  });
});
