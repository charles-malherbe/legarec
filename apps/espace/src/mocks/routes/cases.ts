import {
  type NoteLine,
  type NotePlan,
  invoiceKey,
  isDay,
  PAYMENT_METHOD_LABELS,
  CREDITOR_REQUEST_TOPICS,
  INVOICE_STATE_LABELS,
  invoiceStatesFor,
  isInvoiceClosed,
  invoiceStateChange,
  type InvoiceState,
  SCENARIO_LABELS,
  callDisputeRequest,
  type CallDisputeReason,
  creditorRequestAsk,
  creditorRequestBody,
  type creditorRequestSuggestion,
  caseHoldBody,
  disputeLiftBody,
  creditorRequestCancel,
  todayInParis,
  type CreditorRequestItem,
  caseExchangesBlocks,
  caseExchangesQuery,
  deliveryMatches,
  deliveryStatus,
  casesBlocks,
  exchangeKindOf,
  type CaseExchangeItem,
  type CaseExchangeList,
  allocatePayment,
  isValidSiret,
  debtorDetails,
  addressConfirmation,
  siretText,
  sirenOfNumber,
  type CaseInvoice,
  type NewCase,
  canActOnCase,
  canReadCase,
  claimDeadline,
  handlesAsManager,
  contactHours,
  hasDelegation,
  importsLetters,
  insolvencyLiftBody,
  insolvencyRestoreBody,
  newPayment,
  CASE_NOTE_TITLES,
  caseNote,
  paymentLinkBody,
  REMINDER_GAP_DAYS,
  type BatchTemplate,
  type CaseDetail,
  type CaseInsolvency,
  type CaseFilter,
  type CaseGap,
  type CaseListItem,
  type GdprRequest,
  type Payment,
  type Role,
  type SendingOutcome,
  type SendingRefusal,
  type Session,
  directs,
  CASE_KEY,
  phoneE164,
  type HistoryTopic,
} from '@legarec/contracts';
import { http, HttpResponse } from 'msw';
import { audit } from '../audit';
import { exportResponse, done, forbidden, guarded, notFound, readsCases } from '../http';
import { creditorFacts } from './creditorFacts';
import { documentCountOf } from './documents';
import { addGdprRequest, contactCap, relancesText, serviceReady } from './settings';
import { mayHoldCases } from './steering';
import { noteRecentCase } from '../state';
import { bodaccDemo } from '../bodaccDemo';
import { debtorCompanyDemo } from '../companyDemo';
import { caseCommentHandlers, resetCaseComments, type CommentedCase } from './caseComments';

export const OFFICERS: Record<string, { name: string; role: Role }> = {
  cl: { name: 'Camille Laurent', role: 'COLLECTION_MANAGER' },
  hb: { name: 'Hugo Benali', role: 'CLAIMS_OFFICER' },
  sm: { name: 'Sarah Morel', role: 'CLAIMS_OFFICER' },
  ad: { name: 'Marie Dubreuil', role: 'DIRECTOR' },
};
type Stored = Omit<CaseListItem, 'canAct' | 'officer' | 'bodaccScore' | 'bodaccLevel' | 'companyCeased' | 'missing'> & { group: CaseFilter };
const row = (
  id: string,
  reference: string,
  name: string,
  siret: string,
  creditorId: string,
  creditor: string,
  invoicesLabel: string,
  euros: number,
  daysLate: number | null,
  group: CaseFilter,
  status: CaseListItem['status'],
  statusLabel: string,
  nextAction: string,
  nextDate: string,
  officerId: string | null,
): Stored => ({
  id,
  reference,
  name,
  identifier: siret === 'Particulier' ? 'Particulier' : `SIRET ${siret}`,
  creditorId,
  creditor,
  invoicesLabel,
  amount: euros * 100,
  daysLate,
  group,
  status,
  statusLabel,
  nextAction,
  nextDate,
  officerId,
});

const seed = (): Stored[] => [
  row(
    'demo',
    'LGR-2026-00142',
    'Bâtiplus SAS',
    '512 334 871 00088',
    'md',
    'Matériaux Delta',
    '3 factures',
    48200,
    64,
    'overdue',
    'OVERDUE',
    'En retard',
    'Appel téléphonique',
    'Aujourd’hui',
    'cl',
  ),
  row(
    'helio',
    'LGR-2026-00151',
    'Groupe Hélio',
    '319 935 185 00011',
    'mt',
    'Médiatel',
    '2 factures',
    36750,
    38,
    'reminder',
    'REMINDER',
    'Relance 2',
    'Relance n°3 (ferme)',
    '25 nov.',
    'hb',
  ),
  row(
    'valmont',
    'LGR-2026-00098',
    'Garage Valmont',
    '193 786 571 00094',
    'tl',
    'TransAlp Leasing',
    '4 factures',
    23900,
    97,
    'overdue',
    'FORMAL_NOTICE',
    'Mise en demeure',
    'Transfert contentieux',
    '28 nov.',
    'cl',
  ),
  row(
    'nordis',
    'LGR-2026-00163',
    'Nordis Logistique',
    '854 323 193 00045',
    'er',
    'Énergies Rhône',
    '1 facture',
    21400,
    45,
    'promise',
    'PROMISE',
    'Promesse',
    'Contrôler paiement',
    'Aujourd’hui',
    'sm',
  ),
  row(
    'mistral',
    'LGR-2026-00170',
    'Atelier Mistral',
    '975 749 110 00089',
    'md',
    'Matériaux Delta',
    '1 facture',
    18320,
    52,
    'dispute',
    'DISPUTE',
    'Contesté',
    'Réponse au litige',
    '22 nov.',
    'hb',
  ),
  row(
    'orsay',
    'LGR-2026-00177',
    'Cabinet Orsay',
    '725 276 018 00084',
    'mt',
    'Médiatel',
    'Échéancier 2/6',
    14800,
    12,
    'promise',
    'PLAN',
    'Échéancier',
    'Échéance n°3',
    '5 déc.',
    'sm',
  ),
  row(
    'durand',
    'LGR-2026-00181',
    'Fromagerie Durand',
    '655 979 714 00012',
    'er',
    'Énergies Rhône',
    '2 factures',
    6240,
    21,
    'reminder',
    'REMINDER',
    'Relance 1',
    'Relance n°2',
    '24 nov.',
    'cl',
  ),
  row(
    'castel',
    'LGR-2026-00119',
    'Imprimerie Castel',
    '571 049 741 00069',
    'tl',
    'TransAlp Leasing',
    '1 facture',
    0,
    null,
    'settled',
    'SETTLED',
    'Réglé',
    'Clôturer le dossier',
    '—',
    'hb',
  ),
  row(
    'meunier',
    'LGR-2026-00203',
    'Paul Meunier',
    'Particulier',
    'ch',
    'Crédit Horizon',
    '1 facture',
    2150,
    18,
    'reminder',
    'REMINDER',
    'Relance 1',
    'Relance n°2',
    '30 nov.',
    null,
  ),
  row(
    'lagarde',
    'LGR-2026-00087',
    'Hôtel Lagarde',
    '402 118 556 00027',
    'er',
    'Énergies Rhône',
    '2 factures',
    11900,
    73,
    'overdue',
    'OVERDUE',
    'En retard',
    'Appel téléphonique',
    'Demain',
    'ad',
  ),
];
let cases = seed();
/** What was typed for the cases opened here; absent for those of the mockup. */
let opened: Record<string, { body: NewCase; invoices: CaseInvoice[]; version: number }> = {};
let payments: Record<string, Payment[]> = {};
let extra: Record<string, { history: CaseDetail['history']; exchanges: CaseDetail['exchanges'] }> = {};
/** Fictitious access codes, only held by the simulated API. */
const codes = new Map<string, string>();
const codeVersions = new Map<string, number>();
export const resetCases = () => {
  codes.clear();
  addedContacts.clear();
  contactChanges.clear();
  invoiceStates.clear();
  owedStates.clear();
  codeVersions.clear();
  disputedByCall.clear();
  heldFrom.clear();
  promisedByCall.clear();
  cases = seed();
  opened = {};
  payments = {};
  extra = {};
  reminded.clear();
  emailed.clear();
  texted.clear();
  lettered.clear();
  firstLetters.clear();
  formalNotices.clear();
  remindedCases.clear();
  insolvencies = INSOLVENCIES();
  lifted.clear();
  creditorRequests.clear();
  contactSearches.clear();
  resetCaseComments();
  for (const key of Object.keys(changedDetails)) delete changedDetails[key];
  addressChecks.clear();
  checkedEmails.clear();
};
/** « Demandes » (07/12/2026): the requests of each case, as the API keeps them; the creditor answers in its own space. */
/** The assistant of the demonstration: a test switches it off. */
export const assistant = { creditorRequests: true, notes: true };
/** The cases whose number was searched by SIRET (22/12/2026). */
const contactSearches = new Set<string>();
/** The summary of the demonstration for a note (29/12/2026). */
const NOTE_SUMMARY =
  'Le débiteur reconnaît la créance et demande un paiement en plusieurs fois. Le cabinet lui a proposé un échéancier, à signer dans son espace. À relancer sans réponse de sa part.';
const noteDrafts = new Map<string, string>();
const requestDrafts = new Map<string, { caseId: string; text: string }>();
const REQUEST_DRAFTS = {
  MISSING_ATTACHMENT:
    'Bonjour,\n\nLe débiteur nous demande le justificatif de livraison avant de régler. Pourriez-vous nous transmettre le bon de livraison signé des factures de ce dossier ? Il nous permettra de répondre à sa demande et de poursuivre le recouvrement.\n\nMerci d’avance.',
  PLAN_AGREEMENT:
    'Bonjour,\n\nLe débiteur souhaite régler sa dette en plusieurs fois. Pourriez-vous nous dire si le principe d’un échéancier vous convient ? Nous lui répondrons après votre avis.\n\nMerci d’avance.',
  OTHER:
    'Bonjour,\n\nPour avancer sur ce dossier, nous avons besoin d’une précision de votre part au sujet des factures en attente. Pourriez-vous nous répondre dans votre espace ?\n\nMerci d’avance.',
} as const;
const creditorRequests = new Map<string, (CreditorRequestItem & { cancelled: boolean })[]>();
/** Open ones first; a cancelled one is not shown. */
const requestsOf = (caseId: string): CreditorRequestItem[] =>
  (creditorRequests.get(caseId) ?? [])
    .filter((item) => !item.cancelled)
    .toSorted((a, b) => Number(a.state === 'ANSWERED') - Number(b.state === 'ANSWERED'))
    .map(({ cancelled: _cancelled, ...item }) => item);
/** E-mails sent here to each debtor, all creditors together: the cap of the week, simulated without its week. */
const emailed = new Map<string, number>();
/** Texts sent here to each debtor (payment links), all creditors together: the cap of the week, without its week. */
const texted = new Map<string, number>();
/** Registered letters sent here to each debtor: the cap of the month, simulated without its month (question 210). */
const lettered = new Map<string, number>();
/** The highest level of e-mail reminder that has left a case here, and when. */
const reminded = new Map<string, { level: number; at: number }>();
/** The first letter of the cases of the mockup; those opened here have theirs once a registered letter has left for them. */
const FIRST_LETTER = { reference: 'LR-2026-0142', date: '2026-09-15' };
const firstLetters = new Map<string, NonNullable<CaseDetail['firstLetter']>>();
/** Cases whose formal notice has left here by registered letter: nothing more for them in a grouped reminder. */
const formalNotices = new Set<string>();
/** Cases reminded here by e-mail or letter: « En relance », their invoices « À traiter » now « En cours de traitement » (02/01/2027). */
const remindedCases = new Set<string>();
/** A notice of collective procedure as the simulated API keeps it for a case (watch of the BODACC, 07/12/2026). */
type Notice = Omit<CaseInsolvency, 'notice' | 'count' | 'claimDeadline' | 'canLift'> & { id: string };
/**
 * The notices of the BODACC not lifted for each case, the latest first. Garage Valmont is in receivership: a fictitious
 * notice. As the API, any of them suspends every sending of the case, until the manager lifts them.
 */
const INSOLVENCIES = (): Map<string, Notice[]> =>
  new Map([
    [
      'valmont',
      [
        {
          id: 'avis-valmont-1',
          kind: 'ANNOUNCEMENT',
          family: 'OPENING',
          nature: 'OPENING_RECOVERY',
          judgedOn: '2026-11-17',
          publishedOn: '2026-11-20',
          court: 'Tribunal de commerce de Grenoble',
          administrator: 'SELARL Exemple Mandataires, Maître Claire Exemple',
          url: 'https://www.bodacc.fr/pages/annonces-commerciales-detail/?q.id=id:A202600000001',
        },
      ],
    ],
  ]);
let insolvencies = INSOLVENCIES();
/** The notices lifted last on each case, and by whom: « Annuler » puts them back (17/12/2026). */
const lifted = new Map<string, { by: string; notices: Notice[] }>();
/**
 * Whether a case has a running plan, as the simulated plans say (Échéanciers): set by the plans themselves, which read the
 * cases (no import the other way).
 */
let planRunning: (caseId: string) => boolean = () => false;
export const readPlansWith = (read: (caseId: string) => boolean) => {
  planRunning = read;
};
const closed = (item: Stored) => item.status === 'SETTLED' || item.status === 'LOST';
const disputed = (item: Stored) => item.status === 'DISPUTE' || item.status === 'LITIGATION';
/** As `insolventCases` of the API: a notice of the BODACC not lifted for an open case. */
const insolvent = (item: Stored) => !closed(item) && (insolvencies.get(item.id)?.length ?? 0) > 0;
/** For the queue of the page Appels, as the API: nobody is offered to call a debtor in a collective procedure. */
export const insolventCase = (caseId: string) => {
  const item = find(caseId);
  return item !== undefined && insolvent(item);
};
/**
 * As `promisedUntil` of the API (question 218): the day of the last promise of payment noted on a call sheet of the case,
 * while it has not passed on the simulated day (the reminders wait until that day, included); null otherwise.
 */
const promisedUntil = (item: Stored): string | null => {
  const day = promisedByCall.get(item.id)?.at(-1);
  return day !== undefined && day >= TODAY ? day : null;
};
/**
 * What suspends every sending of a case (question 218), as `suspensionOf` of the API: a collective procedure of the debtor
 * (watch of the BODACC), a dispute or a litigation, then a plan its debtor accepted, on time or in default (the API
 * suspends under any active plan, and never writes a default), then a promise of payment until its day.
 */
const suspensionOf = (item: Stored): SendingRefusal | null =>
  insolvent(item)
    ? 'DEBTOR_INSOLVENT'
    : disputed(item)
      ? 'CASE_DISPUTED'
      : item.status === 'ON_HOLD'
        ? 'CASE_ON_HOLD'
        : planRunning(item.id)
          ? 'PLAN_RESPECTED'
          : promisedUntil(item)
            ? 'PROMISE_PENDING'
            : null;
const firstLetterOf = (item: Stored) => (opened[item.id] ? (firstLetters.get(item.id) ?? null) : FIRST_LETTER);
/** The e-mail addresses of a case, as the API compares them: those typed when it was opened here, or those of the mockup. */
const emailsOf = (item: Stored) => {
  const typed = opened[item.id];
  return typed ? typed.body.contacts.filter((contact) => contact.kind === 'EMAIL').map((contact) => contact.value.trim().toLowerCase()) : contactsOf(item.id);
};
/** As `ofCase` of the API: what the case itself forbids an e-mail reminder, in the order of its rules. */
const caseRefusal = (item: Stored): SendingRefusal | null => {
  if (closed(item)) return 'CASE_CLOSED';
  const suspended = suspensionOf(item);
  if (suspended) return suspended;
  // The reminders of the kit name a company by its SIREN: never an individual.
  if (item.identifier === 'Particulier') return 'INDIVIDUAL';
  // The first contact is a postal letter: nothing else before it has left (question 83).
  if (!firstLetterOf(item)) return 'NO_FIRST_LETTER';
  return emailsOf(item).length === 0 ? 'NO_EMAIL' : null;
};
/**
 * When a simulated e-mail leaves, the same for every request: the simulated day of the cases (Wednesday 25/11/2026) at
 * this hour, never the clock of the browser. The hours of Wednesday in Paramètres › Relances decide `OUTSIDE_HOURS`.
 */
const SENT_AT = '10:30';
/**
 * As `ofFirm` of the API: what stops every e-mail at that moment, the key of Resend in the vault, then the hours of
 * Paramètres › Relances (question 160). A value of the firm still between brackets (`FIRM_INCOMPLETE`) is not simulated:
 * those of the simulations all are until the firm types them, and nothing would ever leave.
 */
const firmRefusal = (): SendingRefusal | null => {
  if (!serviceReady('RESEND_API_KEY')) return 'SERVICE_NOT_READY';
  return contactHours(relancesText).outsideHours('EMAIL', TODAY, SENT_AT) ? 'OUTSIDE_HOURS' : null;
};
/** Whether the e-mails of a debtor have reached the cap of Paramètres › Relances, all creditors together. */
const emailsCapped = (debtor: string) => (emailed.get(debtor) ?? 0) >= contactCap('emails');
const countEmail = (debtor: string) => emailed.set(debtor, (emailed.get(debtor) ?? 0) + 1);
/**
 * As `nextInBatch` of the API (question 220): nothing once a formal notice is in the story of the case, whatever its
 * channel, then the level after the highest that has left by e-mail, a week after it. Nothing is ever pending here: a
 * simulated reminder leaves at once (no `REMINDER_PENDING`).
 */
const nextInBatch = (item: Stored): BatchTemplate | SendingRefusal => {
  const last = reminded.get(item.id);
  if (item.status === 'FORMAL_NOTICE' || formalNotices.has(item.id) || (last && last.level >= 2)) return 'NO_NEXT_REMINDER';
  if (last && Date.now() - last.at < REMINDER_GAP_DAYS * 86_400_000) return 'TOO_SOON';
  return last ? 'FIRM' : 'FRIENDLY';
};
/** As a grouped reminder of the API, before the cap: the case, then the firm, then the level. */
const batchChoiceOf = (item: Stored) => caseRefusal(item) ?? firmRefusal() ?? nextInBatch(item);
/**
 * As `ofPlanCase` of the API, for the reminder of an installment: the case closed, its debtor in a collective procedure, in
 * dispute or litigation, under a promise of payment until its day (its own plan suspends nothing), without first letter
 * or e-mail address. An individual receives it.
 */
const planCaseRefusal = (item: Stored): SendingRefusal | null => {
  if (closed(item)) return 'CASE_CLOSED';
  if (insolvent(item)) return 'DEBTOR_INSOLVENT';
  if (disputed(item)) return 'CASE_DISPUTED';
  if (item.status === 'ON_HOLD') return 'CASE_ON_HOLD';
  if (promisedUntil(item)) return 'PROMISE_PENDING';
  if (!firstLetterOf(item)) return 'NO_FIRST_LETTER';
  return emailsOf(item).length === 0 ? 'NO_EMAIL' : null;
};
/**
 * The reminder of the next installment of a plan (question 221), once it is the one confirmed: the case, then the firm,
 * then the cap of the debtor, without override. A plan whose case the simulations do not have is judged by the firm and
 * the cap alone. The e-mail is counted when it leaves.
 */
export const remindInstallment = (caseId: string, debtor: string): SendingRefusal | null => {
  const item = find(caseId);
  const name = item?.name ?? debtor;
  const refusal = (item ? planCaseRefusal(item) : null) ?? firmRefusal() ?? (emailsCapped(name) ? 'CONTACT_CAP' : null);
  if (!refusal) countEmail(name);
  return refusal;
};
const isTemplate = (value: string): value is BatchTemplate => value === 'FRIENDLY' || value === 'FIRM';
/** As the API: every case read (404) and acted on (403), or nothing. */
const allOf = (ids: string[], session: Session): Stored[] | Response => {
  const items = [...new Set(ids)].map(find);
  const known = items.filter((item): item is Stored => !!item && canReadCase(session, ownership(item)));
  if (known.length !== items.length) return notFound();
  return known.some((item) => !canActOnCase(session, ownership(item))) ? forbidden() : known;
};

const ownership = (item: Stored) => ({ officerId: item.officerId, officerRole: item.officerId ? (OFFICERS[item.officerId]?.role ?? 'CLAIMS_OFFICER') : null });
export const readable = (session: Session) => cases.filter((item) => canReadCase(session, ownership(item)));
export const allNames = () => cases.map((item) => item.name);
export const actsOn = (session: Session, caseId: string) => cases.some((item) => item.id === caseId && canActOnCase(session, ownership(item)));
/** A case as « Rattacher à… » of Suivi des courriers proposes it (13/12/2026): every case has the address of the demonstration. */
export const casesForLetters = (session: Session) =>
  readable(session).map((item) => ({
    id: item.id,
    reference: item.reference,
    debtor: item.name,
    creditor: item.creditor,
    postalCode: detailsOf(item).postalCode,
    address: detailsOf(item).address,
    canAct: canActOnCase(session, ownership(item)),
  }));
/** The imported letter is dissociated by who imports the letters, from a case they act on (13/12/2026): the others see the line only. */
const shownImports = (session: Session, caseId: string, lines: CaseDetail['exchanges']): CaseDetail['exchanges'] =>
  importsLetters(session) && actsOn(session, caseId) ? lines : lines.map(({ importId: _importId, ...line }) => line);
type ImportedLetter = { importId: string; channel: 'LETTER' | 'REGISTERED_LETTER'; date: string; tracking: string | null; delivered: string | null };
const importedKind = (letter: ImportedLetter) => (letter.channel === 'REGISTERED_LETTER' ? 'Courrier recommandé' : 'Courrier simple');
/**
 * A letter read from MySendingBox matched with a case (13/12/2026), as `app.match_letter_import` writes it: a line of its
 * exchanges, on the day it was sent, and its history.
 */
export const importedLetterMatched = (caseId: string, session: Session, letter: ImportedLetter, automatic: boolean) => {
  log(
    caseId,
    session,
    'Courrier importé de MySendingBox',
    `${importedKind(letter)} · envoyé le ${letter.date}${automatic ? ' · rattaché automatiquement' : ''}`,
  );
  extra[caseId]!.exchanges.unshift({
    id: `sending-${letter.importId}`,
    channel: letter.channel,
    provider: 'MYSENDINGBOX',
    title: `${letter.channel === 'REGISTERED_LETTER' ? 'Courrier recommandé' : 'Courrier'} importé de MySendingBox`,
    text: [letter.tracking ? `N° ${letter.tracking}` : null, letter.delivered ? `Distribué le ${letter.delivered}` : 'Envoyé'].filter(Boolean).join(' · '),
    when: letter.date.slice(0, 5),
    delivery: letter.delivered ? 'DELIVERED' : 'SENT',
    acknowledgmentId: null,
    verified: true,
    imported: true,
    importId: letter.importId,
  });
};
/** An e-mail read at Resend joins the history and the exchanges of its case (`app.add_email_import`). */
export const importedEmail = (caseId: string, session: Session, subject: string) => {
  log(caseId, session, 'E-mail envoyé par Resend', `${subject} · importé de Resend`);
  extra[caseId]!.exchanges.unshift({
    id: 'imported-email-demo',
    channel: 'EMAIL_OUT',
    provider: 'RESEND',
    title: subject,
    text: 'envoi simulé',
    when: '10 décembre',
    delivery: 'DELIVERED',
    acknowledgmentId: null,
    verified: true,
    imported: true,
  });
};
/** « Dissocier »: the line leaves the case, with its files, and the history says it (`app.unmatch_letter_import`). */
export const importedLetterUnmatched = (caseId: string, session: Session, letter: ImportedLetter) => {
  const entry = extra[caseId];
  if (entry) entry.exchanges = entry.exchanges.filter((line) => line.importId !== letter.importId);
  log(caseId, session, 'Courrier importé dissocié', `${importedKind(letter)} · envoyé le ${letter.date} · retiré du dossier avec ses pièces`, 'warning');
};
/** Addresses recorded on a case: the only ones a message of that case may go to. */
export const contactsOf = (caseId: string) => (caseId === 'demo' ? ['compta@batiplus.example', 'j.ferrand@batiplus.example'] : [`contact@${caseId}.example`]);
/** Case behind a debtor's address, as the API would find it. */
export const caseOfEmail = (email: string) => cases.find((item) => contactsOf(item.id).includes(email.trim().toLowerCase()))?.id ?? null;
/** As `bodaccOf` of the API (17/12/2026): the BODACC of the debtor of a case, on the simulated day. */
const bodaccOfItem = (item: Stored, session: Session) =>
  bodaccDemo(item.id, {
    individual: item.identifier === 'Particulier',
    open: !closed(item),
    canAct: canActOnCase(session, ownership(item)),
    today: TODAY,
  });
/** What some open cases lack (23/12/2026), as the API says it. */
const GAPS: Record<string, CaseGap[]> = { helio: ['PHONE'], valmont: ['ADDRESS', 'EMAIL'] };
const gapsOf = (item: Stored): CaseGap[] => (closed(item) ? [] : (GAPS[item.id] ?? []));
/** The state of the invoices still owed of a case, once one was changed here. */
const owedStates = new Map<string, InvoiceState[]>();
/** As `SHOWN_STATUS` of the API (27/12/2026): the weightiest state of the invoices still owed, but on a case held or ended. */
const byInvoices = (item: Stored): Partial<Pick<Stored, 'status' | 'statusLabel' | 'group'>> => {
  const states = owedStates.get(item.id) ?? [];
  if (closed(item) || ['LITIGATION', 'DISPUTE', 'ON_HOLD'].includes(item.status)) return {};
  if (states.includes('DISPUTED')) return { status: 'DISPUTE', statusLabel: 'Contesté', group: 'dispute' };
  if (states.includes('PLAN')) return { status: 'PLAN', statusLabel: 'Échéancier', group: 'promise' };
  if (states.includes('PROMISE')) return { status: 'PROMISE', statusLabel: 'Promesse', group: 'promise' };
  // A reminder left (02/01/2027).
  if (['NEW', 'OVERDUE', 'REMINDER'].includes(item.status) && formalNotices.has(item.id))
    return { status: 'FORMAL_NOTICE', statusLabel: 'Mise en demeure', group: 'reminder' };
  if (['NEW', 'OVERDUE'].includes(item.status) && remindedCases.has(item.id)) return { status: 'REMINDER', statusLabel: 'En relance', group: 'reminder' };
  return {};
};
const groupOf = (item: Stored): CaseFilter => byInvoices(item).group ?? item.group;
const toItem = (item: Stored, session: Session): CaseListItem => {
  const { group: _group, ...rest } = { ...item, ...byInvoices(item) };
  const bodacc = bodaccOfItem(item, session);
  // As `SHOWN_STATUS` of the API (21/12/2026): a procedure not lifted comes before the status stored.
  const inProcedure = !closed(item) && item.status !== 'LITIGATION' && insolvent(item);
  return {
    ...rest,
    ...(inProcedure ? { status: 'INSOLVENCY' as const, statusLabel: 'Procédure collective' } : {}),
    officer: item.officerId ? (OFFICERS[item.officerId]?.name ?? null) : null,
    canAct: canActOnCase(session, ownership(item)),
    bodaccScore: bodacc.score,
    bodaccLevel: bodacc.level,
    companyCeased: debtorCompanyDemo(item.id, '')?.active === false,
    missing: gapsOf(item),
  };
};
const find = (id: unknown) => cases.find((item) => item.id === id);
const normalize = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const AGE: Record<string, [number, number]> = { '0-30': [0, 30], '31-60': [31, 60], '61-90': [61, 90], '90+': [91, 9999] };
/** Totals of the mockup for the whole firm; a role with a reduced scope gets its own counts. */
const FIRM: Record<CaseFilter, number> = { all: 248, overdue: 86, reminder: 72, promise: 41, dispute: 14, settled: 35, unassigned: 1 };

/** As the API (`app.on_behalf_of()`): the delegated Developer acts on a case for the Director, whose name the history keeps. */
// The Developer acts in his own name since 19/12/2026: nobody acts for the Director but his delegate, the manager.
const forDirector = (_session: Session): string | null => null;
/** A line of the history of a case; whatever the delegated Developer does is noted for the Director (question 410). */
/** The API knows the kind of a line; here its title says it. */
const topicOf = (title: string): HistoryTopic =>
  /relance|courrier|plafond|avis de nouveau/iu.test(title)
    ? 'REMINDERS'
    : /appel/iu.test(title)
      ? 'CALLS'
      : /e-mail|SMS|lien de paiement|espace débiteur/iu.test(title)
        ? 'MESSAGES'
        : /paiement|échéancier|chèque|quittance/iu.test(title)
          ? 'PAYMENTS'
          : /^document/iu.test(title)
            ? 'DOCUMENTS'
            : /^(note|commentaire)/iu.test(title)
              ? 'NOTES'
              : 'CASE';
const log = (
  id: string,
  session: Session,
  title: string,
  detail: string,
  tone: CaseDetail['history'][number]['tone'] = 'info',
  onBehalfOf: string | null = forDirector(session),
) => {
  const entry = (extra[id] ??= { history: [], exchanges: [] });
  entry.history.unshift({
    id: `${id}-${entry.history.length}`,
    topic: topicOf(title),
    title,
    detail,
    date: new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'Europe/Paris' }).format(new Date()),
    actor: `${session.firstName} ${session.lastName}`,
    onBehalfOf,
    tone,
  });
};
/** The status a sheet « Litige » of the page Appels took a case from, until its « Annuler » (`calls.status_before_dispute`). */
/** What « Reprendre le recouvrement » gives back (`cases.status_before_hold`). */
const heldFrom = new Map<string, Pick<Stored, 'status' | 'statusLabel' | 'group'>>();
const disputedByCall = new Map<string, Pick<Stored, 'status' | 'statusLabel' | 'group'>>();
/**
 * A sheet « Litige » with the reminders suspended, as `app.dispute_by_call`: the case in dispute, but one already in
 * dispute, in litigation or closed; one line of history with the reason. True when the case changed.
 */
export const disputeByCall = (id: string, session: Session, reason: string): boolean => {
  const item = find(id);
  if (!item || ['DISPUTE', 'LITIGATION', 'SETTLED', 'LOST'].includes(item.status)) return false;
  disputedByCall.set(id, { status: item.status, statusLabel: item.statusLabel, group: item.group });
  item.status = 'DISPUTE';
  item.statusLabel = 'Contesté';
  item.group = 'dispute';
  log(id, session, 'Passage en litige', reason, 'warning');
  return true;
};
/**
 * « Demander l'avis du créancier » of a sheet « Litige » (07/12/2026), as `app.ask_creditor`: why it is refused (nobody to
 * read it, another number of accounts than the confirmation said), or null when it may be asked.
 */
export const creditorRefusal = (id: string, accounts: number | undefined): 'NO_CREDITOR_ACCOUNT' | 'CHANGED' | null => {
  const item = find(id);
  const counted = item ? creditorFacts.accountsOf(item.creditorId) : 0;
  if (counted === 0) return 'NO_CREDITOR_ACCOUNT';
  return counted === accounts ? null : 'CHANGED';
};
/** The request of that sheet, after `creditorRefusal`: « Autre demande », in the words of the API, after the dispute. */
export const askByCall = (id: string, session: Session, reason: CallDisputeReason) => {
  const asked = {
    id: crypto.randomUUID(),
    topic: 'OTHER' as const,
    text: callDisputeRequest(reason),
    author: `${session.firstName} ${session.lastName}`,
    channel: 'SPACE' as const,
  };
  creditorRequests.set(id, [{ ...asked, askedOn: todayInParis(), state: 'OPEN', answer: null, cancelled: false }, ...(creditorRequests.get(id) ?? [])]);
  log(id, session, 'Demande au créancier', 'Avis sur la contestation', 'info');
};
/** « Annuler » of that sheet, as `app.undo_call_dispute`: the status the case had, if it is still in dispute. */
export const undoCallDispute = (id: string, session: Session) => {
  const before = disputedByCall.get(id);
  const item = find(id);
  disputedByCall.delete(id);
  if (!before || item?.status !== 'DISPUTE') return;
  Object.assign(item, before);
  log(id, session, 'Passage en litige annulé', '', 'neutral');
};
/**
 * The promised days of the sheets « Promesse de paiement » of each case, the last one last (`calls.promise_on`, question
 * 218): as `LAST_PROMISE` of the API, the last one holds the reminders until its day.
 */
const promisedByCall = new Map<string, string[]>();
/**
 * « Envoyer un récapitulatif de l’échange par e-mail » of a sheet (07/12/2026), as `PaymentLinks.recap`: why it is refused
 * (the rules of a payment link by e-mail, the case as the sheet leaves it), or null once it is noted in the history.
 */
export const recapByCall = (id: string, session: Session, disputing: boolean): SendingRefusal | null => {
  const item = find(id);
  if (!item || closed(item)) return 'CASE_CLOSED';
  if (insolvent(item)) return 'DEBTOR_INSOLVENT';
  if (disputing || disputed(item)) return 'CASE_DISPUTED';
  if (item.status === 'ON_HOLD') return 'CASE_ON_HOLD';
  if (!firstLetterOf(item)) return 'NO_FIRST_LETTER';
  if (contactHours(relancesText).outsideHours('EMAIL', TODAY, SENT_AT)) return 'OUTSIDE_HOURS';
  log(id, session, 'Récapitulatif d’appel envoyé', 'E-mail');
  return null;
};
export const promiseByCall = (id: string, day: string) => {
  promisedByCall.set(id, [...(promisedByCall.get(id) ?? []), day]);
};
/** « Annuler » of that sheet empties it: the promise noted before, if any, holds again. */
export const undoCallPromise = (id: string) => {
  promisedByCall.set(id, (promisedByCall.get(id) ?? []).slice(0, -1));
};

const TODAY = '2026-11-25';
const lateDays = (due: string) => Math.max(0, Math.round((Date.parse(TODAY) - Date.parse(due)) / 86_400_000));
const left = (invoices: CaseInvoice[]) => invoices.reduce((sum, invoice) => sum + invoice.left, 0);
/** As the API (06/12/2026): an empty number is drawn; one this creditor already has becomes the reference of the creditor. */
const numbered = (reference: string, creditorId: string, invoices: CaseInvoice[], already: CaseInvoice[] = []) => {
  const used = new Set(
    [
      ...Object.values(opened)
        .filter((entry) => entry.body.creditorId === creditorId)
        .flatMap((entry) => entry.invoices),
      ...already,
    ].map((invoice) => invoice.number.toLowerCase()),
  );
  let next = 1;
  return invoices.map((invoice) => {
    const taken = invoice.number !== '' && used.has(invoice.number.toLowerCase());
    if (invoice.number !== '' && !taken) {
      used.add(invoice.number.toLowerCase());
      return invoice;
    }
    while (used.has(`${reference}-f${next}`.toLowerCase())) next += 1;
    const number = `${reference}-F${next}`;
    used.add(number.toLowerCase());
    if (!taken) return { ...invoice, number };
    return { ...invoice, number, externalRef: (invoice.externalRef ? `${invoice.externalRef} · ${invoice.number}` : invoice.number).slice(0, 60) };
  });
};
const labelOf = (count: number) => `${count} facture${count > 1 ? 's' : ''}`;

/** The status of each invoice changed from the case page (17/12/2026), by its id. */
const invoiceStates = new Map<string, InvoiceState>();
/** As the database: « LGR- » and eight characters without 0, O, 1, I nor L, the same for an invoice each time. */
const REFERENCE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const invoiceReference = (seed: string) => {
  let hash = 2166136261;
  let drawn = 'LGR-';
  for (let index = 0; index < 8; index += 1) {
    for (const char of `${seed}:${index}`) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
    drawn += REFERENCE_ALPHABET[hash % REFERENCE_ALPHABET.length];
  }
  return drawn;
};
type MockInvoice = { number: string; issued: string; due: string; principal: number; interest: number; fees: number; paid: number; state: InvoiceState };
/** The invoices of the detail, as the API writes them: principal + interest + fees = total, total − paid = left. */
const invoicesOf = (caseId: string, rows: MockInvoice[]): Pick<CaseDetail, 'invoices' | 'totals'> => {
  const invoices = rows.map((row, index) => {
    const id = `${caseId}-f${index + 1}`;
    const given = invoiceStates.get(id) ?? row.state;
    const state = given === 'TO_PROCESS' && remindedCases.has(caseId) ? 'IN_PROGRESS' : given;
    // What is paid goes first to the interest, then to the principal.
    const principalPaid = Math.max(0, row.paid - row.interest);
    // As PostgreSQL (21/12/2026): cancelled or written off, only what was paid stays of it, without interest nor indemnity.
    const waived = isInvoiceClosed(state) ? row.principal - principalPaid : 0;
    const principal = row.principal - waived;
    const [interest, fees] = isInvoiceClosed(state) ? [Math.min(row.interest, row.paid), 0] : [row.interest, row.fees];
    const total = principal + interest + fees;
    const principalLeft = principal - principalPaid;
    return {
      id,
      number: row.number,
      reference: invoiceReference(id),
      issued: row.issued,
      due: row.due,
      amount: principalLeft,
      daysLate: lateDays(row.due),
      state,
      waived,
      figures: { principal, interest, fees, total, paid: row.paid, left: total - row.paid },
    };
  });
  const sum = (key: keyof CaseDetail['totals']) => invoices.reduce((total, invoice) => total + invoice.figures[key], 0);
  return {
    invoices,
    totals: { principal: sum('principal'), interest: sum('interest'), fees: sum('fees'), total: sum('total'), paid: sum('paid'), left: sum('left') },
  };
};
/**
 * The addresses Hunter.io had set aside (13/12/2026) before it was removed (19/12/2026), by case (`case/contact`), with their
 * day: they stay so until a colleague uses one anyway. Empty in the demonstration, filled by the tests.
 */
export const checkedEmails = new Map<string, string>();
type Email = { id: string; value: string; verified: boolean };
/** The e-mail addresses of a case of the mockup, or typed when it was opened here. */
const addressesOf = (item: Stored): Email[] =>
  opened[item.id]
    ? opened[item.id]!.body.contacts.flatMap((contact, index) => (contact.kind === 'EMAIL' ? [{ id: `n${index}`, value: contact.value, verified: false }] : []))
    : contactsOf(item.id).map((value, index) => ({ id: `e${index + 1}`, value, verified: index === 0 }));
/** What a colleague added or changed in the tab « Contacts » (22/12/2026), by case. */
const addedContacts = new Map<string, CaseDetail['contacts']>();
const contactChanges = new Map<string, { status?: string; primary?: boolean }>();
/** As the API: the main one of its kind first; one marked as wrong is no longer listed. */
const contactsShown = (item: Stored, contacts: CaseDetail['contacts']): CaseDetail['contacts'] =>
  [...contacts, ...(addedContacts.get(item.id) ?? [])].flatMap((contact) => {
    const change = contactChanges.get(`${item.id}/${contact.id}`);
    if (change?.status === 'INVALID') return [];
    return [{ ...contact, verified: change?.status === 'VERIFIED' || contact.verified, primary: change?.primary ?? contact.primary }];
  });
const makePrimary = (item: Stored, session: Session, kind: string, id: string) => {
  for (const contact of detailOf(item, session).contacts)
    if (contact.kind === kind)
      contactChanges.set(`${item.id}/${contact.id}`, { ...contactChanges.get(`${item.id}/${contact.id}`), primary: contact.id === id });
};
/** The addresses in service. */
const emailContacts = (item: Stored): CaseDetail['contacts'] =>
  addressesOf(item)
    .filter((email) => !checkedEmails.has(`${item.id}/${email.id}`))
    .map((email, index) => ({
      ...email,
      kind: 'EMAIL' as const,
      label: index === 0 ? 'Comptabilité' : 'Contact',
      primary: index === 0,
      source: 'CREDITOR' as const,
    }));
/** The others, as a bounce is shown: « vérification Hunter.io le 13/12 ». */
const checkedAside = (item: Stored): CaseDetail['invalidEmails'] =>
  addressesOf(item).flatMap((email) => {
    const on = checkedEmails.get(`${item.id}/${email.id}`);
    return on ? [{ id: email.id, value: email.value, note: `vérification Hunter.io le ${on.slice(8, 10)}/${on.slice(5, 7)}`, cause: 'CHECK' as const }] : [];
  });
/** A coordinate added from the page of a case: kept for its tab « Contacts ». */
export const noteContact = (
  caseId: string,
  body: { kind: 'PHONE' | 'EMAIL'; label: string; value: string; primary: boolean; source: CaseDetail['contacts'][number]['source'] },
  session: Session,
): Response => {
  const item = find(caseId);
  if (!item || !canReadCase(session, ownership(item))) return notFound();
  if (!canActOnCase(session, ownership(item))) return forbidden();
  const added = addedContacts.get(item.id) ?? [];
  const id = `a${added.length + 1}`;
  addedContacts.set(item.id, [...added, { id, kind: body.kind, value: body.value, label: body.label, source: body.source, verified: false, primary: false }]);
  if (body.primary) makePrimary(item, session, body.kind, id);
  log(item.id, session, 'Coordonnée ajoutée', body.kind === 'PHONE' ? 'Téléphone' : 'E-mail');
  return done();
};
export const changeContact = (caseId: string, contactId: string, body: { status?: string; primary?: boolean }, session: Session): Response | null => {
  const item = find(caseId);
  const contact = item && detailOf(item, session).contacts.find((entry) => entry.id === contactId);
  if (!contact) return null;
  if (!canActOnCase(session, ownership(item))) return forbidden();
  contactChanges.set(`${item.id}/${contactId}`, { ...contactChanges.get(`${item.id}/${contactId}`), ...body });
  if (body.primary) makePrimary(item, session, contact.kind, contactId);
  return done();
};
/**
 * « Utiliser quand même » (13/12/2026), from the page of a case: an address Hunter.io had set aside, back in service. As
 * the API, through the change of a coordinate; null when the address is not one of those.
 */
export const restoreCheckedEmail = (caseId: string, contactId: string, session: Session): Response | null => {
  const item = find(caseId);
  if (!item || !checkedEmails.has(`${caseId}/${contactId}`)) return null;
  if (!canReadCase(session, ownership(item))) return notFound();
  if (!canActOnCase(session, ownership(item))) return forbidden();
  checkedEmails.delete(`${caseId}/${contactId}`);
  log(item.id, session, 'Adresse e-mail rétablie', '');
  return done();
};
const openedDetail = (item: Stored, { body, invoices }: { body: NewCase; invoices: CaseInvoice[] }, session: Session): CaseDetail => ({
  ...toItem(item, session),
  creditorRequestAi: assistant.creditorRequests,
  noteAi: assistant.notes,
  path: pathOf(item, session),
  creditorRef: body.externalReference || '—',
  disputeHeld: item.status === 'DISPUTE',
  isIndividual: body.kind === 'INDIVIDUAL',
  correctable: correctableOf(item, session),
  addressCheck: addressChecks.get(item.id) ?? null,
  register: registerOf(item),
  principal: left(invoices),
  interest: 0,
  fees: body.kind === 'INDIVIDUAL' ? 0 : invoices.filter((invoice) => lateDays(invoice.dueOn) > 0).length * 4000,
  remindersSent: 0,
  remindersTotal: 0,
  risk: null,
  bodacc: bodaccOfItem(item, session),
  company: null,
  contacts: [
    ...body.contacts.flatMap((contact, index) =>
      contact.kind === 'PHONE'
        ? [
            {
              id: `n${index}`,
              kind: contact.kind,
              value: contact.value,
              verified: false,
              label: contact.label,
              primary: index === 0,
              source: 'CREDITOR' as const,
            },
          ]
        : [],
    ),
    ...emailContacts(item),
  ],
  invalidEmails: checkedAside(item),
  mainContact: {
    name: body.contactName || 'Aucun interlocuteur',
    title: body.contactTitle,
    phone: body.contacts.find((contact) => contact.kind === 'PHONE')?.value ?? '',
    email: body.contacts.find((contact) => contact.kind === 'EMAIL')?.value ?? '',
    address: `${body.address}, ${body.postalCode} ${body.city}`,
  },
  aiSummary: null,
  ...invoicesOf(
    item.id,
    invoices.map((invoice) => ({
      number: invoice.number,
      issued: invoice.issuedOn,
      due: invoice.dueOn,
      principal: invoice.left,
      interest: 0,
      fees: body.kind === 'INDIVIDUAL' || lateDays(invoice.dueOn) === 0 ? 0 : 4000,
      paid: 0,
      state: 'TO_PROCESS' as const,
    })),
  ),
  history: extra[item.id]?.history ?? [],
  exchanges: [],
  payments: payments[item.id] ?? [],
  proofs: [],
  documentCount: documentCountOf(item.id),
  mandate: { sector: '', terms: creditorFacts.mandateOf(item.creditorId)?.terms ?? [] },
  otherClaims: [],
  scenarioName: SCENARIO_LABELS.BUSINESS,
  scenario: [],
  firstLetter: firstLetters.get(item.id) ?? null,
  contactLimit: null,
  insolvency: insolvencyOf(item, session),
  creditorAccounts: creditorFacts.accountsOf(item.creditorId),
  creditorContact: creditorFacts.contactOf(item.creditorId),
  creditorRequests: requestsOf(item.id),
});
const opens = (session: Session) => directs(session.role) || session.role === 'COLLECTION_MANAGER';
/**
 * « Modifier le débiteur », « Confirmer l'adresse », the recordings and transcriptions of the calls: the Director and the
 * manager, and the Developer for the Director under the administrative delegation (question 410), on a case they act on.
 */
const handles = (session: Session) => directs(session.role) || handlesAsManager(session);
/**
 * As `insolvencyOf` of the API: the latest notice not lifted for an open case, how many, the day the claim is declared
 * before; lifted by the manager, or by the Director on a case of their own.
 */
const insolvencyOf = (item: Stored, session: Session): CaseDetail['insolvency'] => {
  const pending = insolvencies.get(item.id) ?? [];
  const [latest] = pending;
  if (!latest || closed(item)) return null;
  const { id, ...notice } = latest;
  return {
    ...notice,
    notice: id,
    count: pending.length,
    claimDeadline: pending.map((one) => claimDeadline(one)).find((day) => day !== null) ?? null,
    canLift: opens(session) && canActOnCase(session, ownership(item)),
  };
};
/** As the API: the Director, the manager and the delegated Developer correct the debtor from a case they act on (question 138). */
type Details = NonNullable<CaseDetail['correctable']>['details'];
/** « Modifier le débiteur » (06/12/2026): what the case knows of its debtor, as typed here. */
export const changedDetails: Record<string, Details> = {};
/**
 * As the API (lot 7, 07/12/2026): the letter that came back from the address of a case, until the address is confirmed or
 * changed. Empty in the simulation: no letter of the mockup came back.
 */
export const addressChecks = new Map<string, NonNullable<CaseDetail['addressCheck']>>();
const detailsOf = (item: Stored): Details =>
  changedDetails[item.id] ?? {
    siret: /^SIRET /u.test(item.identifier) ? item.identifier.replace(/\D/gu, '') : '',
    address: '12 rue des Artisans',
    postalCode: '69007',
    city: 'Lyon',
    contactName: 'Julien Ferrand',
    contactTitle: 'gérant',
  };
const correctableOf = (item: Stored, session: Session): CaseDetail['correctable'] =>
  handles(session) && canActOnCase(session, ownership(item))
    ? {
        name: item.name,
        kind: item.identifier === 'Particulier' ? 'INDIVIDUAL' : 'COMPANY',
        hasSiren: item.identifier !== 'Particulier',
        details: detailsOf(item),
      }
    : null;
/** As the API: the SIRET the case knows, for the card « Entreprise » (06/12/2026). */
const registerOf = (item: Stored): CaseDetail['register'] => {
  const siret = detailsOf(item).siret;
  return item.identifier !== 'Particulier' && /^\d{14}$/u.test(siret) ? { kind: 'COMPANY', siret } : null;
};
/** As the API in Rédaction (question 342): the SIRET of the case, for the line « Répertoire Sirene ». */
export const registerOfCase = (caseId: string): CaseDetail['register'] => {
  const item = cases.find((candidate) => candidate.id === caseId);
  return item ? registerOf(item) : null;
};
/** Company behind a case of the mockup, or of one opened here. */
/** The SIRET of a case as the API gives it: null for a person. */
export const siretOfCase = (item: { identifier: string } | undefined) =>
  item && /^SIRET \d/u.test(item.identifier) ? item.identifier.replace(/\D/gu, '') : null;
const sirenOf = (item: Stored) => item.identifier.replace(/\D/gu, '').slice(0, 9);

/** As the API: a case by its identifier, or by the SIRET of its company, with its reference when there are several. */
const named = (key: unknown, session: Session) => {
  const [, siret, reference] = CASE_KEY.exec(String(key)) ?? [];
  if (!siret) return find(key);
  const all = cases.filter((item) => detailsOf(item).siret === siret && (!reference || item.reference === reference));
  // A case of someone else by its SIRET: found, so that the page says « Accès refusé » as the API does (20/12/2026).
  return all.find((item) => canReadCase(session, ownership(item))) ?? all[0];
};
const pathOf = (item: Stored, session: Session) => {
  const siret = registerOf(item)?.siret;
  if (!siret) return item.id;
  const several = cases.filter((other) => detailsOf(other).siret === siret && canReadCase(session, ownership(other))).length > 1;
  return several ? `${siret}-${item.reference}` : siret;
};

function detailOf(item: Stored, session: Session): CaseDetail {
  const typed = opened[item.id];
  if (typed) return openedDetail(item, typed, session);
  const isDemo = item.id === 'demo';
  const interest = isDemo ? 136600 : Math.round(item.amount * 0.02);
  const fees = item.identifier === 'Particulier' ? 0 : isDemo ? 12000 : 4000;
  const changes = extra[item.id] ?? { history: [], exchanges: [] };
  return {
    ...toItem(item, session),
    path: pathOf(item, session),
    disputeHeld: item.status === 'DISPUTE',
    creditorRef: isDemo ? 'CLI-08812' : `CLI-${item.reference.slice(-4)}`,
    isIndividual: item.identifier === 'Particulier',
    correctable: correctableOf(item, session),
    addressCheck: addressChecks.get(item.id) ?? null,
    register: registerOf(item),
    principal: item.amount,
    interest,
    fees,
    remindersSent: 2,
    remindersTotal: 4,
    risk: item.identifier === 'Particulier' ? null : { level: 'HIGH', label: 'Élevé', reason: '2 promesses non tenues' },
    contacts: contactsShown(item, [
      { id: 'p1', kind: 'PHONE', value: '04 72 18 45 90', verified: true, label: 'Standard', primary: true, source: 'CREDITOR' },
      { id: 'p2', kind: 'PHONE', value: '06 12 48 77 03', verified: false, label: 'Mobile', primary: false, source: 'CALL' },
      ...emailContacts(item),
    ]),
    // Marked as wrong by the application after Resend (question 224): the address and the note of the mockup; then those
    // Hunter.io had set aside.
    invalidEmails: [
      ...(isDemo ? [{ id: 'e0', value: 'j.ferrand@batiplus.fr', note: 'rebond Resend le 12/11', cause: 'BOUNCE' as const }] : []),
      ...checkedAside(item),
    ],
    mainContact: {
      name: detailsOf(item).contactName || 'Aucun interlocuteur',
      title: detailsOf(item).contactTitle,
      phone: '04 72 18 45 90',
      email: contactsOf(item.id)[0] ?? '',
      address: `${detailsOf(item).address}, ${detailsOf(item).postalCode} ${detailsOf(item).city}`,
    },
    aiSummary: {
      events: 23,
      updated: 'il y a 2 min',
      lines: [
        { k: 'Situation', v: '48 200 € dus à Matériaux Delta sur 3 factures, la plus ancienne en retard de 68 jours.' },
        { k: 'Promesses', v: '2 promesses depuis septembre : celle du 15/10 n’a pas été tenue ; la dernière (18 600 € au plus tard le 28/11) est en cours.' },
        { k: 'Dernier contact', v: 'Appel du 21/11 avec Julien Ferrand (gérant), confirmé par e-mail le même jour.' },
        { k: 'Blocage', v: 'Trésorerie tendue après un retard de chantier. Demande d’échéancier en 4 mensualités pour le solde de 29 600 €.' },
        { k: 'Suggestion', v: 'Vérifier le virement le 29/11, puis soumettre l’échéancier 4 × 7 400 € à Matériaux Delta.' },
      ],
    },
    // The demo: a payment of 2 500 € went to the interest (1 366 €), then to the oldest invoice (1 134 €).
    ...invoicesOf(
      item.id,
      isDemo
        ? [
            {
              number: 'F-2026-0712',
              issued: '2026-08-15',
              due: '2026-09-14',
              principal: 1973400,
              interest: 190000,
              fees: 4000,
              paid: 250000,
              state: 'PROMISE',
            },
            { number: 'F-2026-0745', issued: '2026-08-28', due: '2026-09-27', principal: 1640000, interest: 52000, fees: 4000, paid: 0, state: 'IN_PROGRESS' },
            {
              number: 'F-2026-0790',
              issued: '2026-09-10',
              due: '2026-10-10',
              principal: 1320000,
              interest: 31200,
              fees: 4000,
              paid: 0,
              state: 'DUPLICATE_REQUEST',
            },
          ]
        : [
            {
              number: `F-${item.reference.slice(4)}`,
              issued: '2026-08-15',
              due: '2026-09-14',
              principal: item.amount,
              interest,
              fees,
              paid: 0,
              state: item.status === 'SETTLED' ? 'SETTLED' : item.status === 'PLAN' ? 'PLAN' : item.status === 'PROMISE' ? 'PROMISE' : 'TO_PROCESS',
            },
          ],
    ),
    history: [
      ...changes.history,
      // The debtor signed in to the payment space (question 349): once a day at most, for the team only.
      {
        id: 'h0',
        topic: 'CASE',
        title: 'Espace consulté le 20/11/2026 à 09:42',
        detail: 'Le débiteur s’est connecté à l’espace de paiement avec son code d’accès.',
        date: '20 nov. 2026',
        actor: 'débiteur',
        onBehalfOf: null,
        tone: 'info',
      },
      {
        id: 'h1',
        topic: 'CALLS',
        title: 'Appel sans réponse',
        detail: 'Message laissé à J. Ferrand, rappel demandé.',
        date: '19 nov. 2026',
        actor: 'Camille Laurent',
        onBehalfOf: null,
        tone: 'danger',
      },
      {
        id: 'h2',
        topic: 'REMINDERS',
        title: 'Relance n°2 envoyée par e-mail',
        detail: 'Modèle « Relance ferme » · distribué le 13 nov.',
        date: '12 nov. 2026',
        actor: 'automatique',
        onBehalfOf: null,
        tone: 'info',
      },
      {
        id: 'h3',
        topic: 'CALLS',
        title: 'Promesse de paiement non tenue',
        detail: 'Paiement de 18 600 € annoncé pour le 31 oct.',
        date: '3 nov. 2026',
        actor: 'Camille Laurent',
        onBehalfOf: null,
        tone: 'warning',
      },
      {
        id: 'h4',
        topic: 'REMINDERS',
        title: 'Relance n°1 envoyée par e-mail',
        detail: 'Modèle « Rappel amiable »',
        date: '21 sept. 2026',
        actor: 'automatique',
        onBehalfOf: null,
        tone: 'info',
      },
      {
        id: 'h5',
        topic: 'CASE',
        title: 'Dossier ouvert',
        detail: 'Créé automatiquement depuis la comptabilité',
        date: '15 sept. 2026',
        actor: '',
        onBehalfOf: null,
        tone: 'neutral',
      },
    ],
    exchanges: [
      ...shownImports(session, item.id, changes.exchanges),
      {
        id: 'x1',
        channel: 'EMAIL_IN',
        title: 'Julien Ferrand demande un échéancier',
        text: 'Confirme 18 600 € au 28/11 et propose d’étaler le solde de 29 600 € en quatre fois.',
        when: '21/11 09:42',
        delivery: null,
        acknowledgmentId: null,
        verified: true,
        author: 'Julien Ferrand',
        thread: { kind: 'EMAIL', id: 'm1' },
      },
      // A message of the team from its mailbox, and an SMS received (10/12/2026).
      {
        id: 'x9',
        channel: 'EMAIL_OUT',
        title: 'Relance – factures F-2026-0712, 0745, 0790',
        text: 'Bonjour Monsieur Ferrand, sauf erreur de notre part, les factures ci-dessous restent impayées à ce jour.',
        when: '18/11 11:05',
        delivery: 'SENT',
        acknowledgmentId: null,
        verified: true,
        author: 'Camille Laurent',
        thread: { kind: 'EMAIL', id: 'm1' },
      },
      {
        id: 'x10',
        channel: 'SMS_IN',
        title: 'SMS du débiteur',
        text: 'Bien reçu, je vous rappelle demain matin.',
        when: '06/10 08:12',
        delivery: null,
        acknowledgmentId: null,
        verified: true,
        author: null,
        thread: null,
      },
      {
        id: 'x2',
        channel: 'CALL',
        title: 'Appel sortant · 4 min 32',
        text: 'Promesse de paiement de 18 600 € pour le 28/11, demande d’échéancier pour le solde.',
        when: '21/11 09:00',
        delivery: null,
        acknowledgmentId: null,
        verified: true,
        // Its recording is kept: « Écouter » for the Director, the manager and the delegated Developer, as the API (questions
        // 385 and 410).
        ...(handles(session) ? { recording: true, transcript: true } : {}),
      },
      {
        id: 'x3',
        channel: 'PORTAL_IN',
        title: 'Message de l’espace paiement',
        text: 'Vous trouverez ci-joint notre justificatif de virement.',
        when: '20/11 17:20',
        delivery: null,
        acknowledgmentId: null,
        verified: false,
      },
      {
        id: 'x4',
        channel: 'REGISTERED_LETTER',
        provider: 'MYSENDINGBOX',
        title: 'Premier courrier recommandé',
        text: 'Distribué le 16/09 à Lyon.',
        when: '15/09 10:00',
        delivery: 'ACKNOWLEDGED',
        acknowledgmentId: 'ar-0142',
        verified: true,
      },
      {
        id: 'x5',
        channel: 'EMAIL_OUT',
        provider: 'RESEND',
        title: 'Relance n°2 – relance ferme',
        text: 'Ouverte le 13/11 à 08:15.',
        when: '12/11 09:00',
        delivery: 'DELIVERED',
        acknowledgmentId: null,
        verified: true,
      },
      {
        id: 'x7',
        channel: 'EMAIL_OUT',
        provider: 'RESEND',
        title: 'Relance n°2 par e-mail',
        text: 'Niveau 2 · adresse rejetée le 12/11',
        when: '12/11 09:00',
        delivery: 'UNDELIVERED',
        acknowledgmentId: null,
        verified: true,
      },
      // A registered letter, as MySendingBox and La Poste follow it (06/12/2026; a made-up number).
      {
        id: 'x8',
        channel: 'REGISTERED_LETTER',
        provider: 'MYSENDINGBOX',
        title: 'Courrier recommandé · relance ferme',
        text: 'N° 1A01234567890 · avisé le 14/11, en instance au bureau de poste',
        when: '12/11 10:30',
        delivery: 'SENT',
        acknowledgmentId: null,
        verified: true,
      },
      {
        id: 'x6',
        channel: 'SMS_OUT',
        provider: 'SMSPARTNER',
        title: 'Relance SMS avec lien de l’espace paiement',
        text: 'Distribué. Aucun clic sur le lien.',
        when: '05/10 10:00',
        delivery: 'DELIVERED',
        acknowledgmentId: null,
        verified: true,
      },
    ],
    payments:
      payments[item.id] ??
      (isDemo
        ? (payments.demo = [
            {
              id: 'pay1',
              method: 'CHEQUE',
              amount: 250000,
              status: 'DEPOSITED',
              receivedOn: '2026-11-10',
              depositedOn: '2026-11-12',
              chequeNumber: '4581207',
              bank: 'Banque de démonstration',
              label: null,
              collectedBy: 'FIRM',
              receiptId: null,
              allocation: { interest: 136600, principal: 113400, fees: 0 },
              version: 1,
            },
          ])
        : []),
    proofs: isDemo
      ? [
          {
            id: 'd2',
            kind: 'COPY',
            title: 'Courrier recommandé · relance ferme',
            provider: 'MYSENDINGBOX',
            date: '2026-11-12',
            tracking: '1A01234567890',
            fileKind: 'PDF',
            size: '96 Ko',
          },
          {
            id: 'ar-0142',
            kind: 'ACKNOWLEDGMENT',
            title: 'Courrier recommandé · relance amiable',
            provider: 'MYSENDINGBOX',
            date: '2026-09-18',
            tracking: null,
            fileKind: 'PDF',
            size: '41 Ko',
          },
          {
            id: 'depot-0142',
            kind: 'FILING',
            title: 'Courrier recommandé · relance amiable',
            provider: 'MYSENDINGBOX',
            date: '2026-09-15',
            tracking: null,
            fileKind: 'PDF',
            size: '38 Ko',
          },
        ]
      : [],
    // As « Documents » lists them, files dropped there included (13/12/2026).
    documentCount: documentCountOf(item.id),
    mandate: {
      sector: 'Négoce de matériaux BTP',
      terms: [
        { label: 'Honoraires', value: '8 % HT du recouvré' },
        { label: 'Échéancier sans accord', value: '≤ 6 mois' },
        { label: 'Remise autorisée', value: '≤ 5 %' },
        { label: 'Contentieux', value: 'Sur accord écrit' },
      ],
    },
    otherClaims: isDemo ? [{ creditor: 'Énergies Rhône', invoices: 1, amount: 324000 }] : [],
    scenarioName: SCENARIO_LABELS.BUSINESS,
    scenario: [
      { label: 'Rappel amiable (e-mail)', when: 'J+7 · envoyé', state: 'DONE' },
      { label: 'Relance ferme (e-mail)', when: 'J+30 · envoyé', state: 'DONE' },
      { label: 'Relance téléphonique + courrier', when: 'J+60 · à faire', state: 'NEXT' },
      { label: 'Mise en demeure (LRAR)', when: 'J+75', state: 'TODO' },
    ],
    firstLetter: FIRST_LETTER,
    contactLimit: null,
    insolvency: insolvencyOf(item, session),
    bodacc: bodaccOfItem(item, session),
    company: debtorCompanyDemo(item.id, sirenOf(item)),
    creditorAccounts: creditorFacts.accountsOf(item.creditorId),
    creditorContact: creditorFacts.contactOf(item.creditorId),
    creditorRequests: requestsOf(item.id),
    creditorRequestAi: assistant.creditorRequests,
    noteAi: assistant.notes,
  };
}

type Info = { request: Request; params: Record<string, unknown> };
/** Every change on a case goes through here: the API refuses what the role cannot do. */
const acting = (resolve: (item: Stored, session: Session, info: Info) => Response | Promise<Response>) =>
  guarded<Info>(readsCases, (info, session) => {
    const item = find(info.params.id);
    if (!item || !canReadCase(session, ownership(item))) return notFound();
    return canActOnCase(session, ownership(item)) ? resolve(item, session, info) : forbidden();
  });
/** As the API: « Bâtiplus SAS » and « BATIPLUS » are the same name. */
const plainName = (name: string) =>
  normalize(name)
    .replaceAll('.', '')
    .replaceAll('&', ' et ')
    .replace(/\b(?:sasu?|sarl|eurl|sa|snc|scs|sca|sci|scop|selarl|selas|ei|eirl|gie|ste|societe)\b/gu, '')
    .replace(/[^a-z0-9]/gu, '');
const administers = (session: Session) => directs(session.role) || hasDelegation(session, 'ADMINISTRATIVE');
const bulk = (title: string, apply: (item: Stored, body: { officerId?: string; reason?: string }) => void, managerOnly = false) =>
  guarded<Info>(
    (session) => readsCases(session) && (!managerOnly || administers(session)),
    async ({ request }, session) => {
      const body = (await request.json()) as { ids: string[]; officerId?: string; reason?: string };
      const items = body.ids.map(find);
      // Only an active account whose role handles cases may receive one.
      if (managerOnly && !mayHoldCases(body.officerId ?? '')) return HttpResponse.json({ code: 'INVALID_OFFICER' }, { status: 422 });
      // Assigning is a right of the Director, whose delegate acts on their behalf.
      if (items.some((item) => !item || !(managerOnly ? canReadCase(session, ownership(item)) : canActOnCase(session, ownership(item))))) return forbidden();
      const onBehalfOf = managerOnly && !directs(session.role) ? session.directorName : forDirector(session);
      for (const item of items)
        if (item) {
          apply(item, body);
          log(item.id, session, title, body.reason ?? '', 'info', onBehalfOf);
        }
      return done();
    },
  );

/** The debtor a whole phone number belongs to (26/12/2026), as the API: however it is written; one set aside as invalid is not in its page. */
export const calledAt = (session: Session, item: Stored, query: string): boolean => {
  const phone = /^\s*(?:\+|\(?0)/u.test(query) ? phoneE164(query) : null;
  return phone !== null && detailOf(item, session).contacts.some((entry) => entry.kind === 'PHONE' && phoneE164(entry.value) === phone);
};
/** The cases a search finds, as each role reads them: the list and its export. */
const found = (session: Session, params: URLSearchParams, query: string) => {
  const q = normalize(query.trim());
  const visible = readable(session).filter((item) => params.get('creditor') === 'all' || item.creditorId === params.get('creditor'));
  const status = params.get('status') as CaseFilter;
  const age = AGE[params.get('age') ?? ''];
  const list = visible.filter(
    (item) =>
      (status === 'all' || (status === 'unassigned' ? item.officerId === null : groupOf(item) === status)) &&
      (params.get('officer') === 'all' || item.officerId === params.get('officer')) &&
      (!age || (item.daysLate !== null && item.daysLate >= age[0] && item.daysLate <= age[1])) &&
      // « Score BODACC » (17/12/2026), as the API: a level, or the debtors without a score.
      (!params.get('score') ||
        (params.get('score') === 'NONE' ? bodaccOfItem(item, session).level === null : bodaccOfItem(item, session).level === params.get('score'))) &&
      // « Fiche » (23/12/2026), as the API: whatever is missing, or one thing.
      (!params.get('missing') || (params.get('missing') === 'ANY' ? gapsOf(item).length > 0 : gapsOf(item).includes(params.get('missing') as CaseGap))) &&
      (!q ||
        q.split(/\s+/u).every((word) => normalize(`${item.name} ${item.reference} ${item.identifier} ${item.creditor}`).includes(word)) ||
        (q.replace(/\s/g, '').length >= 3 && normalize(item.identifier).replace(/\s/g, '').includes(q.replace(/\s/g, ''))) ||
        calledAt(session, item, query)),
  );
  return { visible, list };
};

/**
 * « Échanges » of Débiteurs (10/12/2026): the letters, e-mails and SMS of the cases read, as their pages show them;
 * those of the demonstration case, and what was sent from the others.
 */
const LISTED = new Set(['LETTER', 'REGISTERED_LETTER', 'EMAIL_IN', 'EMAIL_OUT', 'SMS_IN', 'SMS_OUT']);
const exchangesFound = (session: Session, params: URLSearchParams, query: string, withState = true): CaseExchangeItem[] => {
  const q = normalize(query.trim()).replace(/\s/gu, '');
  const channel = params.get('channel') ?? 'all';
  const direction = params.get('direction') ?? 'all';
  const state = caseExchangesQuery.shape.state.parse(params.get('state') ?? undefined);
  const creditor = params.get('creditor') ?? 'all';
  return readable(session)
    .filter((item) => creditor === 'all' || item.creditorId === creditor)
    .flatMap((item) => {
      const named = !q || normalize(`${item.name} ${item.reference}`).replace(/\s/gu, '').includes(q);
      const lines = item.id === 'demo' ? detailOf(item, session).exchanges : shownImports(session, item.id, extra[item.id]?.exchanges ?? []);
      return lines
        .filter((line) => LISTED.has(line.channel))
        .map((line) => ({
          ...line,
          author: line.author ?? (line.channel.endsWith('_IN') ? null : 'automatique'),
          thread: line.thread ?? null,
          id: `${item.id}-${line.id}`,
          caseId: item.id,
          reference: item.reference,
          siret: siretOfCase(item),
          debtor: item.name,
          isIndividual: item.identifier === 'Particulier',
          creditor: item.creditor,
          date: /^\d{2}\/\d{2}/u.test(line.when) ? `${line.when.slice(0, 5)}/2026` : line.when,
          tracking: /N° (\w+)/u.exec(line.text)?.[1] ?? null,
        }))
        .filter(
          (line) =>
            (channel === 'all' || exchangeKindOf(line.channel) === channel || (channel === 'POSTAL' && line.channel.includes('LETTER'))) &&
            (direction === 'all' || line.channel.endsWith(`_${direction}`) || (direction === 'OUT' && line.channel.includes('LETTER'))) &&
            (!withState || deliveryMatches(state, line.delivery)) &&
            (named || normalize(line.tracking ?? '').includes(q)),
        );
    });
};

/** A case as « Commentaires » reads it (17/12/2026): null when the session does not read it. */
export const commentedCase = (id: unknown, session: Session): CommentedCase | null => {
  const item = find(id);
  if (!item || !canReadCase(session, ownership(item))) return null;
  return {
    id: item.id,
    canAct: canActOnCase(session, ownership(item)),
    invoices: detailOf(item, session).invoices.map((invoice) => invoice.number),
    note: (title, detail) => log(item.id, session, title, detail),
  };
};

const frenchDay = (on: string) => new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'Europe/Paris' }).format(new Date(`${on}T12:00:00Z`));
const notesOf = (lines: NoteLine[], session: Session) => {
  const plan: NotePlan = { notes: [], already: 0, problems: [] };
  for (const { line, invoice, on, text } of lines) {
    const item = readable(session).find((row) => detailOf(row, session).invoices.some((entry) => invoiceKey(entry.number) === invoiceKey(invoice)));
    if (!item) plan.problems.push({ line, invoice, reason: 'INVOICE_UNKNOWN' });
    else if (!isDay(on)) plan.problems.push({ line, invoice, reason: 'DAY_INVALID' });
    else if (!text) plan.problems.push({ line, invoice, reason: 'TEXT_MISSING' });
    else if (extra[item.id]?.history.some((entry) => entry.detail === text && entry.date === frenchDay(on))) plan.already += 1;
    else plan.notes.push({ line, caseId: item.id, debtor: item.name, creditor: item.creditor, invoice, on, text });
  }
  return plan;
};

export const caseHandlers = [
  ...caseCommentHandlers(commentedCase),
  http.post(
    '/api/cases/exchanges',
    guarded<Info>(readsCases, async ({ request }, session) => {
      const params = new URL(request.url).searchParams;
      const { query } = (await request.json()) as { query: string };
      const items = exchangesFound(session, params, query);
      const size = Number(params.get('size') ?? 25);
      const page = Number(params.get('page') ?? 1);
      // Each state counted, whatever the filter « Statut » (13/12/2026).
      const counts = Object.fromEntries(deliveryStatus.options.map((state) => [state, 0])) as CaseExchangeList['counts'];
      for (const line of exchangesFound(session, params, query, false)) if (line.delivery) counts[line.delivery] += 1;
      return HttpResponse.json({ items: items.slice((page - 1) * size, page * size), total: items.length, limited: false, counts });
    }),
  ),
  http.post(
    '/api/cases/exchanges/export',
    guarded<Info>(readsCases, async ({ request }, session) => {
      const { query } = (await request.json()) as { query: string };
      const params = new URL(request.url).searchParams;
      const items = exchangesFound(session, params, query);
      audit(session, `Export des échanges des débiteurs : ${items.length} échanges`);
      const letters = ['POSTAL', 'LETTER', 'REGISTERED_LETTER'].includes(params.get('channel') ?? '');
      return exportResponse(caseExchangesBlocks(items), letters ? 'courriers' : 'echanges', request);
    }),
  ),
  http.post(
    '/api/cases/export',
    guarded<Info>(readsCases, async ({ request }, session) => {
      const { query } = (await request.json()) as { query: string };
      const { list } = found(session, new URL(request.url).searchParams, query);
      audit(session, `Export des débiteurs : ${list.length} dossiers`);
      return exportResponse(casesBlocks(list.map((item) => toItem(item, session))), 'debiteurs', request);
    }),
  ),
  http.post(
    '/api/cases/search',
    guarded<Info>(readsCases, async ({ request }, session) => {
      const params = new URL(request.url).searchParams;
      const { query } = (await request.json()) as { query: string };
      const q = normalize(query.trim());
      const status = params.get('status') as CaseFilter;
      const age = AGE[params.get('age') ?? ''];
      const { visible, list } = found(session, params, query);
      const whole = session.role !== 'CLAIMS_OFFICER' && params.get('creditor') === 'all';
      const count = (group: CaseFilter) =>
        group === 'all'
          ? visible.length
          : group === 'unassigned'
            ? visible.filter((item) => item.officerId === null).length
            : visible.filter((item) => groupOf(item) === group).length;
      const counts = Object.fromEntries(
        (Object.keys(FIRM) as CaseFilter[]).map((group) => [group, whole && group !== 'unassigned' ? FIRM[group] : count(group)]),
      );
      if (session.role !== 'COLLECTION_MANAGER') counts.unassigned = 0;
      const filtered = !!q || params.get('officer') !== 'all' || !!age || !!params.get('missing');
      return HttpResponse.json({
        items: list.map((item) => toItem(item, session)),
        total: filtered ? list.length : counts[status],
        counts,
        stats: whole
          ? {
              outstanding: 128456000,
              invoices: 1942,
              overdue: 86,
              overdueAmount: 41230000,
              promises: 7,
              promisesToday: 2,
              recovered: 18642000,
              targetRatio: 107,
            }
          : {
              outstanding: visible.reduce((sum, item) => sum + item.amount, 0),
              invoices: visible.length * 2,
              overdue: count('overdue'),
              overdueAmount: visible.filter((item) => item.group === 'overdue').reduce((sum, item) => sum + item.amount, 0),
              promises: count('promise'),
              promisesToday: 1,
              recovered: 4120000,
              targetRatio: 82,
            },
      });
    }),
  ),
  http.post(
    '/api/cases/reminders/preview',
    guarded<Info>(readsCases, async ({ request }, session) => {
      const { ids } = (await request.json()) as { ids: string[] };
      const known = allOf(ids, session);
      if (known instanceof Response) return known;
      // As the API: the rules of the sending, but the cap of the debtor, only counted when a reminder leaves.
      return HttpResponse.json({
        items: known.map((item) => {
          const next = batchChoiceOf(item);
          return isTemplate(next) ? { id: item.id, template: next, reason: null } : { id: item.id, template: null, reason: next };
        }),
      });
    }),
  ),
  http.post(
    '/api/cases/reminders',
    // Then each one judged by itself: another template than the one confirmed never leaves.
    guarded<Info>(readsCases, async ({ request }, session) => {
      const { items } = (await request.json()) as { items: { id: string; template: BatchTemplate }[] };
      const known = allOf(
        items.map((item) => item.id),
        session,
      );
      if (known instanceof Response) return known;
      const refusals = new Map<string, SendingRefusal>();
      let queued = 0;
      // As the API: the debtors taken in the same order by everyone, the cap of each one held across the batch.
      for (const item of known.toSorted((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))) {
        const next = batchChoiceOf(item);
        const reason = !isTemplate(next)
          ? next
          : next !== items.find((asked) => asked.id === item.id)?.template
            ? 'LEVEL_CHANGED'
            : emailsCapped(item.name)
              ? 'CONTACT_CAP'
              : null;
        if (reason) {
          refusals.set(item.id, reason);
          continue;
        }
        countEmail(item.name);
        const level = next === 'FIRM' ? 2 : 1;
        reminded.set(item.id, { level, at: Date.now() });
        remindedCases.add(item.id);
        queued += 1;
        log(item.id, session, 'Relance envoyée', `E-mail · niveau ${level}`);
      }
      // The cases left out in the order they were asked.
      const outcome: SendingOutcome = {
        queued,
        skipped: known.flatMap((item) => {
          const reason = refusals.get(item.id);
          return reason ? [{ id: item.id, reason }] : [];
        }),
      };
      return HttpResponse.json(outcome);
    }),
  ),
  http.post(
    '/api/cases/litigation',
    bulk('Passage en contentieux demandé', (item) => {
      item.status = 'LITIGATION';
      item.statusLabel = 'Contentieux';
    }),
  ),
  // Notes from a file (30/12/2026), as the API: the case by its invoice, each note on its day.
  http.post(
    '/api/cases/notes/preview',
    guarded<Info>(
      (session) => directs(session.role),
      async ({ request }, session) => HttpResponse.json(notesOf(((await request.json()) as { lines: NoteLine[] }).lines, session)),
    ),
  ),
  http.post(
    '/api/cases/notes/import',
    guarded<Info>(
      (session) => directs(session.role),
      async ({ request }, session) => {
        const { lines, expected } = (await request.json()) as { lines: NoteLine[]; expected: number };
        const { notes } = notesOf(lines, session);
        if (notes.length !== expected) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
        for (const { caseId, text, on } of notes) {
          log(caseId, session, CASE_NOTE_TITLES.creditor, text);
          extra[caseId]!.history[0]!.date = frenchDay(on);
        }
        return HttpResponse.json({ imported: notes.length });
      },
    ),
  ),
  http.post(
    '/api/cases/assign',
    bulk(
      'Dossier attribué',
      (item, body) => {
        item.officerId = body.officerId ?? null;
      },
      true,
    ),
  ),
  http.get(
    '/api/cases/choices',
    guarded(opens, (_info, session) =>
      HttpResponse.json({
        creditors: creditorFacts.list(),
        officers: Object.entries(OFFICERS)
          .filter(([id]) => id !== session.userId)
          .map(([id, officer]) => ({ id, name: officer.name })),
        mayAssign: administers(session),
      }),
    ),
  ),
  http.post(
    '/api/cases/check',
    guarded<Info>(opens, async ({ request }, session) => {
      const { creditorId, number } = (await request.json()) as { creditorId: string; number: string };
      if (!creditorFacts.list().some((item) => item.id === creditorId)) return notFound();
      const siren = sirenOfNumber(number);
      const same = /^\d{9}$/u.test(siren) ? readable(session).filter((item) => sirenOf(item) === siren && item.status !== 'SETTLED') : [];
      const open = same.find((item) => item.creditorId === creditorId);
      const mandate = creditorFacts.mandateOf(creditorId);
      const [first] = same;
      return HttpResponse.json({
        mandate,
        known: first ? { name: first.name, kind: 'COMPANY' } : null,
        startsOn: mandate ? null : creditorFacts.nextOf(creditorId),
        open: open
          ? {
              id: open.id,
              reference: open.reference,
              name: open.name,
              version: opened[open.id]?.version ?? 1,
              officer: open.officerId ? (OFFICERS[open.officerId]?.name ?? null) : null,
              canAct: canActOnCase(session, ownership(open)),
            }
          : null,
        others: same
          .filter((item) => item.creditorId !== creditorId)
          .map((item) => ({ creditor: item.creditor, invoices: Number.parseInt(item.invoicesLabel, 10) || 1 })),
      });
    }),
  ),
  http.post(
    '/api/cases',
    guarded<Info>(opens, async ({ request }, session) => {
      const body = (await request.json()) as NewCase;
      const creditor = creditorFacts.list().find((item) => item.id === body.creditorId);
      if (!creditor) return notFound();
      const mandate = creditorFacts.mandateOf(body.creditorId);
      if (!mandate) return HttpResponse.json({ code: 'NO_MANDATE' }, { status: 409 });
      if (mandate.id !== body.mandateId) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      const siren = sirenOfNumber(body.number);
      const known = body.kind !== 'INDIVIDUAL' ? cases.find((item) => sirenOf(item) === siren) : undefined;
      if (known && (body.kind !== 'COMPANY' || plainName(known.name) !== plainName(body.name)))
        return HttpResponse.json({ code: 'DEBTOR_MISMATCH' }, { status: 409 });
      if (body.kind !== 'INDIVIDUAL' && cases.some((item) => item.creditorId === body.creditorId && sirenOf(item) === siren && item.status !== 'SETTLED'))
        return HttpResponse.json({ code: 'CASE_EXISTS' }, { status: 409 });
      const rank = Object.keys(opened).length + 1;
      const id = `new${rank}`;
      const reference = `LGR-2026-${String(300 + rank).padStart(5, '0')}`;
      const late = Math.max(...body.invoices.map((invoice) => lateDays(invoice.dueOn)));
      const digits = body.number.replace(/\D/gu, '');
      cases = [
        ...cases,
        {
          id,
          reference,
          name: cases.find((item) => body.kind !== 'INDIVIDUAL' && sirenOf(item) === siren)?.name ?? body.name,
          identifier:
            body.kind === 'INDIVIDUAL'
              ? 'Particulier'
              : `${isValidSiret(body.number) ? 'SIRET' : 'SIREN'} ${digits.replace(/(\d{3})(\d{3})(\d{3})(\d{5})?/u, (_all, a: string, b: string, c: string, d?: string) => [a, b, c, d].filter(Boolean).join(' '))}`,
          creditorId: body.creditorId,
          creditor: creditor.name,
          invoicesLabel: labelOf(body.invoices.length),
          amount: left(body.invoices),
          daysLate: late > 0 ? late : null,
          group: 'all',
          status: 'NEW',
          statusLabel: 'Nouveau',
          nextAction: 'Envoyer le premier courrier',
          nextDate: '—',
          officerId: body.toMe ? session.userId : null,
        },
      ];
      opened[id] = { body, invoices: numbered(reference, body.creditorId, body.invoices), version: 1 };
      log(id, session, 'Dossier ouvert', labelOf(body.invoices.length));
      return HttpResponse.json({ id, reference });
    }),
  ),
  http.post(
    '/api/cases/:id/invoices',
    guarded<Info>(opens, async ({ params, request }, session) => {
      const item = find(params.id);
      if (!item || !canReadCase(session, ownership(item))) return notFound();
      if (!canActOnCase(session, ownership(item))) return forbidden();
      const { version, invoices } = (await request.json()) as { version: number; invoices: CaseInvoice[] };
      if (item.status === 'SETTLED') return HttpResponse.json({ code: 'CASE_CLOSED' }, { status: 409 });
      const typed = opened[item.id];
      if (version !== (typed?.version ?? 1)) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      if (typed)
        opened[item.id] = {
          ...typed,
          invoices: [...typed.invoices, ...numbered(item.reference, typed.body.creditorId, invoices, typed.invoices)],
          version: version + 1,
        };
      const count = (Number.parseInt(item.invoicesLabel, 10) || 0) + invoices.length;
      cases = cases.map((entry) => (entry.id === item.id ? { ...entry, amount: entry.amount + left(invoices), invoicesLabel: labelOf(count) } : entry));
      log(item.id, session, 'Factures ajoutées', labelOf(invoices.length));
      return done();
    }),
  ),
  http.get(
    '/api/cases/:id',
    guarded<Info>(readsCases, ({ params }, session) => {
      const item = named(params.id, session);
      if (!item) return notFound();
      // As the API: a case of someone else is refused, and told to exist to the team alone (question 141).
      if (!canReadCase(session, ownership(item))) return forbidden();
      noteRecentCase(session.userId, item.id);
      return HttpResponse.json(detailOf(item, session));
    }),
  ),
  http.put(
    '/api/cases/:id/debtor',
    guarded<Info>(readsCases, async ({ params, request }, session) => {
      // As the API: the Director, the manager and the delegated Developer alone, then the cases they read.
      if (!handles(session)) return forbidden();
      const item = find(params.id);
      if (!item || !canReadCase(session, ownership(item))) return notFound();
      if (!canActOnCase(session, ownership(item))) return forbidden();
      const body = (await request.json()) as { kind: string; name: string; seen: string };
      if (body.kind === 'INDIVIDUAL' && item.identifier !== 'Particulier') return HttpResponse.json({ code: 'INVALID', fields: ['kind'] }, { status: 422 });
      if (body.seen !== item.name) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      // As the API: in all the cases of the debtor, each one noting it.
      for (const other of cases.filter((candidate) => candidate.name === body.seen && candidate.identifier === item.identifier)) {
        other.name = body.name.trim();
        log(other.id, session, 'Débiteur corrigé', `Ancien nom : ${body.seen}`);
      }
      return done();
    }),
  ),
  http.put(
    '/api/cases/:id/debtor-details',
    guarded<Info>(readsCases, async ({ params, request }, session) => {
      // As the API: the Director, the manager and the delegated Developer alone, from a case they act on.
      if (!handles(session)) return forbidden();
      const item = find(params.id);
      if (!item || !canReadCase(session, ownership(item))) return notFound();
      if (!canActOnCase(session, ownership(item))) return forbidden();
      const parsed = debtorDetails.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID', fields: parsed.error.issues.map((issue) => String(issue.path[0])) }, { status: 422 });
      const siret = parsed.data.siret.replace(/\D/gu, '');
      // A SIRET of another company than the debtor's is refused.
      const siren = sirenOf(item);
      if (siret && siren && item.identifier !== 'SIRET à compléter' && !siret.startsWith(siren))
        return HttpResponse.json({ code: 'INVALID', fields: ['siret'] }, { status: 422 });
      // As the API: a new address is checked anew; the check of the old one is lifted.
      const before = detailsOf(item);
      if (before.address !== parsed.data.address.trim() || before.postalCode !== parsed.data.postalCode || before.city !== parsed.data.city.trim())
        addressChecks.delete(item.id);
      changedDetails[item.id] = {
        siret,
        address: parsed.data.address.trim(),
        postalCode: parsed.data.postalCode,
        city: parsed.data.city.trim(),
        contactName: parsed.data.contactName.trim(),
        contactTitle: parsed.data.contactTitle.trim(),
      };
      if (siret) item.identifier = `SIRET ${siretText(siret)}`;
      log(item.id, session, 'Coordonnées du débiteur modifiées', 'SIRET, adresse ou interlocuteur');
      return done();
    }),
  ),
  http.post(
    '/api/cases/:id/address/confirm',
    // As the API (lot 7): the Director, the manager and the delegated Developer, from a case they act on (questions 341 and
    // 410); the letter shown, or 409.
    acting(async (item, session, { request }) => {
      if (!handles(session)) return forbidden();
      const parsed = addressConfirmation.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID', fields: ['sending'] }, { status: 422 });
      if (addressChecks.get(item.id)?.sending !== parsed.data.sending) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      addressChecks.delete(item.id);
      log(item.id, session, 'Adresse confirmée', 'Après un courrier revenu : les courriers peuvent repartir');
      return done();
    }),
  ),
  http.post(
    '/api/cases/:id/notes',
    // As the API: whoever acts on the case; kept from the creditor unless it is written for it.
    acting(async (item, session, { request }) => {
      const parsed = caseNote.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID', fields: ['text'] }, { status: 422 });
      const { text, visibleToCreditor } = parsed.data;
      log(item.id, session, visibleToCreditor ? CASE_NOTE_TITLES.creditor : CASE_NOTE_TITLES.team, text);
      return done();
    }),
  ),
  // « Résumer la conversation avec l'IA » (29/12/2026): nothing leaves, a summary of the demonstration at once.
  http.post(
    '/api/cases/:id/notes/ai-draft',
    acting((item) => {
      if (closed(item)) return HttpResponse.json({ code: 'CASE_CLOSED' }, { status: 409 });
      if (!assistant.notes) return HttpResponse.json({ code: 'AI_OFF' }, { status: 409 });
      const id = crypto.randomUUID();
      noteDrafts.set(id, item.id);
      return HttpResponse.json({ id });
    }),
  ),
  http.get(
    '/api/cases/:id/notes/ai-draft/:askId',
    acting((item, _session, { params }) =>
      noteDrafts.get(String(params.askId)) === item.id
        ? HttpResponse.json({ waiting: false, last: { outcome: 'SUGGESTED', text: NOTE_SUMMARY } } satisfies ReturnType<
            (typeof creditorRequestSuggestion)['parse']
          >)
        : HttpResponse.json({ code: 'NOT_FOUND' }, { status: 404 }),
    ),
  ),
  http.put(
    '/api/cases/:id/invoices/:invoiceId/state',
    // As the API: whoever acts on the case; an invoice of this case only; one of the statuses it can be given.
    acting(async (item, session, { request, params }) => {
      const parsed = invoiceStateChange.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID', fields: parsed.error.issues.map((issue) => String(issue.path[0])) }, { status: 422 });
      const invoice = detailOf(item, session).invoices.find((entry) => entry.id === params.invoiceId);
      if (!invoice) return notFound();
      if (invoice.state === parsed.data.state) return done();
      const paid = invoice.figures.principal - invoice.amount;
      if (!invoiceStatesFor({ state: invoice.state, left: invoice.amount, paid }).includes(parsed.data.state))
        return HttpResponse.json({ code: 'NOT_AVAILABLE' }, { status: 409 });
      invoiceStates.set(invoice.id, parsed.data.state);
      owedStates.set(
        item.id,
        detailOf(item, session)
          .invoices.filter((entry) => entry.amount > 0)
          .map((entry) => entry.state),
      );
      log(
        item.id,
        session,
        'Statut de facture modifié',
        `${invoice.number} (${invoice.reference}) : ${INVOICE_STATE_LABELS[invoice.state]} → ${INVOICE_STATE_LABELS[parsed.data.state]}`,
      );
      return done();
    }),
  ),
  http.post(
    '/api/cases/:id/reminders',
    acting(async (item, session, { request }) => {
      const { channel, template, recipient, capOverride } = (await request.json()) as {
        channel: string;
        template: 'FRIENDLY' | 'FIRM' | 'FORMAL_NOTICE';
        recipient: string;
        capOverride?: string;
      };
      const refuse = (code: SendingRefusal) => HttpResponse.json({ code }, { status: 409 });
      if (channel === 'REGISTERED_LETTER') {
        // As the API (question 210): to the postal address of the case, the validated text of its template, no hours, no
        // override. Nothing leaves for a closed case, nor during a dispute, a litigation or a running plan (question 218).
        if (closed(item)) return refuse('CASE_CLOSED');
        const suspended = suspensionOf(item);
        if (suspended) return refuse(suspended);
        // The firm and the second letters quote the first one.
        const detail = detailOf(item, session);
        if (template !== 'FRIENDLY' && !detail.firstLetter) return refuse('NO_FIRST_LETTER');
        if (!detail.mainContact.address.trim()) return refuse('NO_ADDRESS');
        if (detail.addressCheck) return refuse('ADDRESS_TO_CHECK');
        // As the API: without a valid key of the service in the vault, nothing is asked of it (the values of the firm between
        // brackets are not simulated, as for an e-mail).
        if (!serviceReady('MYSENDINGBOX_API_KEY')) return refuse('SERVICE_NOT_READY');
        const letters = lettered.get(item.name) ?? 0;
        if (letters >= contactCap('letters')) return refuse('CONTACT_CAP');
        lettered.set(item.name, letters + 1);
        // Left at once: the first letter of a case that had none, and a formal notice that ends the grouped reminders.
        if (!detail.firstLetter) firstLetters.set(item.id, { reference: item.reference.replace(/^LGR-(\d{4})-0/u, 'LR-$1-'), date: TODAY });
        if (template === 'FORMAL_NOTICE') formalNotices.add(item.id);
        remindedCases.add(item.id);
        const names = { FRIENDLY: 'relance amiable', FIRM: 'relance ferme', FORMAL_NOTICE: 'mise en demeure' };
        log(item.id, session, 'Relance envoyée', `Courrier recommandé · ${names[template]}`);
        return done();
      }
      if (channel === 'SMS') {
        // As `remindBySms` of the API (07/12/2026): « Relance SMS J+21 » to a mobile of the case, the rules of an e-mail
        // reminder but the SIREN, the hours of SMS and the cap of SMS; never a formal notice.
        if (capOverride !== undefined && session.role !== 'COLLECTION_MANAGER' && !directs(session.role)) return forbidden();
        if (template === 'FORMAL_NOTICE') return refuse('NOT_AVAILABLE');
        if (closed(item)) return refuse('CASE_CLOSED');
        const suspended = suspensionOf(item);
        if (suspended) return refuse(suspended);
        if (!firstLetterOf(item)) return refuse('NO_FIRST_LETTER');
        const digits = (value: string) => value.replace(/[\s.]/gu, '');
        const phone = digits(recipient);
        const phones = detailOf(item, session)
          .contacts.filter((contact) => contact.kind === 'PHONE')
          .map((contact) => digits(contact.value));
        if (!/^(0[67]\d{8}|\+[1-9]\d{6,14})$/u.test(phone) || !phones.includes(phone)) return refuse('UNKNOWN_RECIPIENT');
        if (contactHours(relancesText).outsideHours('SMS', TODAY, SENT_AT)) return refuse('OUTSIDE_HOURS');
        const sent = texted.get(item.name) ?? 0;
        const over = sent >= contactCap('sms');
        if (over && capOverride === undefined) return refuse('CONTACT_CAP');
        texted.set(item.name, sent + 1);
        if (over) log(item.id, session, 'Dérogation au plafond de contacts', 'SMS · relance');
        log(item.id, session, 'Relance envoyée', 'SMS · Relance SMS J+21');
        return done();
      }
      const stopped = caseRefusal(item);
      if (stopped) return refuse(stopped);
      if (!emailsOf(item).includes(recipient.trim().toLowerCase())) return refuse('UNKNOWN_RECIPIENT');
      // The cap of the debtor, which the manager or the Director may override with a reason (question 214).
      if (capOverride !== undefined && session.role !== 'COLLECTION_MANAGER' && !directs(session.role)) return forbidden();
      if (capOverride !== undefined && capOverride.trim().length < 10) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const firm = firmRefusal();
      if (firm) return refuse(firm);
      const over = emailsCapped(item.name);
      if (over && capOverride === undefined) return refuse('CONTACT_CAP');
      countEmail(item.name);
      const level = { FRIENDLY: 1, FIRM: 2, FORMAL_NOTICE: 3 }[template];
      if (over) log(item.id, session, 'Dérogation au plafond de contacts', `E-mail · niveau ${level}`);
      reminded.set(item.id, { level: Math.max(level, reminded.get(item.id)?.level ?? 0), at: Date.now() });
      remindedCases.add(item.id);
      log(item.id, session, 'Relance envoyée', `E-mail · niveau ${level}`);
      return done();
    }),
  ),
  http.post(
    '/api/cases/:id/ai-summary',
    acting(() => done()),
  ),
  http.post(
    '/api/cases/:id/ai-summary/report',
    acting(() => done()),
  ),
  http.get(
    '/api/cases/:id/access-code',
    // As the API: read only once the case is closed (question 140).
    acting((item) =>
      HttpResponse.json({
        code: codes.get(item.id) ?? 'KXPM',
        version: codeVersions.get(item.id) ?? 1,
        closed: item.status === 'SETTLED' || item.status === 'LOST',
        identifier:
          item.identifier === 'Particulier'
            ? { kind: 'REFERENCE', value: item.reference }
            : sirenOf(item).length === 9
              ? { kind: 'SIREN', value: sirenOf(item) }
              : null,
        portalUrl: item.identifier === 'Particulier' || sirenOf(item).length === 9 ? 'https://paiement.legarec.fr/demo' : 'https://paiement.legarec.fr',
      }),
    ),
  ),
  http.post(
    '/api/cases/:id/access-code/regenerate',
    acting(async (item, session, { request }) => {
      if (item.status === 'SETTLED') return HttpResponse.json({ code: 'CASE_CLOSED' }, { status: 409 });
      const known = codeVersions.get(item.id) ?? 1;
      if (((await request.json()) as { version: number }).version !== known) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      codeVersions.set(item.id, known + 1);
      codes.set(item.id, codes.get(item.id) === 'BRTV' ? 'HDZN' : 'BRTV');
      log(item.id, session, 'Code d’accès régénéré', 'Ancien code inutilisable', 'warning');
      return done();
    }),
  ),
  http.post(
    '/api/cases/:id/portal-messages',
    acting(async (item, session, { request }) => {
      const { text } = (await request.json()) as { text: string };
      log(item.id, session, 'Réponse dans l’espace paiement', '');
      extra[item.id]?.exchanges.unshift({
        id: `out${Date.now()}`,
        channel: 'PORTAL_OUT',
        title: 'Réponse du cabinet',
        text,
        when: 'à l’instant',
        delivery: 'SENT',
        acknowledgmentId: null,
        verified: true,
      });
      return done();
    }),
  ),
  http.post(
    '/api/cases/:id/insolvency-lift',
    // As `app.lift_insolvency`: the manager, or the Director on a case of their own; every notice not lifted at once, as the
    // page showed them (the latest and how many), with a reason kept in the history.
    guarded<Info>(readsCases, async ({ request, params }, session) => {
      if (!opens(session)) return forbidden();
      const parsed = insolvencyLiftBody.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const item = find(String(params.id));
      if (!item || !canReadCase(session, ownership(item))) return notFound();
      if (!canActOnCase(session, ownership(item))) return forbidden();
      const pending = insolvencies.get(item.id) ?? [];
      if (closed(item) || pending[0]?.id !== parsed.data.notice || pending.length !== parsed.data.count)
        return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      insolvencies.delete(item.id);
      lifted.set(item.id, { by: session.userId, notices: pending });
      audit(session, `Suspension pour procédure collective levée : ${pending.length} avis du BODACC`);
      log(item.id, session, 'Suspension levée malgré la procédure collective', parsed.data.reason, 'warning');
      return done();
    }),
  ),
  http.post(
    '/api/cases/:id/insolvency-restore',
    // As `app.restore_insolvency` (17/12/2026): « Annuler » by whoever lifted, as many notices as the toast says.
    guarded<Info>(readsCases, async ({ request, params }, session) => {
      if (!opens(session)) return forbidden();
      const parsed = insolvencyRestoreBody.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const item = find(String(params.id));
      if (!item || !canReadCase(session, ownership(item))) return notFound();
      if (!canActOnCase(session, ownership(item))) return forbidden();
      const last = lifted.get(item.id);
      if (closed(item) || !last || last.by !== session.userId || last.notices.length !== parsed.data.count)
        return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      insolvencies.set(item.id, last.notices);
      lifted.delete(item.id);
      audit(session, `Suspension pour procédure collective rétablie : ${last.notices.length} avis du BODACC`);
      log(item.id, session, 'Suspension rétablie (procédure collective)', '', 'danger');
      return done();
    }),
  ),
  http.post(
    '/api/cases/:id/bodacc-refresh',
    // As the API (17/12/2026): whoever acts on the open case of a company; the simulated BODACC answers the same.
    guarded<Info>(readsCases, ({ params }, session) => {
      const item = find(String(params.id));
      if (!item || !canReadCase(session, ownership(item))) return notFound();
      if (!canActOnCase(session, ownership(item))) return forbidden();
      if (item.identifier === 'Particulier') return HttpResponse.json({ code: 'BODACC_NOT_APPLICABLE' }, { status: 409 });
      if (closed(item)) return HttpResponse.json({ code: 'CASE_CLOSED' }, { status: 409 });
      audit(session, 'Lecture du BODACC demandée pour le débiteur d’un dossier');
      return done();
    }),
  ),
  http.post(
    '/api/cases/:id/payment-links',
    // As `PaymentLinks.send` of the API, in the order of its rules.
    guarded<Info>(readsCases, async ({ request, params }, session) => {
      const parsed = paymentLinkBody.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const body = parsed.data;
      // The cap is overridden by the manager, or the Director on their cases (question 214): asked before anything.
      if (body.capOverride !== undefined && session.role !== 'COLLECTION_MANAGER' && !directs(session.role)) return forbidden();
      const item = find(String(params.id));
      if (!item || !canReadCase(session, ownership(item))) return notFound();
      if (!canActOnCase(session, ownership(item))) return forbidden();
      const refuse = (code: string) => HttpResponse.json({ code }, { status: 409 });
      if (closed(item)) return refuse('CASE_CLOSED');
      // Nothing asks for a payment during a collective procedure of the debtor, a dispute or a litigation; a plan stops
      // nothing here.
      if (insolvent(item)) return refuse('DEBTOR_INSOLVENT');
      if (disputed(item)) return refuse('CASE_DISPUTED');
      if (item.status === 'ON_HOLD') return refuse('CASE_ON_HOLD');
      // The debtor signs in with the code of the first letter: nothing before it has left (question 83).
      if (!firstLetterOf(item)) return refuse('NO_FIRST_LETTER');
      // The hours of Paramètres › Relances for this channel, at the simulated moment of every sending.
      if (contactHours(relancesText).outsideHours(body.channel, TODAY, SENT_AT)) return refuse('OUTSIDE_HOURS');
      if (body.channel === 'EMAIL') {
        if (!emailsOf(item).includes(body.recipient.trim().toLowerCase())) return refuse('UNKNOWN_RECIPIENT');
      } else {
        const digits = (value: string) => value.replace(/[\s.]/gu, '');
        const phone = digits(body.recipient);
        if (!/^(0[67]\d{8}|\+[1-9]\d{6,14})$/u.test(phone)) return HttpResponse.json({ code: 'INVALID', fields: ['recipient'] }, { status: 422 });
        const phones = detailOf(item, session)
          .contacts.filter((contact) => contact.kind === 'PHONE')
          .map((contact) => digits(contact.value));
        if (!phones.includes(phone)) return refuse('UNKNOWN_RECIPIENT');
      }
      // The cap of the debtor, with the reminders (question 241), which the manager or the Director may override.
      const counts = body.channel === 'EMAIL' ? emailed : texted;
      const sent = counts.get(item.name) ?? 0;
      const over = sent >= contactCap(body.channel === 'EMAIL' ? 'emails' : 'sms');
      if (over && body.capOverride === undefined) return refuse('CONTACT_CAP');
      counts.set(item.name, sent + 1);
      const channel = body.channel === 'EMAIL' ? 'E-mail' : 'SMS';
      if (over) log(item.id, session, 'Dérogation au plafond de contacts', `${channel} · lien de paiement`);
      log(item.id, session, 'Lien de paiement envoyé', channel);
      return done();
    }),
  ),
  http.post(
    '/api/cases/:id/creditor-requests',
    acting(async (item, session, { request }) => {
      const body = creditorRequestBody.parse(await request.json());
      // As the API: another number of accounts, or another main contact, than the confirmation said; without any account,
      // the main contact by e-mail (question 351), refused without one.
      const accounts = creditorFacts.accountsOf(item.creditorId);
      const contact = creditorFacts.contactOf(item.creditorId);
      if (closed(item)) return HttpResponse.json({ code: 'CASE_CLOSED' }, { status: 409 });
      if (accounts === 0 && body.accounts > 0) return HttpResponse.json({ code: 'NO_CREDITOR_ACCOUNT' }, { status: 409 });
      if (accounts === 0 && !contact) return HttpResponse.json({ code: 'NO_CREDITOR_CONTACT' }, { status: 409 });
      if (accounts !== body.accounts || (accounts === 0 && contact?.id !== body.contact)) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      const channel = accounts === 0 ? ('EMAIL' as const) : ('SPACE' as const);
      const asked = { id: crypto.randomUUID(), topic: body.topic, text: body.text, author: `${session.firstName} ${session.lastName}`, channel };
      creditorRequests.set(item.id, [
        { ...asked, askedOn: todayInParis(), state: 'OPEN', answer: null, cancelled: false },
        ...(creditorRequests.get(item.id) ?? []),
      ]);
      const topic = CREDITOR_REQUEST_TOPICS[body.topic];
      log(item.id, session, 'Demande au créancier', channel === 'EMAIL' ? `${topic} · par e-mail au contact principal du créancier` : topic, 'info');
      return done();
    }),
  ),
  // The tab « Contacts » (22/12/2026): what Société Contacts publishes for the company, read at once in the demonstration.
  http.get(
    '/api/cases/:id/contact-suggestions',
    acting((item, session) => {
      if (item.identifier === 'Particulier')
        return HttpResponse.json({ state: 'NOT_A_COMPANY', checkedAt: null, search: 'NONE', searchedAt: null, failure: null, emails: [], phones: [] });
      const known = detailOf(item, session).contacts.map((contact) => contact.value.replace(/\s/gu, '').toLowerCase());
      const fresh = (values: string[]) => values.filter((value) => !known.includes(value));
      return HttpResponse.json({
        state: 'READ',
        checkedAt: '2026-12-22T09:00:00.000Z',
        search: closed(item) ? 'NONE' : contactSearches.has(item.id) ? 'READ' : 'READY',
        searchedAt: contactSearches.has(item.id) ? '2026-12-22T09:00:00.000Z' : null,
        failure: null,
        emails: fresh(['paul.garnier@societe-exemple.example', 'contact@societe-exemple.example']),
        phones: fresh([...(contactSearches.has(item.id) ? ['0478000002'] : []), '0478000001']),
      });
    }),
  ),
  http.post(
    '/api/cases/:id/contact-suggestions',
    acting(() => HttpResponse.json({ code: 'CONTACTS_RECENT' }, { status: 409 })),
  ),
  // The search by SIRET (22/12/2026): found at once in the demonstration.
  http.post(
    '/api/cases/:id/contact-suggestions/search',
    acting((item) => {
      if (closed(item)) return HttpResponse.json({ code: 'CASE_CLOSED' }, { status: 409 });
      if (contactSearches.has(item.id)) return HttpResponse.json({ code: 'CONTACTS_RECENT' }, { status: 409 });
      contactSearches.add(item.id);
      return done();
    }),
  ),
  // « Rédiger avec l’IA » (22/12/2026): nothing leaves, a draft of the demonstration at once.
  http.post(
    '/api/cases/:id/creditor-requests/ai-draft',
    acting(async (item, _session, { request }) => {
      const body = creditorRequestAsk.safeParse(await request.json());
      if (!body.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      if (closed(item)) return HttpResponse.json({ code: 'CASE_CLOSED' }, { status: 409 });
      if (!assistant.creditorRequests) return HttpResponse.json({ code: 'AI_OFF' }, { status: 409 });
      const id = crypto.randomUUID();
      requestDrafts.set(id, { caseId: item.id, text: REQUEST_DRAFTS[body.data.topic] });
      return HttpResponse.json({ id });
    }),
  ),
  http.get(
    '/api/cases/:id/creditor-requests/ai-draft/:askId',
    acting(async (item, _session, { params }) => {
      const found = requestDrafts.get(String(params.askId));
      if (!found || found.caseId !== item.id) return HttpResponse.json({ code: 'NOT_FOUND' }, { status: 404 });
      return HttpResponse.json({ waiting: false, last: { outcome: 'SUGGESTED', text: found.text } } satisfies ReturnType<
        (typeof creditorRequestSuggestion)['parse']
      >);
    }),
  ),
  // « Lever la contestation » (question 305), as app.lift_dispute: a case in dispute only, back to « En relance ».
  http.post(
    '/api/cases/:id/dispute/lift',
    acting(async (item, session, { request }) => {
      const body = disputeLiftBody.parse(await request.json());
      if (closed(item)) return HttpResponse.json({ code: 'CASE_CLOSED' }, { status: 409 });
      if (item.status !== 'DISPUTE') return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      disputedByCall.delete(item.id);
      Object.assign(item, { status: 'REMINDER', statusLabel: 'En relance', group: 'reminder' });
      log(item.id, session, 'Contestation levée', body.reason, 'success');
      return done();
    }),
  ),
  // « Suspendre à la demande du créancier » and « Reprendre le recouvrement » (21/12/2026), as app.hold_case, app.resume_case.
  http.post(
    '/api/cases/:id/hold',
    acting(async (item, session, { request }) => {
      const body = caseHoldBody.parse(await request.json());
      if (closed(item)) return HttpResponse.json({ code: 'CASE_CLOSED' }, { status: 409 });
      if (item.status === 'ON_HOLD' || disputed(item)) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      heldFrom.set(item.id, { status: item.status, statusLabel: item.statusLabel, group: item.group });
      Object.assign(item, { status: 'ON_HOLD', statusLabel: 'Suspendu', group: 'dispute' });
      log(item.id, session, 'Dossier suspendu à la demande du créancier', body.reason, 'warning');
      return done();
    }),
  ),
  http.post(
    '/api/cases/:id/hold/lift',
    acting((item, session) => {
      const before = heldFrom.get(item.id);
      if (item.status !== 'ON_HOLD' || !before) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      heldFrom.delete(item.id);
      Object.assign(item, before);
      log(item.id, session, 'Recouvrement repris', '', 'success');
      return done();
    }),
  ),
  // « Annuler la demande », confirmed first (question 353): an open request only.
  http.put(
    '/api/cases/:id/creditor-requests/:requestId/cancel',
    acting(async (item, _session, { request, params }) => {
      const body = creditorRequestCancel.parse(await request.json());
      const found = (creditorRequests.get(item.id) ?? []).find((entry) => entry.id === params.requestId);
      if (!found) return notFound();
      if (found.state !== 'OPEN' || found.cancelled === body.cancelled) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      found.cancelled = body.cancelled;
      return done();
    }),
  ),
  http.post(
    '/api/cases/:id/payments',
    acting(async (item, session, { request }) => {
      const body = newPayment.parse(await request.json());
      const detail = detailOf(item, session);
      const { remainder: _remainder, ...allocation } = allocatePayment(body.amount, detail);
      const direct = body.collectedBy === 'CREDITOR';
      const definitive = direct || (body.method === 'TRANSFER' ? body.reconciled : body.method !== 'CHEQUE');
      payments[item.id] = [
        ...detail.payments,
        {
          id: `pay${detail.payments.length + 1}`,
          method: body.method,
          amount: body.amount,
          status: body.method === 'CHEQUE' ? (direct ? 'CASHED' : body.depositedOn ? 'DEPOSITED' : 'RECEIVED') : definitive ? 'RECONCILED' : 'TO_RECONCILE',
          receivedOn: body.receivedOn,
          depositedOn: body.method === 'CHEQUE' ? body.depositedOn : null,
          chequeNumber: body.method === 'CHEQUE' ? body.chequeNumber || null : null,
          bank: body.method === 'CHEQUE' ? body.bank || null : null,
          label: body.label || null,
          collectedBy: body.collectedBy,
          receiptId: definitive && !direct ? `q-${item.id}` : null,
          allocation,
          version: 1,
        },
      ];
      log(item.id, session, 'Paiement enregistré', PAYMENT_METHOD_LABELS[body.method], 'success', forDirector(session));
      return done();
    }),
  ),
  http.put(
    '/api/cases/:id/payments/:paymentId',
    acting(async (item, session, { request, params }) => {
      const { status } = (await request.json()) as { status: 'CASHED' | 'BOUNCED' | 'RECONCILED' };
      payments[item.id] = detailOf(item, session).payments.map((entry) =>
        entry.id === params.paymentId ? { ...entry, status, receiptId: status === 'BOUNCED' ? null : `q-${entry.id}`, version: entry.version + 1 } : entry,
      );
      log(
        item.id,
        session,
        status === 'BOUNCED' ? 'Chèque impayé' : 'Paiement définitif, quittance générée',
        '',
        status === 'BOUNCED' ? 'danger' : 'success',
        forDirector(session),
      );
      return done();
    }),
  ),
  http.post(
    '/api/gdpr/requests',
    guarded<Info>(readsCases, async ({ request }, session) => {
      const { caseId, kind, origin } = (await request.json()) as { caseId: string; kind: GdprRequest['kind']; origin: string };
      const item = readable(session).find((entry) => entry.id === caseId);
      if (!item) return notFound();
      if (!actsOn(session, caseId)) return forbidden();
      addGdprRequest({ caseId, kind, origin, debtor: item.name });
      return done();
    }),
  ),
];
