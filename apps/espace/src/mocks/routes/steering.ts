import {
  UNIQUE_ROLES,
  newMember,
  normalizeSignInId,
  staffRole,
  canAccessBilling,
  administersOffice,
  handlesAsManager,
  hasDelegation,
  ROLE_LABELS,
  type Agent,
  type BillingData,
  type BillingDraft,
  type BillingPeriod,
  billingPeriodDays,
  billingPreviewBody,
  type BillingStatistics,
  billingStatisticsQuery,
  billingTotals,
  COMMERCIAL_SUBJECTS,
  isOwnTemplate,
  commercialStatus,
  formatCents,
  type CommercialRead,
  CONTRACT_TEMPLATES,
  MANUAL_INVOICE_TEMPLATES,
  QUOTE_TEMPLATES,
  monthsAfter,
  readContractTerms,
  todayInParis,
  activityStart,
  reached,
  type MemberActivity,
  type Member,
  type NotificationItem,
  type Role,
  type Session,
  memberChanges,
  removeMemberBody,
  reportCommentDecision,
  creditorReportDraft,
  creditorReportQuery,
  creditorReportSend,
  type creditorReport,
  reportCommentQuery,
  reportPdfBody,
  type reportComment,
  reportsBlocks,
  reportsExportQuery,
  scheduledReportBody,
  scheduledReportMeta,
  teamBlocks,
  type reportsData,
  type TeamFigures,
  type teamData,
  writesCreditorReports,
  REPORT_TEMPLATES_MAX,
  reportPdfRequest,
  reportTemplateAsk,
  reportTemplateBody,
  templateExportOf,
  compareKpis,
  REPORT_SHEET_COLUMNS,
  type ReportExtras,
  type reportsPeriod,
  type ReportTemplate,
  type ReportTemplateBody,
  type reportTemplateSuggestion,
  directs,
} from '@legarec/contracts';
import { http, HttpResponse } from 'msw';
import type { z } from 'zod';
import { personalMobileOf } from './account';
import dashboardData from '../dashboard.json';
import { correctedStatus, creditNotesIssued, leftOnInvoice } from './creditNotes';
import { firmText } from './settings';
import { billingPageFor, ownBillingTemplate } from './templates';
import { audit } from '../audit';
import { exportResponse, done, forbidden, guarded, notFound, staffWithCases } from '../http';
import { addMailboxRequest, closeMailboxRequestOf } from '../mailboxRequests';
import { state } from '../state';
import { mayRead } from '../visibility';

type Info = { request: Request; params: Record<string, unknown> };
const n = (
  id: string,
  kind: NotificationItem['kind'],
  unread: boolean,
  day: NotificationItem['day'],
  time: string,
  text: string,
  meta: string,
  href: string,
  cta: string,
): NotificationItem => ({ id, kind, unread, day, time, text, meta, href, cta });
const seedNotifications = () => [
  n(
    'n1',
    'PAYMENT',
    true,
    'TODAY',
    '11:07',
    'Nordis Logistique a versé 12 500 € : promesse de paiement tenue',
    'Énergies Rhône',
    '/debiteurs/nordis',
    'Rapprocher',
  ),
  n(
    'n2',
    'MESSAGE',
    true,
    'TODAY',
    '10:52',
    'Julien Ferrand (Bâtiplus SAS) demande un échéancier pour le solde de 29 600 €',
    'Matériaux Delta',
    '/e-mails',
    'Répondre',
  ),
  n(
    'n3',
    'LITIGATION',
    true,
    'TODAY',
    '10:15',
    'Le délai de mise en demeure de Charpentes Bellet expire dans 9 jours',
    'Matériaux Delta',
    '/contentieux',
    'Voir la procédure',
  ),
  n(
    'n4',
    'CREDITOR',
    true,
    'TODAY',
    '09:30',
    'Matériaux Delta a validé l’échéancier de 8 mois pour Bâtiplus SAS',
    'Accord du créancier',
    '/echeanciers',
    'Envoyer au débiteur',
  ),
  n('n5', 'REMINDER', false, 'TODAY', '08:00', '7 relances automatiques envoyées ce matin', 'Scénario B2B standard', '/relances', 'Voir l’agenda'),
  n(
    'n6',
    'MESSAGE',
    false,
    'YESTERDAY',
    '16:41',
    'E-mail non remis à Garage Valmont : adresse invalide',
    'TransAlp Leasing',
    '/e-mails',
    'Corriger le contact',
  ),
  n('n7', 'SYSTEM', false, 'YESTERDAY', '14:20', 'Import terminé : 96 nouvelles factures pour Médiatel', 'Import CSV', '/creanciers/mt', 'Voir le créancier'),
  n('n8', 'CREDITOR', false, 'YESTERDAY', '11:05', 'Médiatel : mandat à renouveler avant le 31/12/2026', 'Convention', '/creanciers', 'Ouvrir le mandat'),
  n(
    'n9',
    'REMINDER',
    false,
    'EARLIER',
    '19 nov.',
    'Échéance impayée : Transports Lemaire (5 250 €), deuxième incident',
    'TransAlp Leasing',
    '/echeanciers',
    'Voir le plan',
  ),
  n(
    'n10',
    'LITIGATION',
    false,
    'EARLIER',
    '17 nov.',
    'Saisie-attribution effectuée sur le compte de Transports Lemaire',
    'Étude Garnier',
    '/contentieux',
    'Voir l’acte',
  ),
  n(
    'n11',
    'SYSTEM',
    false,
    'EARLIER',
    '15 nov.',
    'Reversement de 38 420 € effectué à Matériaux Delta',
    'Relevé envoyé au créancier',
    '/creanciers/md',
    'Voir le relevé',
  ),
];
let notifications = seedNotifications();
/** The examples of the mock-up, then those added from the screen (frequency and recipients known). */
const seedScheduled = (): z.infer<typeof reportsData>['scheduled'] => [
  { id: 'r1', title: 'Rapport mensuel créancier', meta: 'Chaque créancier · le 5 du mois · PDF par e-mail', active: true },
  { id: 'r2', title: 'Relevé de reversement', meta: 'Avec chaque reversement · PDF + CSV', active: true },
  { id: 'r3', title: 'Synthèse hebdomadaire équipe', meta: 'Lundi 8:00 · direction', active: true },
  { id: 'r4', title: 'Balance âgée détaillée', meta: 'Trimestriel · Excel', active: false },
];
let scheduled = seedScheduled();
type ExampleKpi = z.infer<typeof reportsData>['periods']['month']['kpis'][number];
/** As the API: what the figure counts, its change against the previous period, the share it is. */
const k = (label: string, value: string, delta: string, more: Partial<ExampleKpi> = {}): ExampleKpi => ({ label, value, delta, tone: 'neutral', ...more });
const vs = (percent: number, versus: string) => ({ change: { percent, versus } });
const bars = (rows: [string, number, number][]) =>
  rows.map(([label, entrusted, recovered]) => ({ label, entrusted: entrusted * 100_000, recovered: recovered * 100_000 }));
const PERIODS = {
  month: {
    text: 'Novembre 2026 (au 21/11)',
    kpis: [
      k('Recouvré', '186 420 €', '96 paiements', vs(12.4, 'octobre')),
      k('Nouvelles créances confiées', '214 300 €', '96 factures', vs(-3.2, 'octobre')),
      k('Taux de recouvrement', '58 %', '612 factures soldées sur 1 108', { percent: 58 }),
      k('Honoraires', '15 880 €', '12 factures', vs(9, 'octobre')),
    ],
    bars: bars([
      ['1–7', 52, 58],
      ['8–14', 61, 64],
      ['15–21', 58, 64],
    ]),
  },
  quarter: {
    text: '4e trimestre 2026 (au 21/11)',
    kpis: [
      k('Recouvré', '352 400 €', '184 paiements', vs(6.8, 'T3')),
      k('Nouvelles créances confiées', '442 300 €', '204 factures', vs(4.1, 'T3')),
      k('Taux de recouvrement', '56 %', '612 factures soldées sur 1 108', { percent: 56 }),
      k('Honoraires', '29 960 €', '23 factures', vs(5, 'T3')),
    ],
    bars: bars([
      ['Octobre', 228, 166],
      ['Novembre', 214, 186],
    ]),
  },
  year: {
    text: 'Année 2026 (au 21/11)',
    kpis: [
      k('Recouvré', '1 578 000 €', '824 paiements', vs(18, '2025')),
      // « 2,18 M€ » in the mock-up: written as the API writes it, by the shared formatter (decimal point, 13/12/2026).
      k('Nouvelles créances confiées', formatCents(218_000_000, { decimals: 'never' }), '1 108 factures', vs(7.5, '2025')),
      k('Taux de recouvrement', '55 %', '612 factures soldées sur 1 108', { percent: 55 }),
      k('Irrécouvrable', '38 200 €', '2 dossiers', { tone: 'bad' }),
    ],
    bars: bars([
      ['Janv.', 182, 118],
      ['Févr.', 176, 124],
      ['Mars', 205, 131],
      ['Avr.', 190, 127],
      ['Mai', 198, 138],
      ['Juin', 211, 142],
      ['Juil.', 189, 151],
      ['Août', 154, 128],
      ['Sept.', 230, 167],
      ['Oct.', 228, 166],
      ['Nov.', 214, 186],
    ]),
  },
};
const AGENTS: Agent[] = [
  {
    id: 'cl',
    name: 'Camille Laurent',
    roleLabel: 'Responsable du recouvrement',
    scope: 'Tous les créanciers',
    presence: 'CALL',
    status: 'En appel · 04:32',
    calls: 18,
    goal: 40,
    reached: 11,
    promises: 4,
    promisedAmount: 3120000,
    cashed: 830000,
    average: '3 min 42',
    book: '24 dossiers prioritaires · 186 300 €',
    kept: 78,
    login: '8:02',
    pause: '18 min',
    live: 'En communication avec Bâtiplus SAS depuis 04:32',
    hours: [2, 3, 2, 1, 0, 2, 3, 3, 2, 0, 0],
  },
  {
    id: 'hb',
    name: 'Hugo Benali',
    roleLabel: 'Gestionnaire de créances',
    scope: 'Médiatel',
    presence: 'AVAILABLE',
    status: 'Disponible',
    calls: 31,
    goal: 40,
    reached: 17,
    promises: 6,
    promisedAmount: 3890000,
    cashed: 410000,
    average: '4 min 18',
    book: '52 débiteurs · 244 900 €',
    kept: 71,
    login: '7:55',
    pause: '25 min',
    live: null,
    hours: [3, 4, 4, 3, 1, 3, 4, 5, 4, 0, 0],
  },
  {
    id: 'sm',
    name: 'Sarah Morel',
    roleLabel: 'Gestionnaire de créances',
    scope: 'Énergies Rhône, Crédit Horizon',
    presence: 'PAUSE',
    status: 'En pause · 9 min',
    calls: 26,
    goal: 40,
    reached: 16,
    promises: 5,
    promisedAmount: 2260000,
    cashed: 1250000,
    average: '4 min 21',
    book: '99 débiteurs · 421 650 €',
    kept: 83,
    login: '8:10',
    pause: '41 min (en pause depuis 9 min)',
    live: null,
    hours: [2, 4, 3, 3, 1, 2, 4, 3, 4, 0, 0],
  },
  {
    id: 'tg',
    name: 'Thomas Giraud',
    roleLabel: 'Gestionnaire de créances',
    scope: 'Matériaux Delta, TransAlp Leasing',
    presence: 'AWAY',
    status: 'En congé · retour lundi',
    calls: 0,
    goal: 0,
    reached: 0,
    promises: 0,
    promisedAmount: 0,
    cashed: 0,
    average: '—',
    book: '97 débiteurs · 618 010 €',
    kept: 74,
    login: '—',
    pause: '—',
    live: null,
    hours: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
];
const c = (
  id: string,
  time: string,
  agentId: string,
  debtor: string,
  caseId: string | null,
  creditor: string,
  siret: string,
  direction: 'OUT' | 'IN',
  duration: string,
  result: string,
  tone: string,
  recording: string,
) => ({
  id,
  time,
  agentId,
  agent: AGENTS.find((item) => item.id === agentId)?.name ?? '',
  caseId,
  debtor,
  creditor,
  siret,
  direction,
  duration,
  result,
  tone,
  recording,
});
/** A second of silence, WAV 8 kHz 16 bits mono: what the simulated recordings hold. */
const silence = () => {
  const data = 16_000;
  const view = new DataView(new ArrayBuffer(44 + data));
  const text = (at: number, value: string) => [...value].forEach((char, index) => view.setUint8(at + index, char.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + data, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true);
  view.setUint32(28, 16_000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, data, true);
  return view.buffer;
};
const CALLS = [
  c('c1', '11:48', 'cl', 'Bâtiplus SAS', 'demo', 'Matériaux Delta', '512 334 871 00088', 'OUT', 'En cours', 'En cours', 'success', 'LIVE'),
  c('c2', '11:42', 'hb', 'Groupe Hélio', 'helio', 'Médiatel', '319 935 185 00011', 'OUT', '6 min 12', 'Échéancier', 'warning', 'AVAILABLE'),
  c('c3', '11:31', 'sm', 'Nordis Logistique', 'nordis', 'Énergies Rhône', '854 323 193 00045', 'IN', '3 min 05', 'Déjà payé', 'success', 'AVAILABLE'),
  c('c4', '11:20', 'cl', 'Cabinet Orsay', 'orsay', 'Médiatel', '725 276 018 00084', 'OUT', '0 min 40', 'Messagerie', 'neutral', 'NONE'),
  c('c5', '11:12', 'hb', 'Studio Pixelia', null, 'Médiatel', '979 217 429 00013', 'OUT', '4 min 47', 'Litige', 'violet', 'AVAILABLE'),
  c('c6', '10:58', 'sm', 'Fromagerie Durand', 'durand', 'Énergies Rhône', '655 979 714 00012', 'OUT', '5 min 30', 'Promesse', 'success', 'AVAILABLE'),
  c('c7', '10:41', 'cl', 'Garage Valmont', 'valmont', 'TransAlp Leasing', '193 786 571 00094', 'OUT', '2 min 18', 'Rappel demandé', 'info', 'AVAILABLE'),
  c('c8', '10:26', 'hb', 'Électricité Fabre', null, 'Énergies Rhône', '887 789 329 00018', 'OUT', '0 min 25', 'Mauvais numéro', 'danger', 'NONE'),
  c('c9', '10:09', 'sm', 'Boulangerie Morin', null, 'Crédit Horizon', '181 003 393 00012', 'IN', '3 min 51', 'Promesse', 'success', 'AVAILABLE'),
];
const m = (
  id: string,
  firstName: string,
  lastName: string,
  email: string,
  role: Role,
  extension: string | null,
  twoFactor: boolean,
  cases: number,
  lastSeen: string,
  status: Member['status'] = 'ACTIVE',
  creditor: string | null = null,
): Member => ({
  id,
  firstName,
  lastName,
  email,
  // As PostgreSQL draws it (19/12/2026): prénom.nom, never for a creditor.
  login: role === 'CREDITOR' ? null : `${normalizeSignInId(firstName)}.${normalizeSignInId(lastName)}`,
  role,
  extension,
  twoFactor,
  cases,
  lastSeen,
  status,
  creditor,
  sessions: status === 'ACTIVE' ? 1 : 0,
  twoFactorRequired: role === 'DEVELOPER',
  locked: false,
  activity: status === 'ACTIVE' ? [{ what: 'Connexion réussie', when: lastSeen }] : [],
  // As the API: no sign-in, nothing done (10/12/2026).
  neverUsed: status !== 'INVITED' && lastSeen === 'Aucune connexion',
});
const seedMembers = () => [
  m('ad', 'Marie', 'Dubreuil', 'mdu@legarec.fr', 'DIRECTOR', null, false, 1, 'Hier'),
  m('cl', 'Camille', 'Laurent', 'cl@legarec.fr', 'COLLECTION_MANAGER', '101', true, 24, 'En ligne'),
  m('hb', 'Hugo', 'Benali', 'hb@legarec.fr', 'CLAIMS_OFFICER', '102', true, 52, 'En ligne'),
  m('sm', 'Sarah', 'Morel', 'sm@legarec.fr', 'CLAIMS_OFFICER', '103', false, 99, 'En ligne'),
  m('tg', 'Thomas', 'Giraud', 'tg@legarec.fr', 'CLAIMS_OFFICER', null, true, 97, 'En congé'),
  m('dev', 'Nora', 'Petit', 'support@legarec.fr', 'DEVELOPER', null, true, 0, 'Aujourd’hui'),
  m('nk', 'Nadia', 'Kaci', 'nk@legarec.fr', 'CLAIMS_OFFICER', null, false, 0, 'Invitée le 20/11', 'INVITED'),
  m('lp', 'Lucas', 'Perrin', 'lp@legarec.fr', 'CLAIMS_OFFICER', null, false, 0, '2 sept.', 'DISABLED'),
  m('cb', 'Claire', 'Besson', 'c.besson@materiauxdelta.example', 'CREDITOR', null, false, 0, '18 nov.', 'ACTIVE', 'Matériaux Delta'),
];
const MEMBER_CREDITORS = [
  { id: 'md', name: 'Matériaux Delta' },
  { id: 'er', name: 'Énergies Rhône' },
  { id: 'mt', name: 'Médiatel' },
  { id: 'tl', name: 'TransAlp Leasing' },
  { id: 'ch', name: 'Crédit Horizon' },
];
/** What was asked no longer holds. */
const changed = () => HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
/** Account support is part of the technical delegation; the Director's own account is out of the manager's reach. */
const manages = (session: Session) => administersTeam(session) || hasDelegation(session, 'TECHNICAL');
let members = seedMembers();
/** Who may receive a scheduled report: active members who read figures of the portfolio. */
const reportRecipients = () =>
  members.filter((item) => item.status === 'ACTIVE' && ['DIRECTOR', 'DEVELOPER', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER'].includes(item.role));
const onlyTeam = (ids: string[]) => ids.every((id) => reportRecipients().some((item) => item.id === id));
export const administers = (session: Session) => directs(session.role) || hasDelegation(session, 'ADMINISTRATIVE');
/** The team, the firm, the templates, the rates: the Director, the Developer, or the manager with the administrative delegation. */
export const administersTeam = (session: Session) => administersOffice(session);
const steers = (session: Session) => directs(session.role) || session.role === 'COLLECTION_MANAGER';
/** The recordings and transcriptions of the calls: the Director, the manager and the Developer for the Director (question 410). */
const listens = (session: Session) => directs(session.role) || handlesAsManager(session);

const doc = (
  number: string,
  type: 'INVOICE' | 'QUOTE' | 'CONTRACT',
  client: string,
  siren: string,
  subject: string,
  date: string,
  amount: number | null,
  duration: string | null,
  status: string,
  tone: BillingData['documents'][number]['tone'],
  manual?: {
    dueOn?: string;
    settledOn?: string;
    left?: number;
    settleable?: boolean;
    validUntil?: string | null;
    decidable?: boolean;
    idLine?: string;
    toProspect?: boolean;
  },
): BillingData['documents'][number] => ({
  id: number,
  type,
  number,
  client,
  idLine: siren ? `SIREN ${siren}` : 'SIREN à renseigner',
  subject,
  date,
  amount,
  duration,
  status,
  tone,
  ...manual,
});
const seedDocuments = () => [
  doc('FA-2026-0117', 'INVOICE', 'Énergies Rhône', '626 018 154', 'Commission octobre 2026', '2026-11-02', 984528, null, 'Payée', 'success', {
    settledOn: '2026-11-15',
  }),
  doc('FA-2026-0116', 'INVOICE', 'Matériaux Delta', '401 228 975', 'Commission octobre 2026', '2026-11-02', 531264, null, 'Déduite du reversement', 'success', {
    settledOn: '2026-11-15',
  }),
  doc('FA-2026-0115', 'INVOICE', 'Médiatel', '183 016 617', 'Commission octobre 2026', '2026-11-02', 390240, null, 'Envoyée', 'marine', { left: 390240 }),
  // Typed by hand (question 298): due 30 days after, settled by hand.
  doc('FA-2026-0114', 'INVOICE', 'TransAlp Leasing', '418 609 137', 'Refacturation de frais de procédure', '2026-10-28', 128400, null, 'En retard', 'danger', {
    dueOn: '2026-11-27',
    left: 128400,
    settleable: true,
  }),
  doc('FA-2026-0113', 'INVOICE', 'Crédit Horizon', '199 603 085', 'Commission septembre 2026', '2026-10-02', 219600, null, 'En retard', 'danger', {
    dueOn: '2026-11-01',
    left: 219600,
  }),
  // Quotes and contracts (question 299): the answer of the client noted by hand.
  doc('DE-2026-0042', 'QUOTE', 'Boulangeries Rivaud', '', 'Recouvrement amiable', '2026-11-18', 1224000, null, 'En attente', 'warning', {
    idLine: 'Prospect',
    toProspect: true,
    validUntil: '2026-12-18',
    decidable: true,
  }),
  doc('DE-2026-0041', 'QUOTE', 'Cliniques Saône', '', 'Audit de portefeuille', '2026-11-12', 144000, null, 'Accepté', 'success', {
    idLine: 'Prospect',
    toProspect: true,
    validUntil: '2026-12-12',
    decidable: false,
  }),
  doc('DE-2026-0040', 'QUOTE', 'TransAlp Leasing', '418 609 137', 'Recouvrement judiciaire', '2026-11-05', 63600, null, 'En attente', 'warning', {
    validUntil: '2026-12-05',
    decidable: true,
  }),
  doc('DE-2026-0039', 'QUOTE', 'Atelier Nova', '', 'Recouvrement amiable', '2026-10-21', 480000, null, 'Refusé', 'neutral', {
    idLine: 'Prospect',
    toProspect: true,
    validUntil: '2026-11-20',
    decidable: false,
  }),
  doc(
    'CT-2026-0009',
    'CONTRACT',
    'TransAlp Leasing',
    '418 609 137',
    'Avenant tarifaire',
    '2026-11-16',
    null,
    '12 mois, reconductible',
    'En attente de signature',
    'warning',
    {
      decidable: true,
    },
  ),
  doc(
    'CT-2026-0008',
    'CONTRACT',
    'Matériaux Delta',
    '401 228 975',
    'Convention de recouvrement amiable',
    '2026-01-01',
    null,
    '12 mois, jusqu’au 31/12/2026',
    'À renouveler',
    'danger',
    { decidable: false },
  ),
  doc(
    'CT-2026-0007',
    'CONTRACT',
    'Énergies Rhône',
    '626 018 154',
    'Convention de recouvrement amiable',
    '2026-02-15',
    null,
    '12 mois, reconductible',
    'Signé',
    'success',
    {
      decidable: false,
    },
  ),
  doc(
    'CT-2026-0006',
    'CONTRACT',
    'Médiatel',
    '183 016 617',
    'Convention de recouvrement amiable',
    '2026-03-01',
    null,
    '12 mois, reconductible',
    'Signé',
    'success',
    {
      decidable: false,
    },
  ),
  doc(
    'CT-2026-0005',
    'CONTRACT',
    'Crédit Horizon',
    '199 603 085',
    'Mandat de recouvrement judiciaire',
    '2026-04-10',
    null,
    '24 mois, reconductible',
    'Signé',
    'success',
    {
      decidable: false,
    },
  ),
];
let documents = seedDocuments();
function billingFigures(period: BillingPeriod, back: number): BillingStatistics {
  const today = todayInParis();
  const days = billingPeriodDays(period, back, today);
  const invoices = documents.flatMap((item) => {
    if (item.type !== 'INVOICE' || item.amount === null) return [];
    const left = leftOnInvoice(item.number) ?? item.left ?? 0;
    const due = !item.settledOn && left > 0 ? left : 0;
    return [
      {
        client: item.client,
        issuedOn: item.date,
        net: Math.round(item.amount / 1.2),
        gross: item.amount,
        settledOn: item.settledOn ?? '',
        dueOn: item.dueOn,
        due,
      },
    ];
  });
  const notes = creditNotesIssued();
  // Signed: a credit note takes off what it corrects, in the period it is issued.
  const issued = [...invoices, ...notes.map((item) => ({ ...item, net: -item.net, gross: -item.gross }))];
  const sum = <T>(list: readonly T[], of: (item: T) => number) => list.reduce((total, item) => total + of(item), 0);
  const between = (day: string, from: string, to: string) => day >= from && day <= to;
  const during = (day: string) => between(day, days.from, days.to);
  const before = (day: string) => between(day, days.previousFrom, days.previousTo);
  const settled = invoices.filter((item) => during(item.settledOn));
  const byHand = settled.filter((item) => item.dueOn);
  const due = invoices.filter((item) => item.due > 0);
  const late = due.filter((item) => item.dueOn && item.dueOn < today);
  const credited = notes.filter((item) => during(item.issuedOn));
  const last = `${(days.to < today ? days.to : today).slice(0, 7)}-01`;
  return {
    from: days.from,
    to: days.to,
    label: days.label,
    inLabel: days.inLabel,
    previousLabel: days.previousLabel,
    invoiced: {
      net: sum(
        issued.filter((item) => during(item.issuedOn)),
        (item) => item.net,
      ),
      gross: sum(
        issued.filter((item) => during(item.issuedOn)),
        (item) => item.gross,
      ),
      count: invoices.filter((item) => during(item.issuedOn)).length,
      previous: sum(
        issued.filter((item) => before(item.issuedOn)),
        (item) => item.net,
      ),
    },
    collected: {
      amount: sum(settled, (item) => item.gross),
      count: settled.length,
      previous: sum(
        invoices.filter((item) => before(item.settledOn)),
        (item) => item.gross,
      ),
    },
    creditNotes: { net: sum(credited, (item) => item.net), count: credited.length },
    due: { amount: sum(due, (item) => item.due), count: due.length },
    late: { amount: sum(late, (item) => item.due), count: late.length },
    delay: {
      days: byHand.length ? Math.round(sum(byHand, (item) => Date.parse(item.settledOn) - Date.parse(item.issuedOn)) / byHand.length / 86_400_000) : null,
      count: byHand.length,
    },
    months: Array.from({ length: 12 }, (_, index) => {
      const month = monthsAfter(last, index - 11);
      const inMonth = (day: string) => day.slice(0, 7) === month.slice(0, 7);
      return {
        month,
        invoiced: sum(
          issued.filter((item) => inMonth(item.issuedOn)),
          (item) => item.gross,
        ),
        collected: sum(
          invoices.filter((item) => inMonth(item.settledOn)),
          (item) => item.gross,
        ),
      };
    }),
    creditors: [...new Set(issued.map((item) => item.client))]
      .map((name) => ({
        id: name,
        name,
        invoiced: sum(
          issued.filter((item) => item.client === name && during(item.issuedOn)),
          (item) => item.gross,
        ),
        collected: sum(
          settled.filter((item) => item.client === name),
          (item) => item.gross,
        ),
        due: sum(
          due.filter((item) => item.client === name),
          (item) => item.due,
        ),
      }))
      .filter(
        ({ name, due: owed }) =>
          owed > 0 || issued.some((item) => item.client === name && during(item.issuedOn)) || settled.some((item) => item.client === name),
      )
      .sort((a, b) => b.invoiced - a.invoiced || b.due - a.due),
  };
}
/** Drafts of invoice typed by hand: their author's alone (question 298). */
let billingDrafts: BillingDraft[] = [];
let nextInvoice = 118;
let nextQuote = 43;
let nextContract = 10;
/** A quote or a contract (question 299): a draft of its author, or issued in its own series, as the API. */
function offer(body: {
  type: 'INVOICE' | 'QUOTE' | 'CONTRACT';
  templateId: string;
  clientId: string | null;
  prospect?: { name: string; address: string; siren: string | null; signer: string };
  lines: { label: string; quantity: number; unitPrice: number }[];
  terms: { id: string; label: string; value: string }[];
  draft: boolean;
  draftId?: string | null;
  expectedGross?: number;
}) {
  const quote = body.type === 'QUOTE';
  const templates: readonly string[] = quote ? QUOTE_TEMPLATES : CONTRACT_TEMPLATES;
  const prospect = body.prospect ?? null;
  const own = ownBillingTemplate(body.templateId, body.type);
  if (isOwnTemplate(body.templateId) && !own) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
  if ((!own && !templates.includes(body.templateId)) || (body.clientId === null) === (prospect === null) || (!quote && !body.clientId))
    return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
  const client = body.clientId ? CLIENTS.find((item) => item.id === body.clientId) : null;
  if (body.clientId && !client) return notFound();
  const totals = billingTotals(body.lines);
  const name = client?.name ?? prospect?.name ?? '';
  if (body.draft) {
    const id = body.draftId ?? `brouillon-${billingDrafts.length + 1}`;
    if (body.draftId && !billingDrafts.some((item) => item.id === body.draftId && item.type === body.type)) return notFound();
    const saved: BillingDraft = {
      id,
      type: body.type,
      templateId: body.templateId,
      clientId: body.clientId,
      client: name,
      prospect,
      lines: quote ? body.lines : [],
      terms: quote ? [] : body.terms,
      amount: quote ? totals.gross : null,
      updatedAt: new Date().toISOString(),
    };
    billingDrafts = [saved, ...billingDrafts.filter((item) => item.id !== id)];
    return HttpResponse.json({ id, number: null });
  }
  const dates = quote ? null : readContractTerms(body.terms);
  if (!quote && !dates) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
  const missing = ['name', 'address', 'phone', 'siren', 'vat', 'rcs'].flatMap((field) => {
    const value = firmText(field);
    return !value.trim() ? [field] : (value.match(/\[[A-ZÀ-ÖØ-Þ][^[\]]{2,}\]/u) ?? []).slice(0, 1);
  });
  if (missing.length) return HttpResponse.json({ code: 'FIRM_INCOMPLETE', missing }, { status: 409 });
  if ((quote && (body.expectedGross !== totals.gross || totals.net <= 0)) || (body.draftId && !billingDrafts.some((item) => item.id === body.draftId)))
    return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
  const today = todayInParis();
  const number = quote ? `DE-2026-${String(nextQuote++).padStart(4, '0')}` : `CT-2026-${String(nextContract++).padStart(4, '0')}`;
  const validUntil = quote ? new Date(Date.parse(`${today}T12:00:00Z`) + 30 * 86_400_000).toISOString().slice(0, 10) : null;
  const read: CommercialRead = {
    kind: quote ? 'QUOTE' : 'CONTRACT',
    validUntil,
    startsOn: dates?.startsOn ?? null,
    termMonths: dates?.termMonths ?? null,
    renewable: dates?.renewable ?? null,
    noticeMonths: dates?.noticeMonths ?? null,
    decision: null,
  };
  const { status, tone, duration, decidable } = commercialStatus(read, today);
  billingDrafts = billingDrafts.filter((item) => item.id !== body.draftId);
  documents = [
    doc(
      number,
      read.kind,
      name,
      client?.siren ?? '',
      own ?? COMMERCIAL_SUBJECTS[body.templateId] ?? '',
      today,
      quote ? totals.gross : null,
      duration,
      status,
      tone,
      {
        validUntil,
        decidable,
        ...(prospect
          ? { idLine: ['Prospect', prospect.siren ? `SIREN ${prospect.siren.replace(/(\d{3})(?=\d)/gu, '$1 ')}` : ''].filter(Boolean).join(' · ') }
          : {}),
      },
    ),
    ...documents,
  ];
  return HttpResponse.json({ id: number, number });
}
/** What the sign-in knows of an account. */
export const memberOf = (email: string) => members.find((item) => item.email === email && item.status === 'ACTIVE');
/** Accounts that may hold cases: active, and with a role that handles them. */
export const mayHoldCases = (id: string) =>
  members.some((item) => item.id === id && item.status === 'ACTIVE' && ['CLAIMS_OFFICER', 'COLLECTION_MANAGER', 'DIRECTOR'].includes(item.role));
export const resetSteering = () => {
  notifications = seedNotifications();
  members = seedMembers();
  documents = seedDocuments();
  billingDrafts = [];
  nextInvoice = 118;
  nextQuote = 43;
  nextContract = 10;
  scheduled = seedScheduled();
  reportComments.clear();
  creditorReports.clear();
  reportTemplates = seedTemplates();
  templateProposals.clear();
};
const CLIENTS = [
  ['md', 'Matériaux Delta', 'Matériaux Delta SAS', '401 228 975', '14 rue des Tanneurs, 69007 Lyon', 'Claire Besson, directrice financière'],
  ['er', 'Énergies Rhône', 'Énergies Rhône SA', '626 018 154', '8 quai Perrache, 69002 Lyon', 'Olivier Marchal, DAF'],
  ['mt', 'Médiatel', 'Médiatel SAS', '183 016 617', '41 avenue Jean Jaurès, 69007 Lyon', 'Inès Carpentier, responsable crédit client'],
  ['tl', 'TransAlp Leasing', 'TransAlp Leasing SAS', '418 609 137', '3 place Grenette, 38000 Grenoble', 'Bruno Vial, directeur des risques'],
  ['ch', 'Crédit Horizon', 'Crédit Horizon SA', '199 603 085', '22 cours Lafayette, 69003 Lyon', 'Nathalie Roy, responsable contentieux'],
].map(([id, name, legal, siren, address, signer]) => ({
  id: id ?? '',
  name: name ?? '',
  legal: legal ?? '',
  siren: siren ?? '',
  address: address ?? '',
  signer: signer ?? '',
}));

/** The year of the mock-up; its month and its quarter by their share of the « Recouvré » of the year. */
const officer = (
  id: string,
  name: string,
  cases: number,
  rate: number,
  overdueReminders: number,
  kept: number | null,
  year: TeamFigures,
): z.infer<typeof reportsData>['team'][number] => {
  const part = (of: number): TeamFigures => ({
    calls: Math.round(year.calls * of),
    promises: Math.round(year.promises * of),
    promisedAmount: Math.round(year.promisedAmount * of),
    reminders: Math.round(year.reminders * of),
    recovered: Math.round(year.recovered * of),
  });
  return { id, name, cases, rate, overdueReminders, kept, periods: { month: part(18642 / 157800), quarter: part(35240 / 157800), year } };
};
/** Rapports as each role reads it: the screen and its export. */
const reportsOf = (session: Session): z.infer<typeof reportsData> => {
  const personal = session.role === 'CLAIMS_OFFICER';
  const team = [
    officer('cl', 'Camille Laurent', 96, 59, 1, 81, { calls: 412, promises: 58, promisedAmount: 21460000, reminders: 634, recovered: 63290000 }),
    officer('hb', 'Hugo Benali', 82, 52, 4, 76, { calls: 365, promises: 44, promisedAmount: 15840000, reminders: 541, recovered: 49140000 }),
    officer('sm', 'Sarah Morel', 70, 54, 0, 77, { calls: 298, promises: 41, promisedAmount: 14350000, reminders: 462, recovered: 45370000 }),
    ...(directs(session.role)
      ? [officer('ad', 'Marie Dubreuil', 0, 0, 0, null, { calls: 0, promises: 0, promisedAmount: 0, reminders: 0, recovered: 0 })]
      : []),
  ];
  // « Honoraires »: the Director and the manager with the administrative delegation only (question 201).
  const withoutFees = (period: (typeof PERIODS)['month']) => ({ ...period, kpis: period.kpis.filter((item) => item.label !== 'Honoraires') });
  const own = {
    month: withoutFees(PERIODS.month),
    quarter: withoutFees(PERIODS.quarter),
    year: {
      ...PERIODS.year,
      kpis: [k('Recouvré', '491 400 €', '256 paiements', vs(9, '2025')), k('Taux de recouvrement', '52 %', '190 factures soldées sur 364', { percent: 52 })],
    },
  };
  return {
    scope: personal ? 'PERSONAL' : directs(session.role) ? 'GLOBAL' : 'TEAM',
    periods: personal ? own : PERIODS,
    outcomes: [
      { label: 'Recouvré intégralement', percent: 61, tone: 'success' },
      { label: 'Recouvré partiellement', percent: 17, tone: 'teal' },
      { label: 'Échéancier en cours', percent: 9, tone: 'warning' },
      { label: 'Rendu au créancier', percent: 8, tone: 'neutral' },
      { label: 'Irrécouvrable', percent: 5, tone: 'danger' },
    ],
    promisesKept: 78,
    team: personal ? team.filter((item) => item.id === session.userId) : team,
    unassigned: { month: 0, quarter: 0, year: 0 },
    scheduled: personal ? [] : scheduled,
    ...(personal
      ? {}
      : { scheduledRecipients: reportRecipients().map((item) => ({ id: item.id, name: `${item.firstName} ${item.lastName}`, role: ROLE_LABELS[item.role] })) }),
  };
};

/** Équipe for one period: the screen and its export. */
/** Invented figures, the same at each reading: those who steer work on no case. */
const activityOf = (id: string): MemberActivity => {
  const to = todayInParis();
  const from = activityStart(to);
  const seed = [...id].reduce((sum, letter) => sum + letter.charCodeAt(0), 0);
  const days: MemberActivity['days'] = [];
  for (let time = Date.parse(`${from}T12:00:00Z`), index = 0; time <= Date.parse(`${to}T12:00:00Z`); time += 86_400_000, index += 1) {
    const weekday = new Date(time).getUTCDay();
    const turn = (seed + index * 7) % 11;
    if (weekday === 0 || weekday === 6 || turn === 0) continue;
    days.push({ day: new Date(time).toISOString().slice(0, 10), calls: turn, reminders: turn % 4, messages: turn % 3, payments: turn % 2 });
  }
  return {
    from,
    to,
    days,
    goals: [...reached('calls', 84, 120), ...reached('promises', 7, 10), ...reached('cashed', 1_240_000, 4_000_000)],
  };
};
/** Read by the Directors alone: the manager reads nothing of their cases (02/01/2027). */
const DIRECTOR_AGENT: Agent = {
  ...AGENTS[3]!,
  id: 'ad',
  name: 'Marie Dubreuil',
  roleLabel: 'Directeur',
  scope: 'Aucun dossier en cours',
  status: 'Hors ligne',
  book: '0 débiteur · 0 €',
  kept: null,
};
const teamOf = (period: string, session: Session): z.infer<typeof teamData> => {
  const factor = { day: 1, week: 4.7, month: 19.7 }[period] ?? 1;
  const scale = (value: number) => Math.round(value * factor);
  return {
    agents: [...AGENTS, ...(directs(session.role) ? [DIRECTOR_AGENT] : [])].map((item) => ({
      ...item,
      calls: scale(item.calls),
      goal: scale(item.goal),
      reached: scale(item.reached),
      promises: scale(item.promises),
      promisedAmount: scale(item.promisedAmount),
      cashed: scale(item.cashed),
    })),
    calls: CALLS as z.infer<typeof teamData>['calls'],
    callsTotal: 75,
    telephony: true,
    summary: { promisesKept: 78, averageDuration: '4 min 05' },
    promises: true,
    promisesKept: 78,
    // The monthly goal is empty until the firm types it.
    cashGoal: null,
    alerts: [
      'Sarah Morel est en pause depuis 9 min (41 min cumulées aujourd’hui).',
      'Camille Laurent : 18 appels sur 40, sous les 50 % de l’objectif à midi.',
      'Thomas Giraud est en congé : ses 4 rappels du jour sont à réattribuer.',
      '2 appels entrants manqués à rappeler (Cabinet Orsay, Garage Valmont).',
    ],
  };
};

/** The comments proposed for the reports, by colleague, creditor and period: written at once here, by the worker in the API. */
type Comment = NonNullable<z.infer<typeof reportComment>['last']>;
const reportComments = new Map<string, Comment[]>();
let reportCommentCount = 0;
const commentKey = (session: Session, creditor: string, period: string) => `${session.userId}|${creditor}|${period}`;
const SIMULATED_COMMENT = [
  'Le recouvré de la période progresse par rapport à la précédente, porté par les règlements de fin de mois.',
  'Les nouvelles créances confiées restent stables ; le taux de recouvrement se maintient au niveau de l’année.',
];

/**
 * « Rapport rédigé au créancier » (question 313), by creditor and month: the Director's alone; the assistant is on here and
 * its proposal comes at once, written by the worker in the API.
 */
type Written = z.infer<typeof creditorReport>;
const creditorReports = new Map<string, Written>();
let creditorProposalCount = 0;
const SIMULATED_REPORT = {
  synthesis: 'Le mois a été marqué par des règlements réguliers sur les dossiers en cours et par l’ouverture de nouveaux dossiers.',
  actions: 'Le cabinet a adressé les relances écrites prévues et a pris contact par téléphone avec les débiteurs qui n’avaient pas répondu.',
  attention: 'Deux dossiers n’ont reçu aucun paiement depuis leur ouverture : nous vous tiendrons informé de leur suite.',
  recommendations: 'Nous poursuivrons les relances amiables le mois prochain et vous proposerons, si besoin, un échéancier pour les dossiers concernés.',
};
const writtenKey = (creditor: string, month: string) => `${creditor}|${month}`;
// « Rapport rédigé au créancier » (question 431): the Director, and the manager under the administrative delegation.
const writesReports = (session: Session) => writesCreditorReports(session);
/** An ended month of the last two years, and a creditor of the list; otherwise nothing, as in the API. */
const writtenOf = (creditor: string, month: string): Written | null => {
  const today = todayInParis().slice(0, 7);
  const [year, number] = today.split('-').map(Number) as [number, number];
  const oldest = new Date(Date.UTC(year, number - 25, 1)).toISOString().slice(0, 7);
  if (month >= today || month < oldest || !MEMBER_CREDITORS.some((item) => item.id === creditor)) return null;
  const key = writtenKey(creditor, month);
  const found = creditorReports.get(key);
  if (found) return found;
  const made: Written = {
    available: true,
    status: 'DRAFT',
    version: 0,
    parts: { synthesis: '', actions: '', attention: '', recommendations: '' },
    sent: null,
    attempts: 0,
    last: null,
  };
  creditorReports.set(key, made);
  return made;
};
const madeNow = () => `${todayInParis().split('-').reverse().join('/')} à 09:30`;

/**
 * Templates of the reports (17/12/2026): the firm's, one to start with; changed or removed by their author, the Director or
 * the manager. The assistant is on here, and its proposal comes at once, drawn from the words of the sentence.
 */
type StoredTemplate = ReportTemplateBody & { id: string; createdBy: string; updatedBy: string; updated: string };
const seedTemplates = (): StoredTemplate[] => [
  {
    id: '0193f2a0-7c00-7000-8000-000000000001',
    name: 'Synthèse mensuelle de l’équipe',
    period: 'month',
    sections: ['KEY_FIGURES', 'TEAM', 'AMOUNTS'],
    sheets: [
      { sheet: 'KEY_FIGURES', columns: ['LABEL', 'VALUE'] },
      { sheet: 'TEAM', columns: ['NAME', 'CASES', 'RECOVERED', 'RATE'] },
    ],
    createdBy: 'ad',
    updatedBy: 'Marie Dubreuil',
    updated: '15/12/2026',
  },
];
let reportTemplates = seedTemplates();
type TemplateProposal = NonNullable<z.infer<typeof reportTemplateSuggestion>['last']>;
const templateProposals = new Map<string, { userId: string; last: TemplateProposal }>();
const today = () => todayInParis().split('-').reverse().join('/');
const editsTemplate = (session: Session, item: StoredTemplate) => steers(session) || item.createdBy === session.userId;
const templateOf = (session: Session, item: StoredTemplate): ReportTemplate => ({
  id: item.id,
  name: item.name,
  period: item.period,
  sections: item.sections,
  sheets: item.sheets,
  updatedBy: item.updatedBy,
  updated: item.updated,
  editable: editsTemplate(session, item),
});
/**
 * What a template adds (question 471), from the demonstration: the aged balance of the dashboard (« Non échu » with the
 * first bracket, as the API counts it), the plans of Échéanciers as each one reads them, and the figures of the period
 * before.
 */
const dashboardAging = dashboardData.aging;
type ReportPlans = NonNullable<ReportExtras['plans']>;
/** The plans of Échéanciers, given by its module (which reads the cases), as `readPlansWith`. */
let reportPlansOf: (session: Session, creditor: string) => ReportPlans = () => [];
export const reportPlansWith = (read: typeof reportPlansOf) => {
  reportPlansOf = read;
};
function reportExtrasOf(session: Session, creditor: string, period: z.infer<typeof reportsPeriod>): ReportExtras {
  const [notDue, first, second, third, older] = dashboardAging;
  const brackets: [string, number][] = [
    ['0 – 30 j', notDue!.amount + first!.amount],
    ['31 – 60 j', second!.amount],
    ['61 – 90 j', third!.amount],
    ['Plus de 90 j', older!.amount],
  ];
  const total = brackets.reduce((sum, [, amount]) => sum + amount, 0);
  const current = reportsOf(session).periods[period];
  const previous = { ...current, kpis: current.kpis.map((item) => (item.cents === undefined ? item : { ...item, cents: Math.round(item.cents * 0.9) })) };
  return {
    aging: brackets.map(([label, amount]) => ({ label, amount, percent: total ? Math.round((amount / total) * 100) : 0 })),
    plans: reportPlansOf(session, creditor),
    comparison: compareKpis(current, previous, period === 'year' ? 'Année 2025' : period === 'quarter' ? '3e trimestre 2026' : 'Novembre 2026'),
  };
}
/** What the simulated assistant proposes: the words of the sentence, the catalogue only. */
function simulatedTemplate(sentence: string): TemplateProposal {
  const text = sentence.toLowerCase();
  const period = /trimest/u.test(text) ? 'quarter' : /annu|année/u.test(text) ? 'year' : 'month';
  const team = /gestionnaire|équipe|equipe|collaborat/u.test(text);
  // Question 471: the aged balance, the plans that run and the comparison are blocks too.
  const aged = /balance|âgé|anciennet/u.test(text);
  const plans = /échéancier|echeancier/u.test(text);
  const compared = /compar|précédent|precedent|évolution/u.test(text);
  return {
    outcome: 'SUGGESTED',
    template: {
      name: period === 'quarter' ? 'Rapport trimestriel' : period === 'year' ? 'Rapport annuel' : 'Rapport mensuel',
      period,
      sections: [
        'KEY_FIGURES',
        ...(compared ? (['COMPARISON'] as const) : []),
        'AMOUNTS',
        'OUTCOMES',
        ...(team ? (['TEAM'] as const) : []),
        ...(aged ? (['AGED_BALANCE'] as const) : []),
        ...(plans ? (['PAYMENT_PLANS'] as const) : []),
      ],
      sheets: [
        { sheet: 'KEY_FIGURES', columns: ['LABEL', 'VALUE', 'DETAIL'] },
        { sheet: 'AMOUNTS', columns: ['PERIOD', 'ENTRUSTED', 'RECOVERED', 'RATE'] },
        ...(team ? [{ sheet: 'TEAM' as const, columns: ['NAME', 'CASES', 'RECOVERED', 'RATE'] as ('NAME' | 'CASES' | 'RECOVERED' | 'RATE')[] }] : []),
        ...(aged ? [{ sheet: 'AGED_BALANCE' as const, columns: [...REPORT_SHEET_COLUMNS.AGED_BALANCE] }] : []),
        ...(plans ? [{ sheet: 'PAYMENT_PLANS' as const, columns: [...REPORT_SHEET_COLUMNS.PAYMENT_PLANS] }] : []),
        ...(compared ? [{ sheet: 'COMPARISON' as const, columns: [...REPORT_SHEET_COLUMNS.COMPARISON] }] : []),
      ],
    },
    unavailable: [...(/liste des dossiers|détail des dossiers/u.test(text) ? (['CASE_LIST'] as const) : [])],
    decision: 'PENDING',
    made: `${today()} à 09:30`,
  };
}

/** Requests of a PDF of the reports, by colleague: one at most each, as in the API. */
const reportPdfs = new Map<string, string>();
let reportPdfCount = 0;

export const steeringHandlers = [
  http.get(
    '/api/notifications',
    guarded(
      () => true,
      (_info, session) => HttpResponse.json(notifications.filter((item) => mayRead(session, item.text))),
    ),
  ),
  http.put(
    '/api/notifications',
    guarded<Info>(
      () => true,
      async ({ request }) => {
        const { ids, unread } = (await request.json()) as { ids: string[]; unread: boolean };
        notifications = notifications.map((item) => (ids.includes(item.id) ? { ...item, unread } : item));
        return done();
      },
    ),
  ),
  http.get(
    '/api/reports',
    guarded(staffWithCases, (_info, session) => HttpResponse.json(reportsOf(session))),
  ),
  http.get(
    '/api/reports/export',
    guarded<Info>(staffWithCases, ({ request }, session) => {
      const { creditor, period, template, format } = reportsExportQuery.parse(Object.fromEntries(new URL(request.url).searchParams));
      const chosen = template === undefined ? null : reportTemplates.find((item) => item.id === template);
      if (chosen === undefined) return notFound();
      audit(session, 'Export des rapports');
      if (!chosen) return exportResponse(reportsBlocks(reportsOf(session), period), 'rapports', request);
      // A template of the firm (17/12/2026): its sheets and columns, from the same figures.
      const { bytes, type, name } = templateExportOf(reportsOf(session), period, chosen, todayInParis(), format, reportExtrasOf(session, creditor, period));
      return new HttpResponse(bytes, { headers: { 'content-type': type, 'content-disposition': `attachment; filename="${name}"` } });
    }),
  ),
  // « Générer le PDF » (question 272): written at once here; the API has the worker write it, read once.
  http.post(
    '/api/reports/pdf',
    guarded<Info>(staffWithCases, async ({ request }, session) => {
      const parsed = reportPdfRequest.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      if (parsed.data.creditor !== 'all' && !MEMBER_CREDITORS.some((item) => item.id === parsed.data.creditor)) return notFound();
      if (parsed.data.template !== undefined && !reportTemplates.some((item) => item.id === parsed.data.template)) return notFound();
      const id = `rapport-${(reportPdfCount += 1)}`;
      reportPdfs.set(session.userId, id);
      return HttpResponse.json({ id });
    }),
  ),
  http.get(
    '/api/reports/pdfs/:id/file',
    guarded<Info>(staffWithCases, ({ params }, session) => {
      if (reportPdfs.get(session.userId) !== params.id) return notFound();
      reportPdfs.delete(session.userId);
      audit(session, 'PDF des rapports téléchargé');
      return new HttpResponse('%PDF-1.4\n%%EOF\n', {
        headers: { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="rapport-${todayInParis().slice(0, 7)}.pdf"` },
      });
    }),
  ),
  // « Commentaire de la période » (06/12/2026): the assistant is on here; its proposal comes at once.
  http.get(
    '/api/reports/ai-comment',
    guarded<Info>(staffWithCases, ({ request }, session) => {
      const { creditor, period } = reportCommentQuery.parse(Object.fromEntries(new URL(request.url).searchParams));
      const tries = reportComments.get(commentKey(session, creditor, period)) ?? [];
      return HttpResponse.json({ available: true, attempts: tries.length, last: tries.at(-1) ?? null } satisfies z.infer<typeof reportComment>);
    }),
  ),
  http.post(
    '/api/reports/ai-comment',
    guarded<Info>(staffWithCases, async ({ request }, session) => {
      const parsed = reportPdfBody.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      if (parsed.data.creditor !== 'all' && !MEMBER_CREDITORS.some((item) => item.id === parsed.data.creditor)) return notFound();
      const key = commentKey(session, parsed.data.creditor, parsed.data.period);
      const made = `${todayInParis().split('-').reverse().join('/')} à 09:30`;
      reportComments.set(key, [
        ...(reportComments.get(key) ?? []),
        { id: `commentaire-${(reportCommentCount += 1)}`, outcome: 'SUGGESTED', paragraphs: SIMULATED_COMMENT, decision: 'PENDING', made },
      ]);
      return done();
    }),
  ),
  http.put(
    '/api/reports/ai-comment/:id',
    guarded<Info>(staffWithCases, async ({ request, params }, session) => {
      const parsed = reportCommentDecision.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const found = [...reportComments.entries()]
        .filter(([key]) => key.startsWith(`${session.userId}|`))
        .flatMap(([, tries]) => tries)
        .find((item) => item.id === params.id);
      if (!found) return notFound();
      found.decision = parsed.data.decision;
      return done();
    }),
  ),
  http.get(
    '/api/creditor-reports',
    guarded<Info>(writesReports, ({ request }) => {
      const parsed = creditorReportQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
      const found = parsed.success ? writtenOf(parsed.data.creditor, parsed.data.month) : null;
      return found ? HttpResponse.json(found) : notFound();
    }),
  ),
  http.put(
    '/api/creditor-reports',
    guarded<Info>(writesReports, async ({ request }) => {
      const parsed = creditorReportDraft.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const { creditor, month, ...parts } = parsed.data;
      const found = writtenOf(creditor, month);
      if (!found) return notFound();
      if (found.status === 'SENT') return HttpResponse.json({ code: 'ALREADY_SENT' }, { status: 409 });
      const same = JSON.stringify(found.parts) === JSON.stringify(parts);
      Object.assign(found, { parts, version: found.version === 0 ? 1 : same ? found.version : found.version + 1 });
      return done();
    }),
  ),
  http.post(
    '/api/creditor-reports/ai',
    guarded<Info>(writesReports, async ({ request }) => {
      const parsed = creditorReportQuery.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const found = writtenOf(parsed.data.creditor, parsed.data.month);
      if (!found) return notFound();
      if (found.status === 'SENT') return HttpResponse.json({ code: 'ALREADY_SENT' }, { status: 409 });
      if (found.version === 0) found.version = 1;
      found.attempts += 1;
      found.last = { id: `proposition-${(creditorProposalCount += 1)}`, outcome: 'SUGGESTED', parts: SIMULATED_REPORT, decision: 'PENDING', made: madeNow() };
      return done();
    }),
  ),
  http.put(
    '/api/creditor-reports/ai/:id',
    guarded<Info>(writesReports, async ({ request, params }) => {
      const parsed = reportCommentDecision.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const found = [...creditorReports.values()].find((item) => item.last?.id === params.id);
      if (!found?.last || found.last.outcome !== 'SUGGESTED') return notFound();
      found.last.decision = parsed.data.decision;
      return done();
    }),
  ),
  http.post(
    '/api/creditor-reports/send',
    guarded<Info>(writesReports, async ({ request }, session) => {
      const parsed = creditorReportSend.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const found = writtenOf(parsed.data.creditor, parsed.data.month);
      if (!found || found.version === 0) return notFound();
      if (found.status === 'SENT') return HttpResponse.json({ code: 'ALREADY_SENT' }, { status: 409 });
      if (found.version !== parsed.data.version) return changed();
      if (!found.parts.synthesis.trim()) return HttpResponse.json({ code: 'INVALID', field: 'synthesis' }, { status: 422 });
      Object.assign(found, { status: 'SENT', sent: madeNow() });
      audit(session, 'Rapport rédigé envoyé au créancier');
      return done();
    }),
  ),
  http.get(
    '/api/report-templates',
    guarded(staffWithCases, (_info, session) => HttpResponse.json({ ai: true, templates: reportTemplates.map((item) => templateOf(session, item)) })),
  ),
  http.post(
    '/api/report-templates',
    guarded<Info>(staffWithCases, async ({ request }, session) => {
      const parsed = reportTemplateBody.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      if (reportTemplates.length >= REPORT_TEMPLATES_MAX) return HttpResponse.json({ code: 'TOO_MANY' }, { status: 409 });
      const id = crypto.randomUUID();
      const name = `${session.firstName} ${session.lastName}`;
      reportTemplates.push({ ...parsed.data, id, createdBy: session.userId, updatedBy: name, updated: today() });
      audit(session, 'Modèle de rapport créé');
      return HttpResponse.json({ id }, { status: 201 });
    }),
  ),
  http.put(
    '/api/report-templates/:id',
    guarded<Info>(staffWithCases, async ({ request, params }, session) => {
      const parsed = reportTemplateBody.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const item = reportTemplates.find((entry) => entry.id === params.id);
      if (!item) return notFound();
      if (!editsTemplate(session, item)) return forbidden();
      Object.assign(item, parsed.data, { updatedBy: `${session.firstName} ${session.lastName}`, updated: today() });
      audit(session, 'Modèle de rapport modifié');
      return done();
    }),
  ),
  http.delete(
    '/api/report-templates/:id',
    guarded<Info>(staffWithCases, ({ params }, session) => {
      const index = reportTemplates.findIndex((entry) => entry.id === params.id);
      if (index < 0) return notFound();
      if (!editsTemplate(session, reportTemplates[index]!)) return forbidden();
      if (scheduled.some((item) => item.template === params.id)) return HttpResponse.json({ code: 'IN_USE' }, { status: 409 });
      reportTemplates.splice(index, 1);
      audit(session, 'Modèle de rapport supprimé');
      return done();
    }),
  ),
  http.post(
    '/api/report-templates/ai',
    guarded<Info>(staffWithCases, async ({ request }, session) => {
      const parsed = reportTemplateAsk.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const id = crypto.randomUUID();
      templateProposals.set(id, { userId: session.userId, last: simulatedTemplate(parsed.data.request) });
      return HttpResponse.json({ id });
    }),
  ),
  http.get(
    '/api/report-templates/ai/:id',
    guarded<Info>(staffWithCases, ({ params }, session) => {
      const found = templateProposals.get(String(params.id));
      if (!found || found.userId !== session.userId) return notFound();
      return HttpResponse.json({ waiting: false, last: found.last } satisfies z.infer<typeof reportTemplateSuggestion>);
    }),
  ),
  http.put(
    '/api/report-templates/ai/:id',
    guarded<Info>(staffWithCases, async ({ request, params }, session) => {
      const parsed = reportCommentDecision.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const found = templateProposals.get(String(params.id));
      if (!found || found.userId !== session.userId) return notFound();
      found.last.decision = parsed.data.decision;
      return done();
    }),
  ),
  http.post(
    '/api/reports/scheduled',
    guarded<Info>(steers, async ({ request }) => {
      const parsed = scheduledReportBody.safeParse(await request.json());
      if (!parsed.success || !onlyTeam(parsed.data.recipients)) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const id = `r${scheduled.length + 1}-${Date.now().toString(36)}`;
      const { title, frequency, recipients } = parsed.data;
      const template = parsed.data.template ?? null;
      if (template !== null && !reportTemplates.some((item) => item.id === template)) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      scheduled.push({ id, title, frequency, recipients, template, active: true, meta: scheduledReportMeta(frequency, recipients.length) });
      return HttpResponse.json({ id }, { status: 201 });
    }),
  ),
  http.put(
    '/api/reports/scheduled/:id/settings',
    guarded<Info>(steers, async ({ params, request }) => {
      const parsed = scheduledReportBody.safeParse(await request.json());
      if (!parsed.success || !onlyTeam(parsed.data.recipients)) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const item = scheduled.find((entry) => entry.id === params.id);
      if (!item) return notFound();
      const { title, frequency, recipients } = parsed.data;
      const template = parsed.data.template ?? null;
      if (template !== null && !reportTemplates.some((entry) => entry.id === template)) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      Object.assign(item, { title, frequency, recipients, template, meta: scheduledReportMeta(frequency, recipients.length) });
      return done();
    }),
  ),
  http.put(
    '/api/reports/scheduled/:id',
    guarded<Info>(steers, async ({ params, request }) => {
      const item = scheduled.find((entry) => entry.id === params.id);
      if (!item) return notFound();
      item.active = ((await request.json()) as { active: boolean }).active;
      return done();
    }),
  ),
  http.get(
    '/api/team',
    guarded<Info>(steers, ({ request }, session) => HttpResponse.json(teamOf(new URL(request.url).searchParams.get('period') ?? 'day', session))),
  ),
  // « Écouter » (question 245): the recording of a call of the list, a second of silence here; each listening audited. The
  // Developer for the Director listens as the manager (question 410).
  http.get(
    '/api/calls/recordings/:id',
    guarded<Info>(listens, ({ params }, session) => {
      // The calls of Appels passés, and the call of the demo case whose recording is kept (question 385).
      if (params.id !== 'x2' && !CALLS.some((item) => item.id === params.id && item.recording === 'AVAILABLE')) return notFound();
      audit(session, 'Enregistrement d’un appel écouté');
      return new HttpResponse(silence(), { headers: { 'content-type': 'audio/wav', 'content-disposition': 'inline; filename="enregistrement.wav"' } });
    }),
  ),
  // « Lire la transcription » (question 396): the call of the demo case whose transcription is kept; each reading audited.
  http.get(
    '/api/calls/transcripts/:id',
    guarded<Info>(listens, ({ params }, session) => {
      if (params.id !== 'x2') return notFound();
      audit(session, 'Transcription d’un appel lue');
      return HttpResponse.json({
        text: 'Vous : Bonjour, je vous appelle au sujet des factures en retard.\nInterlocuteur : Nous réglerons 18 600 € le 28/11, et nous voudrions un échéancier pour le solde.',
      });
    }),
  ),
  http.get(
    '/api/team/export',
    guarded<Info>(steers, ({ request }, session) => {
      const data = teamOf(new URL(request.url).searchParams.get('period') ?? 'day', session);
      audit(session, `Export de l’équipe : ${data.agents.length} collaborateurs`);
      return exportResponse(teamBlocks(data), 'equipe', request);
    }),
  ),
  http.get(
    '/api/account/activity',
    guarded<Info>(staffWithCases, (_info, session) => HttpResponse.json(activityOf(session.userId))),
  ),
  http.get(
    '/api/members/:id/activity',
    guarded<Info>(steers, ({ params }) => {
      const item = members.find((entry) => entry.id === params.id);
      const followed = item && item.status !== 'INVITED' && (item.role === 'CLAIMS_OFFICER' || item.role === 'COLLECTION_MANAGER');
      return followed ? HttpResponse.json(activityOf(item.id)) : notFound();
    }),
  ),
  http.get(
    '/api/members',
    guarded(
      (session) => administers(session) || session.role === 'COLLECTION_MANAGER',
      (_info, session) =>
        HttpResponse.json({
          // The Developer reads them all, as the Director (19/12/2026): creditor accounts and figures included.
          members: members.map((item) => ({
            ...item,
            personalMobile: personalMobileOf(item.id, session),
          })),
          canSupport: manages(session),
          // As the API: who directs, or the manager with the administrative delegation.
          creditors: administers(session) ? MEMBER_CREDITORS : [],
          canInvite: administersTeam(session),
          canDisable: administersTeam(session),
          canEditExtension: directs(session.role),
        }),
    ),
  ),
  http.post(
    '/api/members',
    guarded<Info>(administersTeam, async ({ request }, session) => {
      const parsed = newMember.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const body = parsed.data;
      if (body.role === 'DIRECTOR' && !directs(session.role)) return forbidden();
      const creditor = body.role === 'CREDITOR' ? MEMBER_CREDITORS.find((item) => item.id === body.creditorId) : null;
      if (creditor === undefined) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      if (members.some((item) => item.email.toLowerCase() === body.email.toLowerCase())) return HttpResponse.json({ code: 'EMAIL_TAKEN' }, { status: 409 });
      const holder = UNIQUE_ROLES.includes(body.role) ? members.find((item) => item.role === body.role && item.status !== 'DISABLED') : undefined;
      if (holder)
        return HttpResponse.json({ code: 'ROLE_TAKEN', role: ROLE_LABELS[body.role], holder: `${holder.firstName} ${holder.lastName}` }, { status: 409 });
      const id = crypto.randomUUID();
      if (body.role !== 'CREDITOR')
        addMailboxRequest({
          memberId: id,
          holder: `${body.firstName} ${body.lastName}`,
          local: body.email.split('@')[0] ?? '',
          requestedBy: `${session.firstName} ${session.lastName}`,
        });
      audit(session, `Invitation envoyée (${ROLE_LABELS[body.role]})`, 'ADMINISTRATIVE');
      members = [...members, m(id, body.firstName, body.lastName, body.email, body.role, null, false, 0, 'Invité', 'INVITED', creditor?.name ?? null)];
      return done();
    }),
  ),
  http.delete(
    '/api/members/:id',
    guarded<Info>(administersTeam, ({ params }, session) => {
      const item = members.find((entry) => entry.id === params.id && entry.status === 'INVITED');
      if (!item) return notFound();
      audit(session, 'Invitation supprimée', 'ADMINISTRATIVE');
      members = members.filter((entry) => entry !== item);
      closeMailboxRequestOf(item.id);
      return done();
    }),
  ),
  // A link to hand over in person: shown once (05/12/2026). Simulated: it opens nothing.
  http.post(
    '/api/members/:id/invitation-link',
    guarded<Info>(administersTeam, ({ params }, session) => {
      const item = members.find((entry) => entry.id === params.id && entry.status === 'INVITED');
      if (!item || item.id === session.userId) return notFound();
      audit(session, `Lien d’activation tiré pour être remis en main propre (${ROLE_LABELS[item.role]})`, 'ADMINISTRATIVE');
      const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(36).padStart(2, '0'))
        .join('')
        .slice(0, 43);
      const site = item.role === 'CREDITOR' ? 'https://partenaires.legarec.fr' : 'https://espace.legarec.fr';
      return HttpResponse.json({ url: `${site}/activation/${token}`, expiresAt: new Date(Date.now() + 72 * 3_600_000).toISOString() });
    }),
  ),
  http.post(
    '/api/members/:id/disable',
    guarded<Info>(administersTeam, async ({ params, request }, session) => {
      const item = members.find((entry) => entry.id === params.id);
      if (item?.status !== 'ACTIVE') return notFound();
      if (item.role === 'DIRECTOR' || item.id === session.userId) return forbidden();
      if (((await request.json()) as { cases: number }).cases !== item.cases) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      audit(session, `Compte désactivé (${ROLE_LABELS[item.role]})`, 'ADMINISTRATIVE');
      item.status = 'DISABLED';
      item.cases = 0;
      return done();
    }),
  ),
  // « Supprimer » (10/12/2026): never used, deleted for good; otherwise disabled then anonymized (it leaves the list).
  http.post(
    '/api/members/:id/erase',
    guarded<Info>(administersTeam, async ({ params, request }, session) => {
      const item = members.find((entry) => entry.id === params.id);
      if (!item || item.status === 'INVITED') return notFound();
      if (item.role === 'DIRECTOR' || item.id === session.userId) return forbidden();
      const body = removeMemberBody.safeParse(await request.json());
      if (!body.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      if (body.data.erase !== item.neverUsed || body.data.cases !== item.cases) return changed();
      const outcome = item.neverUsed ? 'DELETED' : 'ANONYMIZED';
      audit(
        session,
        outcome === 'DELETED'
          ? `Compte jamais utilisé supprimé (${ROLE_LABELS[item.role]})`
          : `Compte supprimé : désactivé et anonymisé (${ROLE_LABELS[item.role]})`,
        'ADMINISTRATIVE',
      );
      members = members.filter((entry) => entry !== item);
      return HttpResponse.json({ outcome });
    }),
  ),
  http.put(
    '/api/members/:id',
    guarded<Info>(administersTeam, async ({ params, request }, session) => {
      const item = members.find((entry) => entry.id === params.id);
      // Unknown, as the API.
      if (!item) return notFound();
      const parsed = memberChanges.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const { firstName, lastName, email, login } = parsed.data;
      if (item.role === 'DIRECTOR' && !directs(session.role)) return forbidden();
      if (item.id === session.userId && item.role !== 'DIRECTOR') return forbidden();
      const moved = email !== item.email.toLowerCase();
      // A staff address is its mailbox: not changed here (03/12/2026).
      if (moved && item.role !== 'CREDITOR') return HttpResponse.json({ code: 'INVALID', fields: ['email'] }, { status: 422 });
      // « Identifiant de connexion » (19/12/2026): a collaborator's, unique.
      const renamed = login !== undefined && login !== item.login;
      if (renamed && item.role === 'CREDITOR') return HttpResponse.json({ code: 'INVALID', fields: ['login'] }, { status: 422 });
      if (!moved && !renamed && firstName === item.firstName && lastName === item.lastName) return done();
      if (moved && members.some((entry) => entry.email.toLowerCase() === email)) return HttpResponse.json({ code: 'EMAIL_TAKEN' }, { status: 409 });
      if (renamed && members.some((entry) => entry !== item && entry.login === login)) return HttpResponse.json({ code: 'LOGIN_TAKEN' }, { status: 409 });
      if (renamed) {
        audit(session, `Identifiant de connexion modifié (${ROLE_LABELS[item.role]})`, 'ADMINISTRATIVE');
        item.login = login;
      }
      if (!moved && firstName === item.firstName && lastName === item.lastName) return done();
      audit(session, `Compte modifié (${ROLE_LABELS[item.role]})`, 'ADMINISTRATIVE');
      Object.assign(item, { firstName, lastName, email: moved ? email : item.email });
      return done();
    }),
  ),
  http.put(
    '/api/members/:id/role',
    guarded<Info>(administersTeam, async ({ params, request }, session) => {
      const item = members.find((entry) => entry.id === params.id);
      if (!item) return notFound();
      const parsed = staffRole.safeParse(((await request.json()) as { role: unknown }).role);
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const role = parsed.data;
      // A creditor account never becomes a staff account, and nobody changes their own role.
      if (item.id === session.userId || item.role === 'CREDITOR' || item.role === 'DIRECTOR' || item.status !== 'ACTIVE') return forbidden();
      // Nobody but the Director names a Director; the Developer gives away no case (03/12/2026).
      if (role === 'DIRECTOR' && !directs(session.role)) return forbidden();
      const holder = UNIQUE_ROLES.includes(role) ? members.find((entry) => entry.role === role && entry.status !== 'DISABLED' && entry !== item) : undefined;
      if (holder) return HttpResponse.json({ code: 'ROLE_TAKEN', holder: `${holder.firstName} ${holder.lastName}` }, { status: 409 });
      audit(session, `Rôle modifié : ${ROLE_LABELS[item.role]} → ${ROLE_LABELS[role]}`, 'ADMINISTRATIVE');
      Object.assign(item, { role, twoFactorRequired: role === 'DEVELOPER' || item.twoFactorRequired });
      return done();
    }),
  ),
  http.post(
    '/api/members/:id/:action',
    guarded<Info>(manages, ({ params }, session) => {
      const item = members.find((entry) => entry.id === params.id);
      if (!item) return notFound();
      // Nobody supports themselves.
      if (item.role === 'DIRECTOR' && session.role === 'COLLECTION_MANAGER') return forbidden();
      if (params.action !== 'enable' && (item.id === session.userId || item.status !== 'ACTIVE')) return forbidden();
      const delegation = directs(session.role) ? undefined : 'ADMINISTRATIVE';
      switch (params.action) {
        case 'reset-link':
          audit(session, 'Lien de réinitialisation envoyé', delegation);
          return done();
        case 'require-2fa':
          // Nobody imposes it on a Director, as the API.
          if (item.role === 'DIRECTOR') return forbidden();
          if (item.twoFactorRequired) return changed();
          item.twoFactorRequired = true;
          audit(session, 'Double authentification exigée', delegation);
          return done();
        case 'reset-2fa':
          if (!directs(session.role) && (item.role === 'DEVELOPER' || (session.role === 'COLLECTION_MANAGER' && item.role !== 'CREDITOR'))) return forbidden();
          if (!item.twoFactor) return changed();
          item.twoFactor = false;
          audit(session, 'Double authentification réinitialisée', delegation);
          return done();
        case 'unlock':
          if (!item.locked) return changed();
          item.locked = false;
          state.failures.delete(item.email);
          audit(session, 'Compte débloqué', delegation);
          return done();
        case 'enable':
          if (!administersTeam(session)) return forbidden();
          if (item.status !== 'DISABLED') return forbidden();
          {
            const holder = UNIQUE_ROLES.includes(item.role) ? members.find((entry) => entry.role === item.role && entry.status !== 'DISABLED') : undefined;
            if (holder) return HttpResponse.json({ code: 'ROLE_TAKEN', holder: `${holder.firstName} ${holder.lastName}` }, { status: 409 });
          }
          item.status = 'ACTIVE';
          audit(session, 'Compte réactivé', delegation);
          return done();
        default:
          return notFound();
      }
    }),
  ),
  http.put(
    '/api/members/:id/extension',
    guarded<Info>(
      (session) => directs(session.role),
      async ({ params, request }) => {
        const item = members.find((entry) => entry.id === params.id);
        if (!item) return notFound();
        item.extension = ((await request.json()) as { extension: string | null }).extension;
        return done();
      },
    ),
  ),
  http.get(
    '/api/billing',
    guarded(canAccessBilling, () =>
      HttpResponse.json({
        firm: {
          name: 'LEGAREC',
          address: '[ADRESSE DU CABINET]',
          phone: '01 87 88 02 98',
          email: 'administratif@legarec.fr',
          siren: '[SIREN]',
          vat: '[N° TVA]',
          signer: 'Marie Dubreuil, direction',
          legalForm: '[FORME JURIDIQUE ET CAPITAL]',
          rcs: '[CAPITAL ET RCS]',
          lateRate: '[TAUX DES PÉNALITÉS]',
        },
        clients: CLIENTS,
        // The invoice never changes: its status says the credit notes that cite it.
        documents: documents.map((item) => {
          const corrected = item.type === 'INVOICE' ? correctedStatus(item.number) : null;
          return corrected ? { ...item, status: corrected, tone: corrected === 'Avoir partiel' ? ('warning' as const) : ('neutral' as const) } : item;
        }),
        drafts: billingDrafts,
        nextNumbers: {
          INVOICE: `FA-2026-${String(nextInvoice).padStart(4, '0')}`,
          QUOTE: `DE-2026-${String(nextQuote).padStart(4, '0')}`,
          CONTRACT: `CT-2026-${String(nextContract).padStart(4, '0')}`,
        },
        stats: [
          { label: 'Devis en attente', value: '2 · 12 876 €', sub: 'réponse du client à noter', tone: 'warning' },
          { label: 'Contrats', value: '5 actifs', sub: '1 à renouveler, 1 à signer' },
        ],
      }),
    ),
  ),
  // « Statistiques »: counted from the invoices listed and the credit notes issued, as `app.billing_statistics`.
  http.get(
    '/api/billing/statistics',
    guarded<Info>(canAccessBilling, ({ request }) => {
      const asked = billingStatisticsQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
      if (!asked.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      return HttpResponse.json(billingFigures(asked.data.period, asked.data.back));
    }),
  ),
  // « Créer depuis un modèle › Facture » (question 298): a draft without a number, or the invoice issued, due in 30 days.
  http.post(
    '/api/billing',
    guarded<Info>(canAccessBilling, async ({ request }) => {
      const body = (await request.json()) as {
        type: 'INVOICE' | 'QUOTE' | 'CONTRACT';
        templateId: string;
        clientId: string | null;
        prospect?: { name: string; address: string; siren: string | null; signer: string };
        lines: { label: string; quantity: number; unitPrice: number }[];
        terms: { id: string; label: string; value: string }[];
        draft: boolean;
        draftId?: string | null;
        expectedGross?: number;
      };
      if (body.type !== 'INVOICE') return offer(body);
      if (isOwnTemplate(body.templateId)) {
        if (!ownBillingTemplate(body.templateId, 'INVOICE')) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      } else if (!(MANUAL_INVOICE_TEMPLATES as readonly string[]).includes(body.templateId))
        return HttpResponse.json({ code: 'COMMISSION_BY_REMITTANCE' }, { status: 409 });
      const client = CLIENTS.find((item) => item.id === body.clientId && item.siren);
      if (!client) return notFound();
      const totals = billingTotals(body.lines);
      if (!body.draft) {
        // As the API: the identity of the firm is kept with the invoice, never a value between brackets.
        const missing = ['name', 'address', 'phone', 'siren', 'vat', 'rcs'].flatMap((field) => {
          const value = firmText(field);
          return !value.trim() ? [field] : (value.match(/\[[A-ZÀ-ÖØ-Þ][^[\]]{2,}\]/u) ?? []).slice(0, 1);
        });
        if (missing.length) return HttpResponse.json({ code: 'FIRM_INCOMPLETE', missing }, { status: 409 });
      }
      if (body.draft) {
        const id = body.draftId ?? `brouillon-${billingDrafts.length + 1}`;
        if (body.draftId && !billingDrafts.some((item) => item.id === body.draftId)) return notFound();
        const saved = {
          id,
          templateId: body.templateId,
          clientId: client.id,
          client: client.name,
          lines: body.lines,
          amount: totals.gross,
          updatedAt: new Date().toISOString(),
        };
        billingDrafts = [saved, ...billingDrafts.filter((item) => item.id !== id)];
        return HttpResponse.json({ id, number: null });
      }
      if (body.expectedGross !== totals.gross || (body.draftId && !billingDrafts.some((item) => item.id === body.draftId)) || totals.net <= 0)
        return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      const today = todayInParis();
      const number = `FA-2026-${String(nextInvoice++).padStart(4, '0')}`;
      const dueOn = new Date(Date.parse(`${today}T12:00:00Z`) + 30 * 86_400_000).toISOString().slice(0, 10);
      billingDrafts = billingDrafts.filter((item) => item.id !== body.draftId);
      documents = [
        doc(number, 'INVOICE', client.name, client.siren, body.lines.map((line) => line.label).join(' · '), today, totals.gross, null, 'Émise', 'marine', {
          dueOn,
          left: totals.gross,
          settleable: true,
        }),
        ...documents,
      ];
      return HttpResponse.json({ id: number, number });
    }),
  ),
  // The document as it would be issued now: nothing is kept nor numbered (27/12/2026).
  http.post(
    '/api/billing/preview',
    guarded<Info>(canAccessBilling, async ({ request }) => {
      const parsed = billingPreviewBody.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const { type, templateId, clientId, prospect, lines, terms, number = '' } = parsed.data;
      if (isOwnTemplate(templateId) && !ownBillingTemplate(templateId, type)) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      const known = CLIENTS.find((item) => item.id === clientId);
      const client = known ? { ...known, name: known.legal } : type === 'QUOTE' && !clientId && prospect ? { ...prospect, siren: prospect.siren ?? '' } : null;
      if (!client) return notFound();
      return HttpResponse.json(billingPageFor({ kind: type, templateId, number, client, lines: type === 'CONTRACT' ? [] : lines, terms }));
    }),
  ),
  http.delete(
    '/api/billing/drafts/:id',
    guarded<Info>(canAccessBilling, ({ params }) => {
      if (!billingDrafts.some((item) => item.id === params.id)) return notFound();
      billingDrafts = billingDrafts.filter((item) => item.id !== params.id);
      return done();
    }),
  ),
  // The answer of the client to a quote or a contract, noted once (question 299).
  http.post(
    '/api/billing/:id/decision',
    guarded<Info>(canAccessBilling, async ({ params, request }) => {
      const body = (await request.json()) as { decision: 'ACCEPTED' | 'REFUSED' | 'SIGNED'; decidedOn: string };
      const item = documents.find((entry) => entry.id === params.id && entry.type !== 'INVOICE');
      if (!item) return notFound();
      const wrong =
        body.decidedOn < item.date ||
        body.decidedOn > todayInParis() ||
        (item.type === 'QUOTE' ? body.decision === 'SIGNED' : body.decision !== 'SIGNED') ||
        (body.decision === 'ACCEPTED' && item.validUntil != null && body.decidedOn > item.validUntil);
      if (wrong) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      if (!item.decidable) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      const status = body.decision === 'ACCEPTED' ? 'Accepté' : body.decision === 'REFUSED' ? 'Refusé' : 'Signé';
      const tone = body.decision === 'REFUSED' ? ('neutral' as const) : ('success' as const);
      documents = documents.map((entry) => (entry === item ? { ...entry, status, tone, decidable: false } : entry));
      return done();
    }),
  ),
  // « Marquer réglée »: once, for what is still due as shown.
  http.post(
    '/api/billing/:id/settlement',
    guarded<Info>(canAccessBilling, async ({ params, request }) => {
      const body = (await request.json()) as { paidOn: string; method: 'CHEQUE' | 'TRANSFER'; expectedLeft: number };
      const item = documents.find((entry) => entry.id === params.id && entry.type === 'INVOICE');
      if (!item) return notFound();
      if (!item.settleable || item.left !== body.expectedLeft) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      documents = documents.map((entry) =>
        entry === item ? { ...entry, status: 'Réglée', tone: 'success' as const, settleable: false, settledOn: body.paidOn } : entry,
      );
      return done();
    }),
  ),
];
