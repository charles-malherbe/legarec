import type { callsData, CallTarget, Coordinate } from '@legarec/contracts';
import type { z } from 'zod';

type CallsData = z.infer<typeof callsData>;

/**
 * The examples of the page Appels: what the simulations serve in development, and what the page shows in production while
 * the telephony is « Simulé » (11/12/2026, `demo` of the API). Fictitious debtors and numbers, never a case of the firm.
 */
const phone = (id: string, label: string, value: string, status: Coordinate['status'], primary: boolean, note = ''): Coordinate => ({
  id,
  kind: 'PHONE',
  label,
  value,
  status,
  primary,
  note,
});
const email = (id: string, label: string, value: string, status: Coordinate['status'], primary: boolean, note = ''): Coordinate => ({
  id,
  kind: 'EMAIL',
  label,
  value,
  status,
  primary,
  note,
});
const HISTORY = [
  { channel: 'E-mail', text: 'Relance n°2 non remise : adresse e-mail en erreur', when: '12/11' },
  { channel: 'Appel', text: 'Sans réponse, message laissé', when: '19/11' },
  { channel: 'Promesse', text: 'Promesse non tenue (paiement annoncé le 31/10)', when: '03/11' },
  { channel: 'SMS', text: 'Relance avec lien de l’espace paiement, distribué', when: '05/10' },
];
const callbackAi = (contact: string, creditor: string): CallTarget['ai'] => ({
  lines: [
    { who: 'Vous', text: `Je vous appelle au sujet des factures ${creditor}.` },
    { who: contact, text: 'Je ne peux pas vous répondre maintenant, rappelez-moi demain matin.' },
  ],
  chips: ['Rappel demandé', 'Demain matin'],
  summary: `${contact} n’était pas disponible et demande à être rappelé demain matin.`,
  outcome: 'CALLBACK',
  facts: [
    { k: 'Résultat', v: 'Rappel demandé' },
    { k: 'Quand', v: 'Demain 10:00' },
    { k: 'Prochaine action', v: `Rappeler ${contact}` },
  ],
  amount: null,
  date: null,
  invoices: [],
});
const base = (
  item: Pick<
    CallTarget,
    | 'caseId'
    | 'kind'
    | 'debtor'
    | 'siret'
    | 'creditor'
    | 'creditorId'
    | 'contact'
    | 'role'
    | 'amount'
    | 'daysLate'
    | 'reference'
    | 'reason'
    | 'slot'
    | 'priority'
    | 'coordinates'
  >,
): CallTarget => ({
  ...item,
  // Counted when the queue is read, as the API (`creditorFacts`): the space of a creditor may close in between.
  creditorAccounts: 0,
  planMonths: 6,
  coordinateHistory: [],
  invoices: [{ number: `F-${item.reference.slice(4)}`, due: '2026-10-12', amount: item.amount }],
  note: '',
  doneOutcome: null,
  history: HISTORY,
  aiPending: false,
  aiAsked: false,
  // What the simulated assistant proposes once the summary of a call is asked (`summarized`): nothing before, as the API.
  ai: callbackAi(item.contact, item.creditor),
});
export const demoTargets = (): CallTarget[] => [
  {
    ...base({
      caseId: 'demo',
      kind: 'CALL',
      debtor: 'Bâtiplus SAS',
      siret: '512 334 871 00088',
      creditor: 'Matériaux Delta',
      creditorId: 'md',
      contact: 'Julien Ferrand',
      role: 'gérant',
      amount: 4820000,
      daysLate: 64,
      reference: 'LGR-2026-00142',
      reason: 'Promesse non tenue · relance n°3',
      slot: 'Maintenant',
      priority: 'HIGH',
      coordinates: [
        phone('p0', 'Standard', '0472184590', 'VERIFIED', true, 'vérifié le 19/11'),
        phone('p1', 'Mobile', '0612487703', 'UNVERIFIED', false, 'importé de l’ERP du créancier'),
        email('e0', 'Direction', 'j.ferrand@batiplus.example', 'INVALID', true, 'rebond Resend le 12/11'),
        email('e1', 'Comptabilité', 'compta@batiplus.example', 'VERIFIED', false, 'relance distribuée le 05/11'),
      ],
    }),
    invoices: [
      { number: 'F-2026-0712', due: '2026-09-14', amount: 1860000 },
      { number: 'F-2026-0745', due: '2026-09-27', amount: 1640000 },
      { number: 'F-2026-0790', due: '2026-10-10', amount: 1320000 },
    ],
    coordinateHistory: [
      { when: '19/11 10:12', text: 'Camille Laurent · standard 04 72 18 45 90 vérifié par appel' },
      { when: '12/11 08:03', text: 'Resend · e-mail non remis (boîte inexistante)' },
      { when: '02/09 14:40', text: 'Import Matériaux Delta · création des coordonnées' },
    ],
    note: 'M. Ferrand confirme un virement de 18 600 € pour F-2026-0712 d’ici le 28/11. Demande un échéancier pour le solde.',
    ai: {
      lines: [
        { who: 'Vous', text: 'Je vous appelle au sujet des trois factures Matériaux Delta, pour 48 200 € au total.' },
        { who: 'Julien Ferrand', text: 'On a eu un gros retard de chantier. Je peux régler la F-2026-0712 tout de suite.' },
        { who: 'Julien Ferrand', text: 'Les 18 600 € partent par virement d’ici vendredi 28, pour le reste il me faut un échéancier.' },
      ],
      chips: ['Promesse 18 600 €', 'Paiement le 28/11', 'F-2026-0712', 'Demande d’échéancier pour le solde'],
      summary:
        'Julien Ferrand reconnaît la dette et explique le retard par un décalage de chantier. Il s’engage à virer 18 600 € (facture F-2026-0712) au plus tard le 28/11 et demande un échéancier pour le solde de 29 600 €.',
      outcome: 'PROMISE_TO_PAY',
      facts: [
        { k: 'Résultat', v: 'Promesse de paiement' },
        { k: 'Montant', v: '18 600 € · virement' },
        { k: 'Date', v: '28/11/2026' },
        { k: 'Factures', v: 'F-2026-0712' },
        { k: 'Prochaine action', v: 'Vérifier le virement le 29/11, proposer un échéancier pour 29 600 €' },
      ],
      amount: 1860000,
      date: '2026-11-28',
      invoices: ['F-2026-0712'],
    },
  },
  base({
    caseId: 'valmont',
    kind: 'CALL',
    debtor: 'Garage Valmont',
    siret: '193 786 571 00094',
    creditor: 'TransAlp Leasing',
    creditorId: 'tl',
    contact: 'Paul Valmont',
    role: 'gérant',
    amount: 2390000,
    daysLate: 97,
    reference: 'LGR-2026-00098',
    reason: 'Avant mise en demeure',
    slot: '10:30',
    priority: 'HIGH',
    coordinates: [phone('p0', 'Standard', '0472112233', 'VERIFIED', true), email('e0', 'Contact', 'contact@garage-valmont.example', 'VERIFIED', true)],
  }),
  base({
    caseId: 'helio',
    kind: 'CALLBACK',
    debtor: 'Groupe Hélio',
    siret: '319 935 185 00011',
    creditor: 'Médiatel',
    creditorId: 'mt',
    contact: 'Nadia Roussel',
    role: 'responsable comptable',
    amount: 3675000,
    daysLate: 38,
    reference: 'LGR-2026-00151',
    reason: 'Rappel demandé par le client',
    slot: '11:00',
    priority: 'MEDIUM',
    coordinates: [
      phone('p0', 'Ligne directe', '0145678901', 'VERIFIED', true),
      email('e0', 'Comptabilité', 'n.roussel@groupe-helio.example', 'VERIFIED', true),
    ],
  }),
  base({
    caseId: 'durand',
    kind: 'CALL',
    debtor: 'Fromagerie Durand',
    siret: '655 979 714 00012',
    creditor: 'Énergies Rhône',
    creditorId: 'er',
    contact: 'Marc Durand',
    role: 'gérant',
    amount: 624000,
    daysLate: 21,
    reference: 'LGR-2026-00181',
    reason: 'Premier contact téléphonique',
    slot: '14:00',
    priority: 'NORMAL',
    coordinates: [phone('p0', 'Standard', '0385223344', 'UNVERIFIED', true), email('e0', 'Comptabilité', 'compta@fromagerie-durand.example', 'VERIFIED', true)],
  }),
  base({
    caseId: 'orsay',
    kind: 'MISSED',
    debtor: 'Cabinet Orsay',
    siret: '725 276 018 00084',
    creditor: 'Médiatel',
    creditorId: 'mt',
    contact: 'Léa Martin',
    role: 'associée',
    amount: 1480000,
    daysLate: 12,
    reference: 'LGR-2026-00177',
    reason: 'Appel manqué à 09:12 · rappeler',
    slot: '15:30',
    priority: 'NORMAL',
    coordinates: [phone('p0', 'Standard', '0156789012', 'VERIFIED', true), email('e0', 'Associée', 'l.martin@cabinet-orsay.example', 'VERIFIED', true)],
  }),
  // A promise of payment whose day has passed without the money (07/12/2026): offered by the API, never typed.
  base({
    caseId: 'meunier',
    kind: 'PROMISE',
    debtor: 'Paul Meunier',
    siret: '',
    creditor: 'Crédit Horizon',
    creditorId: 'ch',
    contact: 'Paul Meunier',
    role: '',
    amount: 215000,
    daysLate: 18,
    reference: 'LGR-2026-00203',
    reason: 'Promesse non tenue : 1 000 € pour le 04/12 · rappeler',
    slot: 'Maintenant',
    priority: 'HIGH',
    coordinates: [phone('p0', 'Mobile', '0687451236', 'VERIFIED', true)],
  }),
];

export const DEMO_COLLEAGUES: CallsData['colleagues'] = [
  { extension: '102', name: 'Hugo Benali', state: 'Disponible', available: true },
  { extension: '103', name: 'Sarah Morel', state: 'En pause', available: true },
  { extension: '104', name: 'Thomas Giraud', state: 'Absent', available: false },
  { extension: '800', name: 'File « Recouvrement »', state: '2 agents libres', available: true },
];
export const DEMO_STATS: CallsData['stats'] = { calls: 18, target: 40, reached: 11, promises: '4 · 31 200 €', duration: '3 min 42', corrected: 3 };

/**
 * The page as the demonstration shows it: the examples in place of the queue, nothing of the firm's cases. Since 14/12/2026
 * it follows the mock-up of the firm's real licence, 3CX with 4 extensions and no API key (13/12/2026): Legarec learns no
 * missed call, so the incoming call of Cabinet Orsay comes back from the recordings, as a call without its sheet.
 */
export function demoCalls(data: CallsData): CallsData {
  return {
    ...data,
    tcx: 'CONNECTED',
    aiAfterCall: false,
    active: null,
    targets: demoTargets().map((item) =>
      item.kind === 'MISSED' ? { ...item, kind: 'CALL', slot: '09:12', reason: 'Appel entrant de 09:12 enregistré sans fiche · à qualifier' } : item,
    ),
    colleagues: DEMO_COLLEAGUES,
    stats: DEMO_STATS,
  };
}

/** The four extensions of the firm's licence, as the mock-up of 13/12/2026 names them. */
export const DEMO_EXTENSIONS = [
  { extension: '101', name: 'Camille Laurent' },
  { extension: '102', name: 'Hugo Benali' },
  { extension: '103', name: 'Marie Dubreuil' },
  { extension: '104', name: 'Accueil' },
] as const;

/** The sheet of a call recorded, as Legarec keeps it: its outcome, or none yet. */
export type DemoSheet = { label: string; tone: 'success' | 'info' | 'warning' | 'neutral' } | null;
/**
 * A recording dropped by 3CX on the FTP server of the firm (ftp.legarec.fr, FTPS), shown by « Appels enregistrés » in the
 * demonstration only: no route of the API lists them yet (question 463). `caseId` null: « À rattacher ».
 */
export interface DemoRecording {
  id: string;
  /** How many days ago: 0 today. */
  daysAgo: number;
  time: string;
  direction: 'OUT' | 'IN';
  extension: string;
  phone: string;
  caseId: string | null;
  seconds: number;
  /** 3CX drops the transcription with the recording; a call too short has none. */
  transcript: 'READY' | 'PENDING' | 'TOO_SHORT';
  lines: { who: string; text: string }[];
  /** What the assistant would propose from the transcription, to apply to the sheet or to ignore. */
  chips: string[];
  sheet: DemoSheet;
}
/** When 3CX last dropped a file, in the demonstration: a few minutes after the last call ended. */
export const DEMO_LAST_DROP = '14:37';
export const demoRecordings = (): DemoRecording[] => [
  {
    id: 'r1432',
    daysAgo: 0,
    time: '14:32',
    direction: 'OUT',
    extension: '101',
    phone: '0472184590',
    caseId: 'demo',
    seconds: 272,
    transcript: 'READY',
    lines: [
      { who: 'Vous', text: 'Je vous appelle au sujet des trois factures Matériaux Delta, pour 48 200 € au total.' },
      { who: 'Julien Ferrand', text: 'Les 18 600 € partent par virement d’ici vendredi 28, pour le reste il me faut un échéancier.' },
    ],
    chips: ['Promesse 18 600 €', 'Paiement le 28/11', 'Échéancier pour le solde'],
    sheet: { label: 'Promesse', tone: 'success' },
  },
  {
    id: 'r1405',
    daysAgo: 0,
    time: '14:05',
    direction: 'OUT',
    extension: '102',
    phone: '0472112233',
    caseId: 'valmont',
    seconds: 167,
    transcript: 'PENDING',
    lines: [],
    chips: [],
    sheet: { label: 'Rappel', tone: 'info' },
  },
  {
    id: 'r1348',
    daysAgo: 0,
    time: '13:48',
    direction: 'OUT',
    extension: '101',
    phone: '0145782261',
    caseId: null,
    seconds: 72,
    transcript: 'READY',
    lines: [
      { who: 'Vous', text: 'Bonjour, je souhaite parler au service comptable au sujet d’une facture impayée.' },
      { who: 'Interlocuteur', text: 'Je vous passe la comptabilité, ne quittez pas.' },
    ],
    chips: ['Transfert vers la comptabilité'],
    sheet: null,
  },
  {
    id: 'r1120',
    daysAgo: 0,
    time: '11:20',
    direction: 'OUT',
    extension: '103',
    phone: '0145678901',
    caseId: 'helio',
    seconds: 365,
    transcript: 'READY',
    lines: [
      { who: 'Vous', text: 'Je vous rappelle comme convenu au sujet des factures Médiatel.' },
      { who: 'Nadia Roussel', text: 'Nous ne pouvons pas tout régler d’un coup : six mensualités nous conviendraient.' },
    ],
    chips: ['Demande d’échéancier', '6 mensualités'],
    sheet: { label: 'Échéancier', tone: 'warning' },
  },
  {
    id: 'r1002',
    daysAgo: 0,
    time: '10:02',
    direction: 'OUT',
    extension: '102',
    phone: '0385223344',
    caseId: 'durand',
    seconds: 38,
    transcript: 'TOO_SHORT',
    lines: [],
    chips: [],
    sheet: { label: 'Sans réponse', tone: 'neutral' },
  },
  {
    id: 'r0912',
    daysAgo: 0,
    time: '09:12',
    direction: 'IN',
    extension: '104',
    phone: '0156789012',
    caseId: 'orsay',
    seconds: 201,
    transcript: 'READY',
    lines: [
      { who: 'Léa Martin', text: 'J’ai reçu votre relance pour Médiatel : le paiement est parti hier par virement.' },
      { who: 'Vous', text: 'Merci, je note le virement et je vérifie sa réception.' },
    ],
    chips: ['Déjà payé', 'Virement d’hier'],
    sheet: null,
  },
  {
    id: 'r0841',
    daysAgo: 0,
    time: '08:41',
    direction: 'OUT',
    extension: '103',
    phone: '0299314708',
    caseId: null,
    seconds: 95,
    transcript: 'READY',
    lines: [
      { who: 'Vous', text: 'Bonjour, je cherche à joindre le gérant de la société.' },
      { who: 'Interlocuteur', text: 'Il est absent cette semaine, rappelez lundi.' },
    ],
    chips: ['Rappel lundi'],
    sheet: null,
  },
  {
    id: 'j3-1610',
    daysAgo: 3,
    time: '16:10',
    direction: 'OUT',
    extension: '102',
    phone: '0472112233',
    caseId: 'valmont',
    seconds: 143,
    transcript: 'READY',
    lines: [
      { who: 'Vous', text: 'Je vous appelle au sujet de la facture TransAlp Leasing, échue depuis trois mois.' },
      { who: 'Paul Valmont', text: 'Rappelez-moi en début de semaine, je regarde avec mon comptable.' },
    ],
    chips: ['Rappel lundi'],
    sheet: { label: 'Rappel', tone: 'info' },
  },
  {
    id: 'j12-0955',
    daysAgo: 12,
    time: '09:55',
    direction: 'IN',
    extension: '104',
    phone: '0145678901',
    caseId: null,
    seconds: 88,
    transcript: 'READY',
    lines: [
      { who: 'Interlocuteur', text: 'Je rappelle au sujet de votre message, pour les factures Médiatel.' },
      { who: 'Vous', text: 'Merci de votre appel, je vous passe la personne qui suit votre dossier.' },
    ],
    chips: ['Transfert au gestionnaire'],
    sheet: null,
  },
];
