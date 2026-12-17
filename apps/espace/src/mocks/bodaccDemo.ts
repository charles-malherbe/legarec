import { bodaccScore, type DebtorAnnouncement, type DebtorBodacc, type ScoredAnnouncement } from '@legarec/contracts';

/**
 * The BODACC of the debtors of the simulation (17/12/2026), fictitious announcements: Garage Valmont is in receivership,
 * Nordis Logistique is removed from the register, Bâtiplus SAS is in good health; the other companies are read with no
 * announcement. The score is computed as the API computes it (`bodaccScore`), on the simulated day.
 */
type Shown = DebtorAnnouncement & Omit<ScoredAnnouncement, 'bodaccId' | 'kind' | 'family' | 'publishedOn' | 'nature'>;
const url = (id: string) => `https://www.bodacc.fr/pages/annonces-commerciales-detail/?q.id=id:${id}`;
const line = (id: string, publishedOn: string, family: Shown['family'], more: Partial<Shown> = {}): Shown => ({
  id: `annonce-${id}`,
  bodaccId: id,
  kind: 'ANNOUNCEMENT',
  family,
  publishedOn,
  court: 'Greffe du Tribunal de Commerce de Lyon',
  nature: null,
  summary: null,
  administrator: null,
  url: url(id),
  changes: [],
  seller: false,
  accountsClosedOn: null,
  registeredOn: null,
  ...more,
});

const ANNOUNCEMENTS: Record<string, Shown[]> = {
  valmont: [
    line('A202600000001', '2026-11-20', 'COLLECTIVE', {
      court: 'Tribunal de commerce de Grenoble',
      nature: 'OPENING_RECOVERY',
      summary: 'Jugement d’ouverture d’une procédure de redressement judiciaire',
      administrator: 'SELARL Exemple Mandataires, Maître Claire Exemple',
    }),
    line('B202600000002', '2026-09-03', 'CHANGE', { summary: 'Modification de l’administration.', changes: ['MANAGEMENT'] }),
    line('C202500000003', '2025-06-20', 'ACCOUNTS', { summary: 'Comptes annuels et rapports', accountsClosedOn: '2024-12-31' }),
    line('A201900000004', '2019-02-14', 'CREATION', { summary: 'Immatriculation d’une personne morale', registeredOn: '2019-02-01' }),
  ],
  nordis: [
    line('B202600000011', '2026-10-30', 'REMOVAL', { summary: 'Radiation du registre du commerce et des sociétés' }),
    line('B202600000012', '2026-06-12', 'CHANGE', { summary: 'Dissolution anticipée de la société.', changes: ['DISSOLUTION'] }),
    line('A201500000013', '2015-04-07', 'REGISTRATION', { summary: 'Immatriculation d’une personne morale', registeredOn: '2015-03-30' }),
  ],
  demo: [
    line('C202600000021', '2026-07-02', 'ACCOUNTS', { summary: 'Comptes annuels et rapports', accountsClosedOn: '2025-12-31' }),
    line('A201100000022', '2011-05-16', 'CREATION', { summary: 'Immatriculation d’une personne morale', registeredOn: '2011-05-02' }),
  ],
};
/** A SAS for the companies of the simulation: they file their accounts. */
const LEGAL_FORM = '5710';
const CHECKED_AT = '2026-11-25T07:42:00.000Z';

/** The BODACC of a case of the simulation, as `bodaccOf` of the API gives it; `canAct` opens « Actualiser ». */
export function bodaccDemo(
  caseId: string,
  { individual, open, canAct, today }: { individual: boolean; open: boolean; canAct: boolean; today: string },
): DebtorBodacc {
  if (individual)
    return { status: 'INDIVIDUAL', score: null, level: null, factors: [], checkedAt: null, announcements: [], announcementCount: 0, canRefresh: false };
  const lines = ANNOUNCEMENTS[caseId] ?? [];
  const result = bodaccScore(lines, { today, legalForm: LEGAL_FORM });
  return {
    status: 'SCORED',
    score: result.score,
    level: result.level,
    factors: result.factors,
    checkedAt: CHECKED_AT,
    announcements: lines.map(({ changes: _c, seller: _s, accountsClosedOn: _a, registeredOn: _r, ...shown }) => shown),
    announcementCount: lines.length,
    canRefresh: open && canAct,
  };
}
