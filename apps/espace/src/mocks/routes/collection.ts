import {
  administersOffice,
  agendaCalendar,
  CALENDAR_TYPE,
  calendarFileName,
  canActOnCase,
  canReadCase,
  handlesAsManager,
  PLAN_CONSENT,
  contactHours,
  LITIGATION_STAGES,
  litigationConsentBody,
  litigationFileBody,
  litigationStageBody,
  newReminder,
  type ContactChannel,
  type LitigationCase,
  filterPlans,
  plansBlocks,
  plansExportQuery,
  planCancellationBody,
  planDiscardBody,
  DISCARDABLE_PLAN_STATES,
  planRevisionBody,
  splitPlan,
  planDates,
  todayInParis,
  type PaymentPlan,
  type Reminder,
  type ReminderType,
  type Session,
  directs,
} from '@legarec/contracts';
import { http, HttpResponse } from 'msw';
import type { z } from 'zod';
import { audit } from '../audit';
import { done, exportResponse, forbidden, guarded, notFound, readsCases } from '../http';
import { actsOn, OFFICERS, readable, readPlansWith, remindInstallment, siretOfCase } from './cases';
import { contactCap, relancesText } from './settings';
import { reportPlansWith } from './steering';

type Info = { request: Request; params: Record<string, unknown> };
/**
 * The reminders, the litigation, the uncertain sendings and the plans follow the rule of the cases themselves, as the API
 * does (`app.can_read_case`, `app.can_act_on_case`): the Developer reads and acts on every case, a Director's
 * included (19/12/2026).
 */
const ownedBy = (officerId: string | null) => ({ officerId, officerRole: officerId ? (OFFICERS[officerId]?.role ?? 'CLAIMS_OFFICER') : null });
const reads = (session: Session, officerId: string | null) => canReadCase(session, ownedBy(officerId));
const acts = (session: Session, officerId: string | null) => canActOnCase(session, ownedBy(officerId));
/** Index of the closed stage, last of the litigation stages. */
const CLOSED = LITIGATION_STAGES.findIndex((stage) => stage.code === 'CLOSED');

const MD = ['md', 'Matériaux Delta'],
  ER = ['er', 'Énergies Rhône'],
  MT = ['mt', 'Médiatel'],
  TL = ['tl', 'TransAlp Leasing'],
  CH = ['ch', 'Crédit Horizon'],
  ALL = [null, 'Plusieurs créanciers'];
const EVENTS: [string, string | null, ReminderType, string, string | null, (string | null)[], string, boolean, boolean, string, string?][] = [
  ['11-03', '09:00', 'EMAIL', 'Fromagerie Durand', 'durand', ER, 'Relance n°1 (rappel amiable)', true, false, 'cl'],
  ['11-05', null, 'INSTALLMENT', 'SCI Les Tilleuls', null, MD, 'Échéance 2/4 · 3 517 €', true, false, 'cl'],
  ['11-05', null, 'INSTALLMENT', 'Cabinet Orsay', 'orsay', MT, 'Échéance 2/6 · 3 700 €', true, false, 'sm'],
  ['11-10', '10:00', 'SMS', 'Julie Mercier', null, CH, 'Rappel avant échéance', true, false, 'sm'],
  ['11-12', '09:00', 'EMAIL', 'Bâtiplus SAS', 'demo', MD, 'Relance n°2 (relance ferme)', true, false, 'cl'],
  ['11-12', '09:00', 'EMAIL', 'Groupe Hélio', 'helio', MT, 'Relance n°2 (relance ferme)', true, false, 'hb'],
  ['11-16', null, 'LETTER', 'Charpentes Bellet', null, MD, 'Mise en demeure LRAR', true, false, 'cl'],
  ['11-17', '14:00', 'CALL', 'Nordis Logistique', 'nordis', ER, 'Négociation du solde', true, false, 'sm'],
  ['11-19', '11:00', 'CALL', 'Bâtiplus SAS', 'demo', MD, 'Appel · sans réponse', true, false, 'cl'],
  ['11-21', '09:00', 'CALL', 'Bâtiplus SAS', 'demo', MD, 'Rappel de M. Ferrand · promesse obtenue', true, false, 'cl'],
  ['11-21', '10:00', 'SMS', 'Fromagerie Durand', 'durand', ER, 'Relance SMS J+21', false, true, 'cl'],
  ['11-21', '11:00', 'EMAIL', 'Atelier Mistral', 'mistral', MD, 'Répondre à la contestation', false, false, 'hb'],
  ['11-21', '15:00', 'CALL', 'Groupe Hélio', 'helio', MT, 'Confirmer la date de paiement', false, false, 'hb'],
  ['11-23', '10:30', 'CALL', 'Garage Valmont', 'valmont', TL, 'Dernier appel avant contentieux', false, false, 'cl'],
  ['11-23', '09:00', 'EMAIL', '5 débiteurs', null, ALL, 'Lot · relance n°2', false, true, 'cl'],
  ['11-24', '10:00', 'CALL', 'Groupe Hélio', 'helio', MT, 'Rappel programmé', false, false, 'hb'],
  ['11-24', '10:00', 'SMS', 'Fromagerie Durand', 'durand', ER, 'Relance SMS', false, true, 'cl', 'plafond de 1 SMS par semaine dépassé'],
  ['11-25', '09:00', 'EMAIL', 'Groupe Hélio', 'helio', MT, 'Relance n°3', false, true, 'hb'],
  ['11-26', null, 'LETTER', 'Menuiserie Rivoire', null, MD, 'Relance ferme par courrier', false, false, 'cl'],
  ['11-28', null, 'INSTALLMENT', 'Bâtiplus SAS', 'demo', MD, 'Promesse · 18 600 €', false, false, 'cl'],
  ['11-30', null, 'COURT_DEADLINE', 'Charpentes Bellet', null, MD, 'Fin du délai de mise en demeure', false, false, 'cl'],
  ['11-30', null, 'INSTALLMENT', 'Groupe Hélio', 'helio', MT, 'Promesse · 36 750 €', false, false, 'hb'],
  ['12-01', null, 'INSTALLMENT', 'Julie Mercier', null, CH, 'Échéance 8/12 · 240 €', false, false, 'sm'],
  ['12-02', null, 'COURT_DEADLINE', 'Menuiserie Arnal', null, MD, 'Fin du délai d’opposition', false, false, 'cl'],
  ['12-04', null, 'COURT_DEADLINE', 'Studio Pixelia', null, MT, 'Réponse en procédure simplifiée', false, false, 'hb'],
  ['12-05', null, 'INSTALLMENT', 'SCI Les Tilleuls', null, MD, 'Échéance 3/4 · 3 517 €', false, false, 'cl'],
  ['12-05', null, 'INSTALLMENT', 'Cabinet Orsay', 'orsay', MT, 'Échéance 3/6 · 3 700 €', false, false, 'sm'],
  ['12-05', null, 'COURT_DEADLINE', 'Transports Lemaire', null, TL, 'Versement des fonds saisis', false, false, 'cl'],
  ['12-07', '09:00', 'EMAIL', '12 débiteurs', null, ALL, 'Lot · relance n°1', false, true, 'cl'],
  ['12-10', null, 'LETTER', 'Garage Valmont', 'valmont', TL, 'Mise en demeure LRAR', false, false, 'cl'],
  ['12-15', null, 'INSTALLMENT', 'Bâtiplus SAS', 'demo', MD, 'Échéance 1/8 · 3 700 €', false, false, 'cl'],
  ['12-15', null, 'INSTALLMENT', 'Nordis Logistique', 'nordis', ER, 'Échéance 2/2 · 4 450 €', false, false, 'sm'],
];
const TODAY = '2026-11-21';
const planned = new Set<string>();
/** Planned by hand (the demo's or one added): never a scenario step, an installment nor a court deadline. */
const byHand = (item: Pick<Reminder, 'id' | 'automatic' | 'type'>) =>
  planned.has(item.id) || (!item.automatic && (['CALL', 'EMAIL', 'SMS', 'LETTER'] as string[]).includes(item.type));
/** Contacts of the same week (letters: same month) already planned for this debtor, done or not. */
const overCap = (type: ReminderType, debtor: string, date: string): string | null => {
  const caps = {
    CALL: ['calls', 'appels par semaine'],
    EMAIL: ['emails', 'e-mails par semaine'],
    SMS: ['sms', 'SMS par semaine'],
    LETTER: ['letters', 'courriers par mois'],
  } as const;
  const rule = caps[type as keyof typeof caps];
  if (!rule) return null;
  const week = (iso: string) => {
    const day = new Date(`${iso}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
    return day.toISOString().slice(0, 10);
  };
  const same = (iso: string) => (type === 'LETTER' ? iso.slice(0, 7) === date.slice(0, 7) : week(iso) === week(date));
  const cap = contactCap(rule[0]);
  const count = reminders.filter((item) => item.debtor === debtor && item.type === type && same(item.date)).length;
  return count >= cap ? `Plafond atteint : ${cap} ${rule[1]} pour ce débiteur` : null;
};
// As the API: the hours set day by day in Paramètres › Relances (question 160).
const CONTACTS: readonly ReminderType[] = ['EMAIL', 'SMS', 'CALL', 'LETTER'];
const outsideHours = (type: ReminderType, date: string, time: string): string | null =>
  CONTACTS.includes(type) ? contactHours(relancesText).outsideHours(type as ContactChannel, date, type === 'LETTER' ? null : time || null) : null;
const seedReminders = () =>
  EVENTS.map(([date, time, type, debtor, caseId, creditor, title, isDone, automatic, officerId, limit], index) => ({
    id: `r${index}`,
    date: `2026-${date}`,
    time,
    type,
    debtor,
    caseId,
    creditorId: creditor[0] ?? null,
    creditor: creditor[1] ?? '',
    title,
    done: isDone,
    automatic,
    officerId,
    limit: limit ?? null,
  }));
let reminders: Omit<Reminder, 'canAct'>[] = seedReminders();

const series = (total: number, dates: string[], paidCount: number, missedCount = 0): PaymentPlan['installments'] =>
  dates.map((date, index) => ({
    number: index + 1,
    date,
    amount: total * 100,
    state: index < paidCount ? 'PAID' : index < paidCount + missedCount ? 'MISSED' : 'UPCOMING',
  }));
const monthly = (start: string, count: number) =>
  Array.from({ length: count }, (_, index) => {
    const date = new Date(`${start}T00:00:00Z`);
    date.setUTCMonth(date.getUTCMonth() + index);
    return date.toISOString().slice(0, 10);
  });
/** What the list adds to a stored plan (17/12/2026): its version, who holds it, and its life. */
type StoredPlan = Omit<PaymentPlan, 'canAct' | 'canDelete' | 'version' | 'officer' | 'replacesOn' | 'expiresOn' | 'endedOn' | 'cancelReason'> &
  Partial<Pick<PaymentPlan, 'version' | 'replacesOn' | 'expiresOn' | 'endedOn' | 'cancelReason'>> & { officerId: string };
const seedPlans = (): StoredPlan[] => [
  {
    id: 'p1',
    caseId: 'tilleuls',
    debtor: 'SCI Les Tilleuls',
    identifier: 'SIRET 442 366 712 00028',
    creditorId: 'md',
    creditor: 'Matériaux Delta',
    total: 1407000,
    state: 'ON_TRACK',
    method: 'TRANSFER',
    installments: series(3517, monthly('2026-10-05', 4), 2),
    officerId: 'cl',
    // Signed by its debtor in its space with a code received by SMS (question 449).
    signature: { signedAt: '2026-09-28T08:42:17.000Z', signer: 'Hélène Martin', channel: 'SMS', signedDocumentId: 'd-p1-signe' },
  },
  {
    id: 'p2',
    caseId: 'orsay',
    debtor: 'Cabinet Orsay',
    identifier: 'SIRET 725 276 018 00084',
    creditorId: 'mt',
    creditor: 'Médiatel',
    total: 2220000,
    state: 'ON_TRACK',
    method: 'TRANSFER',
    installments: series(3700, monthly('2026-10-05', 6), 2),
    officerId: 'sm',
  },
  {
    id: 'p3',
    caseId: 'nordis',
    debtor: 'Nordis Logistique',
    identifier: 'SIRET 854 323 193 00045',
    creditorId: 'er',
    creditor: 'Énergies Rhône',
    total: 890000,
    state: 'DEFAULT',
    method: 'TRANSFER',
    installments: series(4450, monthly('2026-11-15', 2), 0, 1),
    officerId: 'sm',
  },
  {
    id: 'p4',
    caseId: 'lemaire',
    debtor: 'Transports Lemaire',
    identifier: 'SIRET 868 426 842 00068',
    creditorId: 'tl',
    creditor: 'TransAlp Leasing',
    total: 3150000,
    state: 'DEFAULT',
    method: 'CHEQUE',
    installments: series(5250, monthly('2026-08-10', 6), 1, 2),
    officerId: 'cl',
  },
  {
    id: 'p5',
    caseId: 'demo',
    debtor: 'Bâtiplus SAS',
    identifier: 'SIRET 512 334 871 00088',
    creditorId: 'md',
    creditor: 'Matériaux Delta',
    total: 2960000,
    state: 'WAITING_CREDITOR',
    method: 'TRANSFER',
    installments: series(3700, monthly('2026-12-15', 8), 0),
    officerId: 'cl',
  },
  {
    id: 'p6',
    caseId: 'mercier',
    debtor: 'Julie Mercier',
    identifier: 'Particulier',
    creditorId: 'ch',
    creditor: 'Crédit Horizon',
    total: 288000,
    state: 'ON_TRACK',
    method: 'CHEQUE',
    installments: series(240, monthly('2026-05-01', 12), 7),
    officerId: 'sm',
  },
  // Hors maquette (17/12/2026): a plan proposed and not yet signed, then plans ended, for « Signature attendue » and « Clos ».
  {
    id: 'p7',
    caseId: 'helio',
    debtor: 'Groupe Hélio',
    identifier: 'SIRET 319 935 185 00011',
    creditorId: 'mt',
    creditor: 'Médiatel',
    total: 3675000,
    state: 'WAITING_DEBTOR',
    method: 'TRANSFER',
    installments: series(6125, monthly('2027-01-05', 6), 0),
    officerId: 'hb',
    expiresOn: '2026-12-29',
  },
  {
    id: 'p8',
    caseId: 'castel',
    debtor: 'Imprimerie Castel',
    identifier: 'SIRET 571 049 741 00069',
    creditorId: 'tl',
    creditor: 'TransAlp Leasing',
    total: 540000,
    state: 'DONE',
    method: 'CHEQUE',
    installments: series(1800, monthly('2026-07-10', 3), 3),
    officerId: 'hb',
    endedOn: '2026-09-12',
  },
  {
    id: 'p9',
    caseId: 'valmont',
    debtor: 'Garage Valmont',
    identifier: 'SIRET 193 786 571 00094',
    creditorId: 'tl',
    creditor: 'TransAlp Leasing',
    total: 2390000,
    state: 'CANCELLED',
    method: 'TRANSFER',
    installments: series(3984, monthly('2026-06-15', 6), 2, 1),
    officerId: 'cl',
    endedOn: '2026-11-18',
    cancelReason: 'Passage en contentieux',
  },
];
let plans = seedPlans();
/** The days of Paramètres › Règles et validations (17/12/2026), as the API reads them. */
const PLAN_DAYS_DEMO = { tolerance: 8, expiry: 5, reminder: 3 };
/** Never signed, still open or ended: « Supprimer » (22/12/2026). */
const neverSigned = (plan: Pick<PaymentPlan, 'state' | 'signature' | 'installments'>) =>
  DISCARDABLE_PLAN_STATES.includes(plan.state) && !plan.signature && plan.installments.every((item) => item.state !== 'PAID');
const shownPlan = ({ officerId, ...plan }: StoredPlan, session: Session): PaymentPlan => ({
  version: 1,
  replacesOn: null,
  expiresOn: null,
  endedOn: null,
  cancelReason: null,
  ...plan,
  officerId,
  officer: OFFICERS[officerId]?.name ?? null,
  canAct: acts(session, officerId),
  canDelete: acts(session, officerId) && neverSigned(plan),
});
const OPEN = ['ON_TRACK', 'DEFAULT', 'PENDING_MANAGER', 'WAITING_CREDITOR', 'WAITING_DEBTOR'];
/** Accepted by its debtor: « À jour » or « En défaut », both active for the API (it never writes a default). */
const running = (plan: { state: PaymentPlan['state'] }) => plan.state === 'ON_TRACK' || plan.state === 'DEFAULT';
// A plan on track suspends the reminders of its case, as the API (question 303, 07/12/2026): in default, it suspends nothing.
readPlansWith((caseId) => plans.some((plan) => plan.caseId === caseId && plan.state === 'ON_TRACK'));
const seedRequests = () => [
  {
    id: 'q1',
    kind: 'MANAGER' as 'MANAGER' | 'DEBTOR',
    caseId: 'demo',
    debtor: 'Bâtiplus SAS',
    creditor: 'Matériaux Delta',
    plan: '29 600 € en 8 mensualités de 3 700 € à partir du 15/12',
    origin: 'Proposé par Thomas Giraud · accord écrit du créancier reçu le 21/11',
    flag: 'Au-delà de 6 mois',
    tone: 'warning',
    decision: null as string | null,
    version: 1,
  },
  {
    id: 'q2',
    // Asked from the payment space (17/12/2026): answered by proposing a plan, the message stays in E-mails.
    kind: 'DEBTOR' as 'MANAGER' | 'DEBTOR',
    caseId: 'durand',
    debtor: 'Fromagerie Durand',
    creditor: 'Énergies Rhône',
    plan: '5 320 € en 3 mensualités de 1 774 €',
    origin: 'Demandé par le débiteur depuis son espace · 21/11 10:51',
    flag: 'Demande du débiteur',
    tone: 'info',
    decision: null as string | null,
    version: 1,
  },
  {
    id: 'q3',
    kind: 'MANAGER' as 'MANAGER' | 'DEBTOR',
    caseId: 'valmont',
    debtor: 'Garage Valmont',
    creditor: 'TransAlp Leasing',
    plan: '23 900 € en 12 mensualités de 1 992 €',
    origin: 'Proposé par Hugo Benali · accord du créancier en attente',
    flag: 'Accord créancier manquant',
    tone: 'danger',
    decision: null as string | null,
    version: 1,
  },
];
let requests = seedRequests();
/** Hors maquette: values of the demonstration, never real rates of the firm (typed by the Director). */
let interestRates: { kind: 'ECB' | 'LEGAL_INDIVIDUAL'; validFrom: string; rateBp: number; enteredBy: string; updatedAt: string }[] = [];

type StoredLitigation = Omit<LitigationCase, 'canAct'> & { officerId: string };
const step = (title: string, date: string, who: string) => ({ title, date, who });
/** `maquette/donnees-demo/Contentieux.json`, reduced to what the minimal follow-up keeps (question 163). */
const seedLitigation = (): StoredLitigation[] =>
  (
    [
      [
        'bellet',
        0,
        '2026-11-16',
        'Charpentes Bellet',
        '607 529 179 00006',
        MD,
        2730000,
        'Tribunal de commerce de Lyon',
        'Me Durieux, avocat',
        'RECEIVED',
        'cl',
        [step('Passage en contentieux', '2026-11-05', 'Claire Lambert'), step('Accord écrit du créancier reçu', '2026-11-05', 'Claire Lambert')],
      ],
      [
        'valmont',
        0,
        '2026-11-18',
        'Garage Valmont',
        '193 786 571 00094',
        TL,
        2390000,
        'Tribunal judiciaire de Grenoble',
        '',
        'WAITING',
        'cl',
        [step('Passage en contentieux', '2026-11-18', 'Claire Lambert')],
      ],
      [
        'fabre',
        1,
        '2026-11-04',
        'Électricité Fabre',
        '887 789 329 00018',
        ER,
        1248000,
        'Tribunal judiciaire de Valence',
        'Me Roche, avocate',
        'RECEIVED',
        'hb',
        [
          step('Passage en contentieux', '2026-10-02', 'Hugo Bernard'),
          step('Accord écrit du créancier reçu', '2026-10-02', 'Hugo Bernard'),
          step('Contentieux : Injonction de payer', '2026-11-04', 'Hugo Bernard'),
        ],
      ],
      [
        'pixelia',
        1,
        '2026-11-04',
        'Studio Pixelia',
        '979 217 429 00013',
        MT,
        396000,
        '',
        'Étude Garnier, commissaires de justice',
        'NOT_NEEDED',
        'hb',
        [step('Passage en contentieux', '2026-10-15', 'Hugo Bernard'), step('Contentieux : Injonction de payer', '2026-11-04', 'Hugo Bernard')],
      ],
      [
        'arnal',
        2,
        '2026-11-02',
        'Menuiserie Arnal',
        '280 967 928 00019',
        MD,
        1875000,
        'Tribunal de commerce de Lyon',
        'Étude Garnier',
        'RECEIVED',
        'cl',
        [
          step('Passage en contentieux', '2026-09-21', 'Claire Lambert'),
          step('Accord écrit du créancier reçu', '2026-09-21', 'Claire Lambert'),
          step('Contentieux : Injonction de payer', '2026-10-20', 'Claire Lambert'),
          step('Contentieux : Titre exécutoire', '2026-11-02', 'Claire Lambert'),
        ],
      ],
      [
        'lemaire',
        2,
        '2026-09-12',
        'Transports Lemaire',
        '868 426 842 00068',
        TL,
        3150000,
        'Tribunal judiciaire de Grenoble',
        'Étude Garnier',
        'RECEIVED',
        'cl',
        [
          step('Passage en contentieux', '2026-06-08', 'Claire Lambert'),
          step('Accord écrit du créancier reçu', '2026-06-10', 'Claire Lambert'),
          step('Contentieux : Injonction de payer', '2026-07-01', 'Claire Lambert'),
          step('Contentieux : Titre exécutoire', '2026-09-12', 'Claire Lambert'),
        ],
      ],
      [
        'morin',
        3,
        '2026-11-10',
        'Boulangerie Morin',
        '181 003 393 00012',
        CH,
        0,
        'Tribunal judiciaire de Lyon',
        'Me Durieux',
        'NOT_NEEDED',
        'sm',
        [
          step('Passage en contentieux', '2026-05-11', 'Sofia Martin'),
          step('Contentieux : Titre exécutoire', '2026-07-02', 'Sofia Martin'),
          step('Procédure close : recouvré', '2026-11-10', 'Sofia Martin'),
        ],
      ],
    ] as const
  ).map(([id, stage, stageSince, debtor, siret, [creditorId, creditor], amount, court, partnerName, consent, officerId, events]) => ({
    id,
    caseId: id,
    stage,
    stageSince,
    debtor,
    identifier: `SIRET ${siret}`,
    creditorId: creditorId ?? '',
    creditor: creditor ?? '',
    amount,
    balance: amount,
    court,
    partnerName,
    consent,
    events: [...events],
    version: 1,
    officerId,
  }));
let litigation = seedLitigation();
/** An e-mail of the demo case taken by Resend without a clear answer, long enough ago to be decided by a person. */
const seedUncertain = () => [
  {
    id: 'u1',
    caseId: 'demo',
    reference: 'LGR-2026-00142',
    siret: '51233487100088',
    debtor: 'Bâtiplus SAS',
    channel: 'EMAIL' as const,
    level: 2,
    letter: null,
    askedAt: '2026-11-18T08:30:00.000Z',
    officerId: 'cl',
  },
  {
    id: 'u2',
    caseId: 'demo',
    reference: 'LGR-2026-00142',
    siret: '51233487100088',
    debtor: 'Bâtiplus SAS',
    channel: 'REGISTERED_LETTER' as const,
    level: null,
    letter: 'FORMAL_NOTICE' as const,
    askedAt: '2026-11-19T09:00:00.000Z',
    officerId: 'cl',
  },
];
let uncertain = seedUncertain();
/** As the API: the Collection manager, the Director on their cases, the Developer for the Director (question 410). */
const decides = (session: Session) => directs(session.role) || handlesAsManager(session);
/**
 * « Dossiers en échéancier » of a template of the reports (question 471): the plans that run, read as the cases themselves
 * are (a creditor filter never shows another's), as the API.
 */
reportPlansWith((session, creditor) =>
  plans
    .filter((plan) => (plan.state === 'ON_TRACK' || plan.state === 'DEFAULT') && reads(session, plan.officerId))
    .filter((plan) => creditor === 'all' || plan.creditorId === creditor)
    .map((plan) => {
      const paid = plan.installments.filter((row) => row.state === 'PAID').length;
      return {
        debtor: plan.debtor,
        reference: readable(session).find((item) => item.id === plan.caseId)?.reference ?? plan.caseId,
        total: plan.total,
        paid,
        remaining: plan.installments.length - paid,
        nextDue: plan.installments.find((row) => row.state !== 'PAID')?.date ?? null,
        late: plan.state === 'DEFAULT' || plan.installments.some((row) => row.state === 'MISSED'),
      };
    }),
);

export const resetCollection = () => {
  uncertain = seedUncertain();
  planned.clear();
  reminders = seedReminders();
  requests = seedRequests();
  plans = seedPlans();
  interestRates = [];
  litigation = seedLitigation();
};
const nameOf = (session: Session) => `${session.firstName} ${session.lastName}`;
const conflict = (code: string) => HttpResponse.json({ code }, { status: 409 });
/** A change to a litigation file: by whoever acts on its case, on the version that was shown, never once closed. */
const followed = <S extends z.ZodType<{ version: number }>>(
  schema: S,
  apply: (item: StoredLitigation, body: z.infer<S>, session: Session) => Response | undefined | void,
) =>
  guarded<Info>(readsCases, async ({ request, params }, session) => {
    const body = schema.safeParse(await request.json());
    if (!body.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
    const item = litigation.find((entry) => entry.id === params.id && reads(session, entry.officerId));
    if (!item) return notFound();
    if (!acts(session, item.officerId)) return forbidden();
    if (item.stage === CLOSED) return conflict('LITIGATION_CLOSED');
    if (item.version !== body.data.version) return conflict('CHANGED');
    const refused = apply(item, body.data, session);
    if (refused) return refused;
    item.version += 1;
    return done();
  });

export const collectionHandlers = [
  http.get(
    '/api/sendings/uncertain',
    guarded(readsCases, (_info, session) =>
      !decides(session)
        ? forbidden()
        : HttpResponse.json({ items: uncertain.filter((item) => acts(session, item.officerId)).map(({ officerId: _officer, ...item }) => item) }),
    ),
  ),
  http.put(
    '/api/sendings/:id/settlement',
    guarded<Info>(readsCases, async ({ params, request }, session) => {
      if (!decides(session)) return forbidden();
      const { outcome } = (await request.json()) as { outcome?: string };
      if (outcome !== 'SENT' && outcome !== 'NOT_SENT') return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const item = uncertain.find((entry) => entry.id === params.id);
      if (!item) return notFound();
      if (!acts(session, item.officerId)) return forbidden();
      uncertain = uncertain.filter((entry) => entry.id !== item.id);
      audit(session, outcome === 'SENT' ? 'Envoi incertain noté parti' : 'Envoi incertain noté non parti');
      return done();
    }),
  ),
  http.get(
    '/api/reminders',
    guarded(readsCases, (_info, session) =>
      HttpResponse.json({
        today: '2026-11-21',
        items: reminders.filter((item) => reads(session, item.officerId)).map((item) => ({ ...item, canAct: acts(session, item.officerId) })),
        weekly: { emails: 34, sms: 12, letters: 5 },
      }),
    ),
  ),
  http.get(
    '/api/reminders/targets',
    guarded(readsCases, (_info, session) =>
      HttpResponse.json({
        items: readable(session)
          .filter((item) => actsOn(session, item.id))
          .map((item) => ({ id: item.id, name: item.name, creditor: item.creditor, reference: item.reference, siret: siretOfCase(item) })),
      }),
    ),
  ),
  // « Exporter l'agenda » (13/12/2026): the reminders still to do on one's own cases, as the API writes them.
  http.get(
    '/api/reminders/calendar',
    guarded(readsCases, (_info, session) => {
      const references = new Map(readable(session).map((item) => [item.id, item.reference]));
      const events = reminders
        .filter((item) => item.officerId === session.userId && !item.done && item.caseId !== null && item.date >= TODAY)
        .map((item) => ({
          id: item.id,
          day: item.date,
          time: item.time,
          type: item.type,
          reference: references.get(item.caseId!) ?? item.caseId!,
          caseId: item.caseId!,
        }));
      audit(session, `Export de l’agenda des relances : ${events.length} relances`);
      return new HttpResponse(agendaCalendar(events, { origin: 'https://espace.legarec.fr' }), {
        headers: { 'content-type': CALENDAR_TYPE, 'content-disposition': `attachment; filename="${calendarFileName(TODAY)}"` },
      });
    }),
  ),
  http.post(
    '/api/reminders',
    guarded<Info>(readsCases, async ({ request }, session) => {
      const parsed = newReminder.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const { caseId, type, date, time, title } = parsed.data;
      if (date < TODAY) return HttpResponse.json({ code: 'PAST_DATE' }, { status: 422 });
      const item = readable(session).find((entry) => entry.id === caseId);
      if (!item || !actsOn(session, caseId)) return forbidden();
      const limit = outsideHours(type, date, time) ?? overCap(type, item.name, date);
      const id = crypto.randomUUID();
      planned.add(id);
      audit(session, 'Relance planifiée');
      reminders = [
        ...reminders,
        {
          id,
          date,
          time: time || null,
          type,
          debtor: item.name,
          caseId,
          creditorId: item.creditorId,
          creditor: item.creditor,
          title,
          done: false,
          automatic: false,
          officerId: item.officerId,
          limit,
        },
      ];
      return HttpResponse.json({ id, limit });
    }),
  ),
  http.delete(
    '/api/reminders/:id',
    guarded<Info>(readsCases, ({ params }, session) => {
      const item = reminders.find((entry) => entry.id === params.id);
      if (!item) return notFound();
      // Only a reminder planned by hand, never a scenario step, an installment nor a court deadline.
      if (!acts(session, item.officerId) || item.done || !byHand(item)) return forbidden();
      audit(session, 'Relance planifiée supprimée');
      planned.delete(item.id);
      reminders = reminders.filter((entry) => entry !== item);
      return done();
    }),
  ),
  http.put(
    '/api/reminders/:id',
    guarded<Info>(readsCases, async ({ params, request }, session) => {
      const item = reminders.find((entry) => entry.id === params.id);
      if (!item) return notFound();
      if (!acts(session, item.officerId)) return forbidden();
      const body = (await request.json()) as Partial<Pick<Reminder, 'date' | 'time' | 'done' | 'type' | 'title'>>;
      // Done, it stays as it is (as PostgreSQL); the channel and the object change only on one planned by hand (19/12/2026).
      if (item.done && !(body.done === true && body.date === undefined && body.time === undefined)) return conflict('DONE');
      if ((body.type !== undefined || body.title !== undefined) && !byHand(item)) return forbidden();
      for (const key of ['date', 'done', 'type', 'title'] as const) if (body[key] !== undefined) Object.assign(item, { [key]: body[key] });
      if (body.time !== undefined) item.time = body.time || null;
      return done();
    }),
  ),
  http.get(
    '/api/payment-plans',
    guarded(readsCases, (_info, session) => {
      const visible = plans.filter((plan) => reads(session, plan.officerId));
      const manager = session.role === 'COLLECTION_MANAGER';
      const { role } = session;
      return HttpResponse.json({
        plans: visible.map((plan) => shownPlan(plan, session)),
        // The Responsable decides the plans beyond the mandate; whoever acts on its case answers a debtor's request.
        requests: requests
          .filter((item) => item.kind === 'DEBTOR' || role !== 'CLAIMS_OFFICER')
          .map((item) => ({ ...item, canAct: item.kind === 'DEBTOR' ? actsOn(session, item.caseId) : manager })),
        canValidate: manager,
        thresholdMonths: 6,
        days: PLAN_DAYS_DEMO,
        stats:
          role === 'CLAIMS_OFFICER'
            ? { active: visible.length, remaining: 1840000, nextMonth: 740000, nextMonthCount: 2, honored: 88, defaults: 0 }
            : { active: 38, remaining: 31248000, nextMonth: 4260000, nextMonthCount: 51, honored: 91, defaults: 4 },
        simulation:
          role === 'DIRECTOR'
            ? { caseId: 'lagarde', debtor: 'Hôtel Lagarde', creditor: 'Énergies Rhône', balance: 1190000, ownedByDirector: true, thresholdMonths: 6 }
            : manager
              ? { caseId: 'mistral', debtor: 'Atelier Mistral', creditor: 'Matériaux Delta', balance: 1832000, ownedByDirector: false, thresholdMonths: 6 }
              : // A case without a plan (21/12/2026): the API keeps one open plan per case.
                { caseId: 'durand', debtor: 'Fromagerie Durand', creditor: 'Énergies Rhône', balance: 624000, ownedByDirector: false, thresholdMonths: 6 },
      });
    }),
  ),
  // « Vérifier la signature » (question 449): the proof kept, its seal and the fingerprint of its PDF checked again.
  http.get(
    '/api/payment-plans/:id/signature',
    guarded<Info>(readsCases, ({ params }, session) => {
      const plan = plans.find((entry) => entry.id === params.id && reads(session, entry.officerId));
      if (!plan?.signature) return notFound();
      return HttpResponse.json({
        planId: plan.id,
        signer: plan.signature.signer,
        signedAt: plan.signature.signedAt,
        ip: '192.0.2.44',
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)',
        channel: plan.signature.channel,
        destination: '06 •• •• •• 42',
        phone: plan.signature.channel === 'SMS' ? '0612345642' : null,
        consentText: PLAN_CONSENT.text,
        consentVersion: PLAN_CONSENT.version,
        documentSha256: '3f6c'.repeat(16),
        seal: '9a1e'.repeat(16),
        signedDocumentId: plan.signature.signedDocumentId,
        sealValid: true,
        documentValid: true,
      });
    }),
  ),
  http.get(
    '/api/payment-plans/simulation/:id',
    guarded<Info>(readsCases, ({ params }, session) => {
      const item = readable(session).find((entry) => entry.id === params.id);
      if (!item) return notFound();
      if (!actsOn(session, item.id)) return forbidden();
      const plan = plans.find((entry) => entry.caseId === item.id);
      const balance = plan ? plan.installments.filter((entry) => entry.state !== 'PAID').reduce((sum, entry) => sum + entry.amount, 0) : item.amount;
      return HttpResponse.json({
        caseId: item.id,
        debtor: item.name,
        creditor: item.creditor,
        balance,
        ownedByDirector: item.officerId === 'ad',
        thresholdMonths: 6,
      });
    }),
  ),
  http.post(
    '/api/payment-plans',
    guarded<Info>(readsCases, async ({ request }, session) => {
      const body = (await request.json()) as { caseId: string; months: number; method: 'TRANSFER' | 'CHEQUE'; expected: number };
      // A case that is not shown does not exist (API: 404, never 403).
      const entry = readable(session).find((item) => item.id === body.caseId);
      if (!entry) return notFound();
      if (!actsOn(session, body.caseId)) return forbidden();
      // As PostgreSQL (`payment_plans_one_open`): one open plan per case; « Modifier le plan » replaces it.
      if (plans.some((plan) => plan.caseId === body.caseId && OPEN.includes(plan.state))) return conflict('CHANGED');
      // Kept, so that the tab « Échéancier » of the debtor shows it (21/12/2026), as the API does.
      const today = todayInParis();
      const dates = planDates(body.months, today);
      plans.push({
        id: `p-${body.caseId}-${plans.length + 1}`,
        caseId: body.caseId,
        debtor: entry.name,
        identifier: entry.identifier,
        creditorId: entry.creditorId,
        creditor: entry.creditor,
        total: body.expected,
        state: body.months > 6 ? 'PENDING_MANAGER' : 'WAITING_DEBTOR',
        method: body.method,
        installments: splitPlan(body.expected, body.months).map((amount, index) => ({
          number: index + 1,
          date: dates[index] ?? today,
          amount,
          state: 'UPCOMING',
        })),
        officerId: entry.officerId ?? session.userId,
        expiresOn: body.months > 6 ? null : new Date(Date.parse(`${today}T12:00:00Z`) + 5 * 86_400_000).toISOString().slice(0, 10),
      });
      audit(session, `Échéancier proposé en ${body.months} mensualités`);
      return HttpResponse.json({ notice: body.months > 6 ? null : 'SENT' });
    }),
  ),
  http.put(
    '/api/payment-plans/requests/:id',
    guarded<Info>(
      (session) => session.role === 'COLLECTION_MANAGER',
      async ({ params, request }) => {
        const item = requests.find((entry) => entry.id === params.id);
        if (!item) return notFound();
        item.decision = ((await request.json()) as { decision: string }).decision;
        return done();
      },
    ),
  ),
  // « Exporter » of Échéanciers (17/12/2026): the plans of the list with its filters, the search in the body.
  http.post(
    '/api/payment-plans/export',
    guarded<Info>(readsCases, async ({ request }, session) => {
      const { query } = (await request.json()) as { query: string };
      const filters = plansExportQuery.parse(Object.fromEntries(new URL(request.url).searchParams));
      const shown = filterPlans(
        plans.filter((plan) => reads(session, plan.officerId)).map((plan) => shownPlan(plan, session)),
        { ...filters, query },
        todayInParis(),
      );
      audit(session, `Export des échéanciers : ${shown.length} plans`);
      return exportResponse(plansBlocks(shown), 'echeanciers', request);
    }),
  ),
  // « Annuler le plan » (17/12/2026): an open plan of a case one acts on, at the version shown, with a reason.
  http.post(
    '/api/payment-plans/:id/cancellation',
    guarded<Info>(readsCases, async ({ params, request }, session) => {
      const plan = plans.find((item) => item.id === params.id && reads(session, item.officerId));
      if (!plan) return notFound();
      if (!acts(session, plan.officerId)) return forbidden();
      const body = planCancellationBody.safeParse(await request.json());
      if (!body.success) return HttpResponse.json({ code: 'VALIDATION' }, { status: 422 });
      if (!OPEN.includes(plan.state) || (plan.version ?? 1) !== body.data.version) return conflict('CHANGED');
      Object.assign(plan, { state: 'CANCELLED', endedOn: todayInParis(), cancelReason: body.data.reason, version: (plan.version ?? 1) + 1 });
      audit(session, `Échéancier de ${plan.installments.length} mois annulé`);
      return done();
    }),
  ),
  // « Supprimer » a plan never signed (19/12/2026): waiting for the manager, the creditor or the debtor.
  http.post(
    '/api/payment-plans/:id/deletion',
    guarded<Info>(readsCases, async ({ params, request }, session) => {
      const plan = plans.find((item) => item.id === params.id && reads(session, item.officerId));
      if (!plan) return notFound();
      if (!acts(session, plan.officerId)) return forbidden();
      const body = planDiscardBody.safeParse(await request.json());
      if (!body.success) return HttpResponse.json({ code: 'VALIDATION' }, { status: 422 });
      if (!neverSigned(plan) || (plan.version ?? 1) !== body.data.version) return conflict('CHANGED');
      plans = plans.filter((item) => item !== plan);
      audit(session, `Échéancier de ${plan.installments.length} mois jamais signé supprimé`);
      return done();
    }),
  ),
  // « Modifier le plan » (17/12/2026): a new version replaces the open plan, which is cancelled; signed again.
  http.post(
    '/api/payment-plans/:id/revision',
    guarded<Info>(readsCases, async ({ params, request }, session) => {
      const plan = plans.find((item) => item.id === params.id && reads(session, item.officerId));
      if (!plan) return notFound();
      if (!acts(session, plan.officerId)) return forbidden();
      const body = planRevisionBody.safeParse(await request.json());
      if (!body.success) return HttpResponse.json({ code: 'VALIDATION' }, { status: 422 });
      if (!OPEN.includes(plan.state) || (plan.version ?? 1) !== body.data.version) return conflict('CHANGED');
      const balance = plan.installments.filter((entry) => entry.state !== 'PAID').reduce((sum, entry) => sum + entry.amount, 0);
      if (balance !== body.data.expected) return conflict('CHANGED');
      const today = todayInParis();
      const amounts = splitPlan(balance, body.data.months);
      const dates = planDates(body.data.months, today);
      Object.assign(plan, { state: 'CANCELLED', endedOn: today, cancelReason: 'Remplacé par une nouvelle version', version: (plan.version ?? 1) + 1 });
      plans.push({
        id: `${plan.id}-v${plan.version}`,
        caseId: plan.caseId,
        debtor: plan.debtor,
        identifier: plan.identifier,
        creditorId: plan.creditorId,
        creditor: plan.creditor,
        total: balance,
        state: body.data.months > 6 ? 'PENDING_MANAGER' : 'WAITING_DEBTOR',
        method: body.data.method,
        installments: amounts.map((amount, index) => ({ number: index + 1, date: dates[index] ?? today, amount, state: 'UPCOMING' })),
        officerId: plan.officerId,
        replacesOn: today,
        expiresOn: body.data.months > 6 ? null : new Date(Date.parse(`${today}T12:00:00Z`) + 5 * 86_400_000).toISOString().slice(0, 10),
      });
      audit(session, `Échéancier modifié : nouvelle version en ${body.data.months} mensualités`);
      return HttpResponse.json({ notice: body.data.months > 6 ? null : 'SENT' });
    }),
  ),
  // Rates of each semester (question 75): read by the team, typed by the Director or the manager on their behalf.
  http.get(
    '/api/interest-rates',
    guarded(
      (session) => session.role !== 'CREDITOR',
      (_info, session) =>
        HttpResponse.json({
          items: interestRates,
          canEdit: administersOffice(session),
        }),
    ),
  ),
  http.put(
    '/api/interest-rates',
    guarded(administersOffice, async ({ request }) => {
      const body = (await request.json()) as { kind: 'ECB' | 'LEGAL_INDIVIDUAL'; validFrom: string; rateBp: number };
      interestRates = [
        { ...body, enteredBy: 'Alice Durand', updatedAt: new Date().toISOString() },
        ...interestRates.filter((rate) => rate.kind !== body.kind || rate.validFrom !== body.validFrom),
      ];
      return done();
    }),
  ),
  http.post(
    '/api/interest-rates/removal',
    guarded(administersOffice, async ({ request }) => {
      const body = (await request.json()) as { kind: 'ECB' | 'LEGAL_INDIVIDUAL'; validFrom: string; expected: number };
      const found = interestRates.find((rate) => rate.kind === body.kind && rate.validFrom === body.validFrom);
      if (found?.rateBp !== body.expected) return conflict('CHANGED');
      interestRates = interestRates.filter((rate) => rate !== found);
      return done();
    }),
  ),
  http.post(
    '/api/payment-plans/:id/reminder',
    guarded<Info>(readsCases, async ({ params, request }, session) => {
      // As the API: the plan of a case one does not read does not exist; one read without acting on it is refused.
      const plan = plans.find((item) => item.id === params.id && reads(session, item.officerId));
      if (!plan) return notFound();
      if (!acts(session, plan.officerId)) return forbidden();
      // As the API (question 221): the next installment of a running plan, as the colleague confirmed it.
      const body = (await request.json()) as { number?: number; amount?: number };
      const due = running(plan) ? plan.installments.find((item) => item.state === 'UPCOMING') : undefined;
      if (!due) return conflict('NO_NEXT_INSTALLMENT');
      if (due.number !== body.number || due.amount !== body.amount) return conflict('INSTALLMENT_CHANGED');
      // Then the rules of a sending: the case, the firm, the cap of the debtor.
      const refusal = remindInstallment(plan.caseId, plan.debtor);
      return refusal ? conflict(refusal) : done();
    }),
  ),
  http.get(
    '/api/litigation',
    guarded(readsCases, (_info, session) => {
      const visible = litigation.filter((item) => reads(session, item.officerId));
      const open = visible.filter((item) => item.stage < CLOSED);
      return HttpResponse.json({
        cases: visible.map(({ officerId, ...item }) => ({ ...item, canAct: item.stage < CLOSED && acts(session, officerId) })),
        stageTotals: LITIGATION_STAGES.map((_, index) => {
          const list = visible.filter((item) => item.stage === index);
          return { count: list.length, amount: list.reduce((sum, item) => sum + item.amount, 0) };
        }),
        stats: {
          amount: open.reduce((sum, item) => sum + item.amount, 0),
          count: open.length,
          titles: visible.filter((item) => item.events.some((event) => event.title === 'Contentieux : Titre exécutoire' && event.date.startsWith('2026')))
            .length,
          waiting: open.filter((item) => item.consent === 'WAITING').length,
        },
      });
    }),
  ),
  http.put(
    '/api/litigation/:id',
    followed(litigationFileBody, (item, body) => {
      item.court = body.court;
      item.partnerName = body.partnerName;
    }),
  ),
  http.post(
    '/api/litigation/:id/stage',
    followed(litigationStageBody, (item, body, session) => {
      const next = LITIGATION_STAGES.findIndex((stage) => stage.code === body.stage);
      if (body.stage === 'CLOSED') {
        if (body.expectedOutcome !== (item.balance === 0 ? 'SETTLED' : 'LOST')) return conflict('CHANGED');
        item.events.push(step(item.balance === 0 ? 'Procédure close : recouvré' : 'Procédure close : irrécouvrable', TODAY, nameOf(session)));
      } else {
        if (next !== item.stage + 1) return conflict('CHANGED');
        if (item.consent === 'WAITING') return conflict('CONSENT_AWAITED');
        item.events.push(step(`Contentieux : ${LITIGATION_STAGES[next]?.label ?? ''}`, TODAY, nameOf(session)));
      }
      item.stage = next;
      item.stageSince = TODAY;
      return undefined;
    }),
  ),
  http.post(
    '/api/litigation/:id/consent',
    followed(litigationConsentBody, (item, _body, session) => {
      if (item.consent !== 'WAITING') return conflict('CHANGED');
      item.consent = 'RECEIVED';
      item.events.push(step('Accord écrit du créancier reçu', TODAY, nameOf(session)));
      return undefined;
    }),
  ),
];
