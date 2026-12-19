import { z } from 'zod';
import { addMonths, insolvencyKind, insolvencyNature, type InsolvencyKind, type InsolvencyNature } from './insolvency';
import { formatDate } from './format';

/**
 * The announcements of the BODACC that name a debtor, and the score drawn from them (request of the user, 17/12/2026,
 * « Ajouter BODACC calcul score pour débiteurs »). The worker asks the open API of the DILA with the SIREN of a company
 * alone, when its case is opened, then every week while a case is open, and on « Actualiser ». The score says the risk of
 * not recovering the claim as the BODACC shows it: 0, no sign; 100, the highest risk. Plain rules, never the AI, never a
 * decision: it informs.
 */

/** The family of an announcement (« familleavis » of the DILA). */
export const announcementFamily = z.enum([
  'COLLECTIVE',
  'CONCILIATION',
  'PROFESSIONAL_RECOVERY',
  'CREATION',
  'REGISTRATION',
  'CHANGE',
  'SALE',
  'REMOVAL',
  'ACCOUNTS',
  'OTHER',
]);
export type AnnouncementFamily = z.infer<typeof announcementFamily>;
export const ANNOUNCEMENT_FAMILIES: Record<AnnouncementFamily, string> = {
  COLLECTIVE: 'Procédure collective',
  CONCILIATION: 'Conciliation',
  PROFESSIONAL_RECOVERY: 'Rétablissement professionnel',
  CREATION: 'Création',
  REGISTRATION: 'Immatriculation',
  CHANGE: 'Modification',
  SALE: 'Vente et cession',
  REMOVAL: 'Radiation',
  ACCOUNTS: 'Dépôt des comptes',
  OTHER: 'Autre annonce',
};

/** What a change announced at the BODACC is about, read from its words (« Modification de l'administration »). */
export const announcedChange = z.enum(['MANAGEMENT', 'SEAT', 'CAPITAL', 'DISSOLUTION']);
export type AnnouncedChange = z.infer<typeof announcedChange>;

/** The level of the score: the risk of not recovering, from the lowest. */
export const bodaccLevel = z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
export type BodaccLevel = z.infer<typeof bodaccLevel>;
export const BODACC_LEVELS: Record<BodaccLevel, string> = { LOW: 'Faible', MEDIUM: 'Moyen', HIGH: 'Élevé', CRITICAL: 'Critique' };
/** The lowest score of each level: 0–24 Faible, 25–49 Moyen, 50–74 Élevé, 75–100 Critique. */
export const BODACC_THRESHOLDS: Record<BodaccLevel, number> = { LOW: 0, MEDIUM: 25, HIGH: 50, CRITICAL: 75 };
export const levelOf = (score: number): BodaccLevel =>
  score >= BODACC_THRESHOLDS.CRITICAL ? 'CRITICAL' : score >= BODACC_THRESHOLDS.HIGH ? 'HIGH' : score >= BODACC_THRESHOLDS.MEDIUM ? 'MEDIUM' : 'LOW';

/** The factors of the score, in the order of the page. */
export const bodaccFactor = z.enum(['PROCEDURE', 'REMOVAL', 'DISSOLUTION', 'SALE', 'ACCOUNTS', 'CHANGES', 'AGE']);
export type BodaccFactor = z.infer<typeof bodaccFactor>;
export const BODACC_FACTORS: Record<BodaccFactor, { label: string; max: number }> = {
  PROCEDURE: { label: 'Procédure collective', max: 90 },
  REMOVAL: { label: 'Radiation', max: 80 },
  DISSOLUTION: { label: 'Dissolution', max: 40 },
  SALE: { label: 'Vente ou cession du fonds', max: 25 },
  ACCOUNTS: { label: 'Comptes non déposés', max: 15 },
  CHANGES: { label: 'Changements récents', max: 15 },
  AGE: { label: 'Ancienneté de l’entreprise', max: 10 },
};

/** The points of the other findings: the score and its page in Paramètres techniques read the same ones. */
export const BODACC_POINTS = {
  PROFESSIONAL_RECOVERY: 60,
  REMOVAL: 80,
  DISSOLUTION: 40,
  SALE: 25,
  ACCOUNTS: 15,
  /** For each kind of change: management, seat, capital. */
  CHANGE: 5,
  UNDER_TWO_YEARS: 10,
  UNDER_FIVE_YEARS: 5,
} as const;

/** The points of the procedure, by the nature of its latest judgment that changes its state. */
const PROCEDURE_POINTS: Partial<Record<InsolvencyNature, [number, string]>> = {
  CLOSURE_NO_ASSETS: [90, 'Liquidation clôturée pour insuffisance d’actif'],
  OPENING_LIQUIDATION: [80, 'Liquidation judiciaire en cours'],
  CONVERSION_LIQUIDATION: [80, 'Liquidation judiciaire en cours'],
  RESOLUTION_LIQUIDATION: [80, 'Liquidation judiciaire en cours'],
  PLAN_TRANSFER: [70, 'Plan de cession arrêté'],
  OPENING_RECOVERY: [60, 'Redressement judiciaire en cours'],
  CONVERSION_RECOVERY: [60, 'Redressement judiciaire en cours'],
  RESOLUTION_RECOVERY: [60, 'Redressement judiciaire en cours'],
  EXTENSION: [60, 'Procédure collective étendue au débiteur'],
  OPENING_SAFEGUARD: [50, 'Procédure de sauvegarde en cours'],
  PLAN_SAFEGUARD: [40, 'Plan de sauvegarde en cours'],
  PLAN_RECOVERY: [40, 'Plan de redressement en cours'],
  PLAN_CHANGE: [40, 'Plan en cours, modifié'],
  END_OF_PROCEDURE: [0, 'Procédure terminée'],
  CLOSURE_PAID: [0, 'Procédure clôturée pour extinction du passif'],
  APPEAL_REVERSAL: [0, 'Jugement infirmé en appel'],
};
/** The judgments that open a procedure: what the case is held for, and what starts the time to declare a claim. */
export const OPENING_NATURES: ReadonlySet<InsolvencyNature> = new Set([
  'OPENING_SAFEGUARD',
  'OPENING_RECOVERY',
  'OPENING_LIQUIDATION',
  'EXTENSION',
  'RESOLUTION_RECOVERY',
  'RESOLUTION_LIQUIDATION',
]);
/** A procedure is over: the case is no longer held for it (a closure for want of assets still holds it, art. L. 643-11). */
export const ENDING_NATURES: ReadonlySet<InsolvencyNature> = new Set(['END_OF_PROCEDURE', 'CLOSURE_PAID', 'APPEAL_REVERSAL']);
/** Whether a judgment changes the state of the procedure (the others follow it: claims filed, bans). */
export const changesState = (nature: InsolvencyNature | null) => nature !== null && Object.hasOwn(PROCEDURE_POINTS, nature);

/** An announcement as the score reads it: what the worker drew from the BODACC, nothing else. */
export interface ScoredAnnouncement {
  /** The number of the announcement at the BODACC (« A202600123456 »). */
  bodaccId: string;
  kind: InsolvencyKind;
  family: AnnouncementFamily;
  publishedOn: string;
  /** The judgment, for a collective procedure. */
  nature: InsolvencyNature | null;
  changes: readonly AnnouncedChange[];
  /** A sale of a business where the debtor is the one who sells. */
  seller: boolean;
  /** The end of the financial year of accounts filed. */
  accountsClosedOn: string | null;
  /** The day of the registration, or of the start of the activity. */
  registeredOn: string | null;
}

/** One factor of the score: its points, at most `max`, and what was found, in words. */
export const scoreFactor = z.object({ factor: bodaccFactor, points: z.number().int().min(0).max(100), finding: z.string().max(200) });
export type ScoreFactor = z.infer<typeof scoreFactor>;
export interface BodaccScore {
  score: number;
  level: BodaccLevel;
  factors: ScoreFactor[];
}

const yearsBetween = (from: string, to: string) => {
  const [fy, fm, fd] = from.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = to.split('-').map(Number) as [number, number, number];
  return ty - fy - (tm < fm || (tm === fm && td < fd) ? 1 : 0);
};
/** Legal forms of INSEE that must file their accounts at the registry: SNC, SARL, SA and SAS (art. L. 232-21 to L. 232-23). */
const FILES_ACCOUNTS = /^5[4-7]/u;
/** A day of the announcement newest first, then by its number: the order of the page. */
const newestFirst = (a: ScoredAnnouncement, b: ScoredAnnouncement) => b.publishedOn.localeCompare(a.publishedOn) || b.bodaccId.localeCompare(a.bodaccId);

/**
 * The score of a debtor from its announcements, as it is `today` in Paris (request of the user, 17/12/2026). The cancelled
 * announcements are already out (the worker drops an announcement and its cancellation together). Each factor adds its
 * points; the score is their sum, at most 100:
 * - procedure collective: the state its latest judgment gives (90 a liquidation closed for want of assets, 80 a
 *   liquidation, 70 a plan of transfer, 60 a receivership, 50 a safeguard, 40 a plan, 0 once over); 60 for a procedure of
 *   professional recovery;
 * - radiation: 80; dissolution announced: 40; sale of its business by the debtor within two years: 25;
 * - accounts: 15 when a company that must file them (SNC, SARL, SA, SAS), registered for two years or of unknown age, has
 *   no accounts published with a year closed in the last two years;
 * - recent changes, within a year: 5 for each of management, seat and capital, 15 at most;
 * - age: 10 under two years, 5 under five years, 0 beyond or unknown.
 */
export function bodaccScore(announcements: readonly ScoredAnnouncement[], { today, legalForm }: { today: string; legalForm: string | null }): BodaccScore {
  // A cancellation says nothing by itself: the announcement it cancels is already out.
  const all = announcements.filter((one) => one.kind !== 'CANCELLATION').sort(newestFirst);
  const within = (day: string, months: number) => day > addMonths(today, -months);
  const factors: ScoreFactor[] = [];

  const professional = all.find((one) => one.family === 'PROFESSIONAL_RECOVERY');
  const state = all.find((one) => one.family === 'COLLECTIVE' && changesState(one.nature));
  const collective = all.find((one) => one.family === 'COLLECTIVE');
  const [points, finding] = state
    ? (PROCEDURE_POINTS[state.nature!] ?? [0, ''])
    : collective
      ? [BODACC_POINTS.PROFESSIONAL_RECOVERY, 'Procédure collective en cours']
      : professional
        ? [BODACC_POINTS.PROFESSIONAL_RECOVERY, 'Procédure de rétablissement professionnel']
        : [0, 'Aucune procédure publiée'];
  factors.push({
    factor: 'PROCEDURE',
    points,
    finding: state || collective ? `${finding} (BODACC du ${formatDate((state ?? collective)!.publishedOn)})` : finding,
  });

  const removal = all.find((one) => one.family === 'REMOVAL');
  factors.push({
    factor: 'REMOVAL',
    points: removal ? BODACC_POINTS.REMOVAL : 0,
    finding: removal ? `Radiation publiée au BODACC du ${formatDate(removal.publishedOn)}` : 'Aucune radiation publiée',
  });

  const dissolution = all.find((one) => one.family === 'CHANGE' && one.changes.includes('DISSOLUTION'));
  factors.push({
    factor: 'DISSOLUTION',
    points: dissolution ? BODACC_POINTS.DISSOLUTION : 0,
    finding: dissolution ? `Dissolution publiée au BODACC du ${formatDate(dissolution.publishedOn)}` : 'Aucune dissolution publiée',
  });

  const sale = all.find((one) => one.family === 'SALE' && one.seller && within(one.publishedOn, 24));
  factors.push({
    factor: 'SALE',
    points: sale ? BODACC_POINTS.SALE : 0,
    finding: sale ? `Fonds vendu ou cédé (BODACC du ${formatDate(sale.publishedOn)})` : 'Aucune vente du fonds depuis deux ans',
  });

  const registered = all
    .map((one) => one.registeredOn)
    .filter((day): day is string => day !== null)
    .sort()[0];
  const age = registered ? yearsBetween(registered, today) : null;
  const accounts = all
    .map((one) => one.accountsClosedOn)
    .filter((day): day is string => day !== null)
    .sort()
    .at(-1);
  const bound = legalForm !== null && FILES_ACCOUNTS.test(legalForm);
  const missing = bound && (age === null || age >= 2) && (!accounts || !within(accounts, 24));
  factors.push({
    factor: 'ACCOUNTS',
    points: missing ? BODACC_POINTS.ACCOUNTS : 0,
    finding: !bound
      ? 'Non évalué : forme juridique non tenue de publier ses comptes, ou inconnue'
      : missing
        ? accounts
          ? `Derniers comptes publiés : exercice clos le ${formatDate(accounts)}`
          : 'Aucun dépôt des comptes publié'
        : accounts
          ? `Comptes de l’exercice clos le ${formatDate(accounts)} déposés`
          : 'Entreprise de moins de deux ans',
  });

  const recent = new Set(all.filter((one) => one.family === 'CHANGE' && within(one.publishedOn, 12)).flatMap((one) => one.changes));
  const changed = (['MANAGEMENT', 'SEAT', 'CAPITAL'] as const).filter((change) => recent.has(change));
  const CHANGE_WORDS: Record<(typeof changed)[number], string> = { MANAGEMENT: 'direction', SEAT: 'siège', CAPITAL: 'capital' };
  factors.push({
    factor: 'CHANGES',
    points: changed.length * BODACC_POINTS.CHANGE,
    finding: changed.length
      ? `Depuis un an : ${changed.map((change) => CHANGE_WORDS[change]).join(', ')}`
      : 'Aucun changement de direction, de siège ni de capital depuis un an',
  });

  factors.push({
    factor: 'AGE',
    points: age === null ? 0 : age < 2 ? BODACC_POINTS.UNDER_TWO_YEARS : age < 5 ? BODACC_POINTS.UNDER_FIVE_YEARS : 0,
    finding:
      age === null
        ? 'Inconnue : aucune immatriculation publiée'
        : `Immatriculée le ${formatDate(registered!)} (${age < 1 ? 'moins d’un an' : `${age} an${age > 1 ? 's' : ''}`})`,
  });

  const score = cappedScore(factors.map((one) => one.points));
  return { score, level: levelOf(score), factors };
}

/** The sum of the points, at most 100. */
export const cappedScore = (points: readonly number[]) =>
  Math.min(
    100,
    points.reduce((sum, one) => sum + one, 0),
  );

/** One line of the scale: what the BODACC shows, and what it adds to the score. */
export interface BodaccRule {
  points: number;
  when: string;
}
const procedureRules = (): BodaccRule[] => {
  const seen = new Map<string, number>();
  for (const [points, state] of Object.values(PROCEDURE_POINTS)) seen.set(state, points);
  seen.set('Procédure de rétablissement professionnel', BODACC_POINTS.PROFESSIONAL_RECOVERY);
  return [...seen].map(([when, points]) => ({ points, when })).sort((a, b) => b.points - a.points);
};
/**
 * The whole scale of the score (« Paramètres techniques › BODACC », 19/12/2026), drawn from the points the score itself
 * uses: what each factor looks at, then each finding from the heaviest. A factor counts one finding, except the changes.
 */
export const BODACC_SCALE: Record<BodaccFactor, { reads: string; rules: BodaccRule[] }> = {
  PROCEDURE: { reads: 'L’état que donne le dernier jugement publié', rules: [...procedureRules(), { points: 0, when: 'Aucune procédure publiée' }] },
  REMOVAL: {
    reads: 'Une radiation du registre, quelle que soit sa date',
    rules: [
      { points: BODACC_POINTS.REMOVAL, when: 'Radiation publiée' },
      { points: 0, when: 'Aucune radiation publiée' },
    ],
  },
  DISSOLUTION: {
    reads: 'Une modification qui annonce la dissolution',
    rules: [
      { points: BODACC_POINTS.DISSOLUTION, when: 'Dissolution publiée' },
      { points: 0, when: 'Aucune dissolution publiée' },
    ],
  },
  SALE: {
    reads: 'Le fonds vendu ou cédé par le débiteur, depuis deux ans',
    rules: [
      { points: BODACC_POINTS.SALE, when: 'Fonds vendu ou cédé depuis moins de deux ans' },
      { points: 0, when: 'Aucune vente du fonds depuis deux ans' },
    ],
  },
  ACCOUNTS: {
    reads: 'Le dépôt des comptes d’un exercice clos depuis moins de deux ans, pour les SNC, SARL, SA et SAS',
    rules: [
      { points: BODACC_POINTS.ACCOUNTS, when: 'Aucun dépôt récent, société de plus de deux ans ou d’âge inconnu' },
      { points: 0, when: 'Comptes déposés, société de moins de deux ans, ou forme juridique non tenue de les publier' },
    ],
  },
  CHANGES: {
    reads: 'La direction, le siège et le capital, depuis un an : leurs points s’ajoutent',
    rules: [
      { points: 3 * BODACC_POINTS.CHANGE, when: 'Les trois ont changé' },
      { points: 2 * BODACC_POINTS.CHANGE, when: 'Deux ont changé' },
      { points: BODACC_POINTS.CHANGE, when: 'Un seul a changé' },
      { points: 0, when: 'Aucun changement depuis un an' },
    ],
  },
  AGE: {
    reads: 'Le temps écoulé depuis l’immatriculation',
    rules: [
      { points: BODACC_POINTS.UNDER_TWO_YEARS, when: 'Moins de deux ans' },
      { points: BODACC_POINTS.UNDER_FIVE_YEARS, when: 'De deux à cinq ans' },
      { points: 0, when: 'Cinq ans et plus, ou immatriculation non publiée' },
    ],
  },
};
/** The band of a level: « 25 à 49 ». */
export const bodaccBand = (level: BodaccLevel): [number, number] => {
  const order = bodaccLevel.options;
  const next = order[order.indexOf(level) + 1];
  return [BODACC_THRESHOLDS[level], next ? BODACC_THRESHOLDS[next] - 1 : 100];
};

/** What the page of a case says of the BODACC for its debtor. */
export const bodaccStatus = z.enum([
  /** Read, with a score. */
  'SCORED',
  /** A company with a SIREN, not read yet: within a few minutes. */
  'PENDING',
  /** « Non applicable (particulier) ». */
  'INDIVIDUAL',
  /** « Non applicable (entrepreneur individuel) »: no score for a sole trader (question 62); the daily watch still reads it. */
  'SOLE_TRADER',
  /** A company whose SIREN is not known. */
  'NO_SIREN',
  /** « BODACC » is off in Paramètres techniques. */
  'OFF',
]);
export type BodaccStatus = z.infer<typeof bodaccStatus>;
export const BODACC_STATUS_TEXT: Record<Exclude<BodaccStatus, 'SCORED'>, string> = {
  PENDING: 'Lecture du BODACC en attente',
  INDIVIDUAL: 'Non applicable (particulier)',
  SOLE_TRADER: 'Non applicable (entrepreneur individuel)',
  NO_SIREN: 'SIREN à compléter',
  OFF: 'BODACC désactivé',
};

export const debtorAnnouncement = z.object({
  id: z.string(),
  bodaccId: z.string(),
  kind: insolvencyKind,
  family: announcementFamily,
  publishedOn: z.iso.date(),
  court: z.string().nullable(),
  nature: insolvencyNature.nullable(),
  /** A few words of the announcement (its judgment, its description), 300 characters at most. */
  summary: z.string().nullable(),
  /** The mandataire judiciaire or the liquidator the judgment names, when it names one. */
  administrator: z.string().nullable(),
  url: z.string(),
});
export type DebtorAnnouncement = z.infer<typeof debtorAnnouncement>;
/** The announcements shown on a case, the most recent first. */
export const ANNOUNCEMENTS_SHOWN = 30;

export const debtorBodacc = z.object({
  status: bodaccStatus,
  score: z.number().int().min(0).max(100).nullable(),
  level: bodaccLevel.nullable(),
  factors: z.array(scoreFactor),
  /** When the BODACC was last read for this debtor. */
  checkedAt: z.iso.datetime().nullable(),
  announcements: z.array(debtorAnnouncement).max(ANNOUNCEMENTS_SHOWN),
  /** How many announcements were found, beyond those shown. */
  announcementCount: z.number().int().nonnegative(),
  /** « Actualiser »: whoever acts on the open case of a company with a SIREN, while the BODACC is on. */
  canRefresh: z.boolean(),
});
export type DebtorBodacc = z.infer<typeof debtorBodacc>;

/** The filter « Score BODACC » of Débiteurs: a level, or « Non applicable » (individuals, sole traders, unread). */
export const bodaccFilter = z.enum(['', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL', 'NONE']);
export type BodaccFilter = z.infer<typeof bodaccFilter>;

/** « 62/100 · Élevé ». */
export const scoreText = (score: number, level: BodaccLevel) => `${score}/100 · ${BODACC_LEVELS[level]}`;

/** « Actualiser » again for a debtor: not before this many minutes after the last reading or request. */
export const BODACC_REFRESH_MINUTES = 10;

/** « Lever la suspension » undone by « Annuler »: the notices it lifted, as the toast knows them. */
export const insolvencyRestoreBody = z.object({ count: z.number().int().min(1).max(1000) });
