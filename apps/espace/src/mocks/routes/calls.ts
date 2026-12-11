import {
  callCampaignArchive,
  callQualification,
  callsQuery,
  DAY_CALLS,
  newCallCampaign,
  personName,
  RECAP_OUTCOMES,
  type CallCampaign,
  type CallQualification,
  type CallTarget,
  type Coordinate,
  type Session,
} from '@legarec/contracts';
import { http, HttpResponse } from 'msw';
import { done, forbidden, guarded, notFound, staffWithCases, unauthorized } from '../http';
import { currentSession } from '../state';
import { askByCall, creditorRefusal, disputeByCall, insolventCase, promiseByCall, readable, recapByCall, undoCallDispute, undoCallPromise } from './cases';
import { creditorFacts } from './creditorFacts';
import { pbxUrl } from './settings';

type Info = { request: Request; params: Record<string, unknown> };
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
  { channel: 'SMS', text: 'Relance avec lien de l’espace débiteur, distribué', when: '05/10' },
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
const seed = (): CallTarget[] => [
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
let targets = seed();
export const callState = {
  tcx: 'CONNECTED' as 'CONNECTED' | 'DOWN',
  active: true,
  /** Paramètres › Assistant IA, « Transcription et résumé des appels », and the AI configured on the server. */
  aiEnabled: true,
  /** What becomes of a summary asked: proposed at once, still being prepared, or failed (nothing in the journal). */
  summary: 'ready' as 'ready' | 'pending' | 'failed',
  /** The cases whose summary was asked, in order. */
  summaries: [] as string[],
  incoming: false,
  decisions: [] as string[],
  sheets: [] as CallQualification[],
};
/** The cases whose last call the assistant summarizes; a sheet saved ends it, « Annuler » brings it back (`heldBySheet`). */
const summarized = new Set<string>();
const heldBySheet = new Set<string>();
/** The cases whose last sheet put them in dispute: only the last sheet is taken back. */
const disputedBySheet = new Set<string>();
/** The cases whose last sheet noted a promise of payment: « Annuler » takes it back with the sheet. */
const promisedBySheet = new Set<string>();
/** Campaigns of calls (question 242): the one of the mockup, made by the Responsable du recouvrement. */
const seedCampaigns = (): (CallCampaign & { archived: boolean })[] => [
  {
    id: '01a2c000-0000-7000-8000-000000000060',
    name: 'Retards 60 j +',
    minDaysLate: 60,
    minAmount: null,
    creditorId: null,
    creditor: null,
    author: 'Camille LAURENT',
    created: '01/12/2026',
    archived: false,
  },
];
let campaigns = seedCampaigns();
const CREDITORS = [
  { id: 'ch', name: 'Crédit Horizon' },
  { id: 'er', name: 'Énergies Rhône' },
  { id: 'md', name: 'Matériaux Delta' },
  { id: 'mt', name: 'Médiatel' },
  { id: 'tl', name: 'TransAlp Leasing' },
];
// Question 427: whoever calls creates and archives the campaigns.
const steersCampaigns = (session: Session) => session.role === 'DIRECTOR' || session.role === 'COLLECTION_MANAGER' || session.role === 'CLAIMS_OFFICER';
export const resetCalls = () => {
  targets = seed();
  campaigns = seedCampaigns();
  disputedBySheet.clear();
  promisedBySheet.clear();
  summarized.clear();
  heldBySheet.clear();
  Object.assign(callState, { tcx: 'CONNECTED', active: true, aiEnabled: true, summary: 'ready', summaries: [], incoming: false, decisions: [], sheets: [] });
};
const onTarget = (resolve: (item: CallTarget, info: Info, session: Session) => Response | Promise<Response>) =>
  guarded<Info>(staffWithCases, (info, session) => {
    const item = targets.find((entry) => entry.caseId === info.params.id);
    if (!item) return notFound();
    const allowed = session.role !== 'DIRECTOR' && readable(session).some((entry) => entry.id === item.caseId);
    return allowed ? resolve(item, info, session) : forbidden();
  });

export const callHandlers = [
  http.get(
    '/api/calls',
    guarded<Info>(staffWithCases, ({ request }, session) => {
      const chosen = callsQuery.parse(Object.fromEntries(new URL(request.url).searchParams)).campaign;
      const campaign = campaigns.find((item) => item.id === chosen && !item.archived) ?? null;
      const allowed = session.role === 'DIRECTOR' ? [] : readable(session).map((item) => item.id);
      // As the API: nobody is offered to call a debtor in a collective procedure (watch of the BODACC).
      const visible = targets
        .filter((item) => allowed.includes(item.caseId) && !insolventCase(item.caseId))
        .map((item) => {
          const asked = summarized.has(item.caseId);
          return {
            ...item,
            creditorAccounts: creditorFacts.accountsOf(item.creditorId),
            aiPending: asked && callState.summary === 'pending',
            // « Résumer » was pressed (question 362): without a proposal, the panel says it could not be prepared.
            aiAsked: asked,
            ai: asked && callState.summary === 'ready' ? item.ai : null,
          };
        })
        // As the API, roughly: the calls not planned for today become those of the campaign, when they belong to it.
        .map((item) =>
          campaign && item.kind === 'CALL' && item.daysLate >= campaign.minDaysLate && (!campaign.creditorId || item.creditorId === campaign.creditorId)
            ? {
                ...item,
                kind: 'CAMPAIGN' as const,
                reason: `Campagne « ${campaign.name} » · ${item.daysLate} jours de retard`,
                slot: 'Aujourd’hui',
                priority: 'NORMAL' as const,
              }
            : item,
        );
      return HttpResponse.json({
        campaign: campaign?.name ?? DAY_CALLS,
        campaignId: campaign?.id ?? null,
        line: '01 87 88 02 98',
        extension: session.extension,
        pbxUrl: pbxUrl(),
        tcx: callState.tcx,
        aiAfterCall: callState.aiEnabled && callState.tcx === 'CONNECTED',
        targets: visible,
        active: callState.active && visible[0]?.caseId === 'demo' ? { caseId: 'demo', seconds: 272, announced: true, phone: '0472184590' } : null,
        colleagues: [
          { extension: '102', name: 'Hugo Benali', state: 'Disponible', available: true },
          { extension: '103', name: 'Sarah Morel', state: 'En pause', available: true },
          { extension: '104', name: 'Thomas Giraud', state: 'Absent', available: false },
          { extension: '800', name: 'File « Recouvrement »', state: '2 agents libres', available: true },
        ],
        stats: { calls: 18, target: 40, reached: 11, promises: '4 · 31 200 €', duration: '3 min 42', corrected: 3 },
      });
    }),
  ),
  http.get(
    '/api/calls/campaigns',
    guarded(staffWithCases, (_info, session) =>
      HttpResponse.json({
        canManage: steersCampaigns(session),
        campaigns: campaigns.filter((item) => !item.archived).map(({ archived: _archived, ...item }) => item),
        creditors: steersCampaigns(session) ? CREDITORS : [],
      }),
    ),
  ),
  http.post(
    '/api/calls/campaigns',
    guarded<Info>(steersCampaigns, async ({ request }, session) => {
      const parsed = newCallCampaign.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const { name, minDaysLate, minAmount, creditorId } = parsed.data;
      const creditor = creditorId === null ? null : CREDITORS.find((item) => item.id === creditorId);
      if (creditor === undefined) return HttpResponse.json({ code: 'INVALID', field: 'creditorId' }, { status: 422 });
      if (campaigns.some((item) => !item.archived && item.name.toLowerCase() === name.toLowerCase()))
        return HttpResponse.json({ code: 'NAME_TAKEN' }, { status: 409 });
      const id = crypto.randomUUID();
      const today = new Date().toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });
      campaigns.push({
        id,
        name,
        minDaysLate,
        minAmount,
        creditorId,
        creditor: creditor?.name ?? null,
        author: personName(session.firstName, session.lastName),
        created: today,
        archived: false,
      });
      return HttpResponse.json({ id }, { status: 201 });
    }),
  ),
  http.put(
    '/api/calls/campaigns/:id',
    guarded<Info>(steersCampaigns, async ({ request, params }) => {
      const parsed = callCampaignArchive.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const found = campaigns.find((item) => item.id === params.id);
      if (!found) return notFound();
      if (!parsed.data.archived && found.archived && campaigns.some((item) => !item.archived && item.name.toLowerCase() === found.name.toLowerCase()))
        return HttpResponse.json({ code: 'NAME_TAKEN' }, { status: 409 });
      found.archived = parsed.data.archived;
      return done();
    }),
  ),
  http.get(
    '/api/calls/incoming',
    guarded(
      () => true,
      (_info, session) =>
        HttpResponse.json({
          call:
            callState.incoming && staffWithCases(session)
              ? {
                  caseId: 'demo',
                  name: 'Julien Ferrand',
                  company: 'Bâtiplus SAS',
                  phone: '04 72 18 45 90',
                  reference: 'LGR-2026-00142',
                  creditor: 'Matériaux Delta',
                  last: 'Dernier échange : demande d’échéancier par e-mail ce matin, 10:24',
                }
              : null,
        }),
    ),
  ),
  http.put('/api/calls/incoming', () => {
    if (!currentSession()) return unauthorized();
    callState.incoming = false;
    return done();
  }),
  http.post(
    '/api/calls/:id/hangup',
    onTarget(() => done()),
  ),
  http.post(
    '/api/calls/:id/qualification',
    onTarget(async (item, { request }, session) => {
      const parsed = callQualification.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      // As the API: a recap only after a call where somebody answered, to the address the confirmation showed, an address of
      // the case not marked invalid (07/12/2026).
      const { sendRecap, recapRecipient } = parsed.data;
      if (sendRecap && (!RECAP_OUTCOMES.includes(parsed.data.outcome) || !recapRecipient))
        return HttpResponse.json({ code: 'INVALID', fields: [recapRecipient ? 'sendRecap' : 'recapRecipient'] }, { status: 422 });
      const wanted = recapRecipient?.trim().toLowerCase();
      if (sendRecap && !item.coordinates.some((entry) => entry.kind === 'EMAIL' && entry.status !== 'INVALID' && entry.value.toLowerCase() === wanted))
        return HttpResponse.json({ code: 'UNKNOWN_RECIPIENT' }, { status: 409 });
      // A request to the creditor that nobody would read, or told to another number of accounts than the confirmation said,
      // refuses the whole sheet.
      const refusal = parsed.data.dispute?.askCreditor ? creditorRefusal(item.caseId, parsed.data.dispute.accounts) : null;
      if (refusal) return HttpResponse.json({ code: refusal }, { status: 409 });
      // The recap leaves last, as the case stands after the sheet: a dispute that suspends the reminders refuses it, and the
      // whole sheet with it. Asked here before anything is written.
      const recapRefusal = sendRecap ? recapByCall(item.caseId, session, parsed.data.dispute?.suspendReminders === true) : null;
      if (recapRefusal) return HttpResponse.json({ code: recapRefusal }, { status: 409 });
      item.doneOutcome = parsed.data.outcome;
      callState.sheets.push(parsed.data);
      // As the API: the call qualified, its summary is no longer proposed.
      if (summarized.delete(item.caseId)) heldBySheet.add(item.caseId);
      // As the API: a dispute with the reminders suspended puts the case in dispute; otherwise only the call is noted.
      const { dispute, promise } = parsed.data;
      if (dispute?.suspendReminders && disputeByCall(item.caseId, session, dispute.reason)) disputedBySheet.add(item.caseId);
      else disputedBySheet.delete(item.caseId);
      // A promise of payment holds the reminders of the case until its day (question 218).
      if (parsed.data.outcome === 'PROMISE_TO_PAY' && promise) {
        promiseByCall(item.caseId, promise.date);
        promisedBySheet.add(item.caseId);
      } else promisedBySheet.delete(item.caseId);
      // As the API: the request waits in « Demandes » of the creditor's space, after the dispute in the history.
      if (dispute?.askCreditor) askByCall(item.caseId, session, dispute.reason);
      return done();
    }),
  ),
  http.delete(
    '/api/calls/:id/qualification',
    onTarget((item, _info, session) => {
      item.doneOutcome = null;
      if (heldBySheet.delete(item.caseId)) summarized.add(item.caseId);
      if (disputedBySheet.delete(item.caseId)) undoCallDispute(item.caseId, session);
      if (promisedBySheet.delete(item.caseId)) undoCallPromise(item.caseId);
      return done();
    }),
  ),
  // « Résumer » (question 362), as the API: off on the server, in Paramètres › Assistant IA or without 3CX, 409 AI_OFF;
  // asked twice, summarized once.
  http.post(
    '/api/calls/:id/ai-summary',
    onTarget((item) => {
      if (!callState.aiEnabled || callState.tcx !== 'CONNECTED') return HttpResponse.json({ code: 'AI_OFF' }, { status: 409 });
      callState.summaries.push(item.caseId);
      summarized.add(item.caseId);
      return done();
    }),
  ),
  http.post(
    '/api/calls/:id/ai-decision',
    onTarget(async (_item, { request }) => {
      callState.decisions.push(((await request.json()) as { decision: string }).decision);
      return done();
    }),
  ),
  http.post(
    '/api/cases/:id/coordinates',
    onTarget(async (item, { request }) => {
      const body = (await request.json()) as { kind: Coordinate['kind']; label: string; value: string; primary: boolean; replaces: string | null };
      item.coordinates = [
        ...item.coordinates.map((entry) => ({
          ...entry,
          primary: body.primary && entry.kind === body.kind ? false : entry.primary,
          status: entry.id === body.replaces ? ('INVALID' as const) : entry.status,
        })),
        {
          id: `n${item.coordinates.length}`,
          kind: body.kind,
          label: body.label,
          value: body.value,
          status: 'NEW',
          primary: body.primary,
          note: 'ajouté le 21/11',
        },
      ];
      item.coordinateHistory = [{ when: '21/11', text: `Ajout de ${body.value}` }, ...item.coordinateHistory];
      return done();
    }),
  ),
  http.put(
    '/api/cases/:id/coordinates/:coordinateId',
    onTarget(async (item, { request, params }) => {
      const body = (await request.json()) as Partial<Coordinate>;
      const target = item.coordinates.find((entry) => entry.id === params.coordinateId);
      if (!target) return notFound();
      item.coordinates = item.coordinates.map((entry) =>
        entry.id === target.id ? { ...entry, ...body } : body.primary && entry.kind === target.kind ? { ...entry, primary: false } : entry,
      );
      return done();
    }),
  ),
];
