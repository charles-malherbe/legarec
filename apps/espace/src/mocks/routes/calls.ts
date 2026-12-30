import {
  callCampaignArchive,
  callQualification,
  callsQuery,
  DAY_CALLS,
  handlesAsManager,
  newCallCampaign,
  personName,
  RECAP_OUTCOMES,
  type CallCampaign,
  type CallQualification,
  type CallTarget,
  type Coordinate,
  type Session,
  directs,
  formatPhone,
  phoneE164,
  ringingBody,
} from '@legarec/contracts';
import { http, HttpResponse } from 'msw';
import { done, forbidden, guarded, notFound, readsCases } from '../http';
import { currentSession } from '../state';
import {
  askByCall,
  creditorRefusal,
  disputeByCall,
  insolventCase,
  promiseByCall,
  readable,
  recapByCall,
  changeContact,
  noteContact,
  restoreCheckedEmail,
  undoCallDispute,
  undoCallPromise,
} from './cases';
import { creditorFacts } from './creditorFacts';
import { DEMO_COLLEAGUES, DEMO_STATS, demoTargets } from '../../features/calls/demo';
import { pbxUrl, tcxApi } from './settings';

type Info = { request: Request; params: Record<string, unknown> };
let targets = demoTargets();
export const callState = {
  /** As the API in production while the telephony is « Simulé »: the page shows its examples (11/12/2026). */
  demo: false,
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
// Question 427: whoever calls creates and archives the campaigns; the Developer too, for the Director (question 410).
const steersCampaigns = (session: Session) => directs(session.role) || session.role === 'CLAIMS_OFFICER' || handlesAsManager(session);
export const resetCalls = () => {
  targets = demoTargets();
  campaigns = seedCampaigns();
  disputedBySheet.clear();
  promisedBySheet.clear();
  summarized.clear();
  heldBySheet.clear();
  Object.assign(callState, {
    demo: false,
    tcx: 'CONNECTED',
    active: true,
    aiEnabled: true,
    summary: 'ready',
    summaries: [],
    incoming: false,
    decisions: [],
    sheets: [],
  });
};
const onTarget = (resolve: (item: CallTarget, info: Info, session: Session) => Response | Promise<Response>) =>
  guarded<Info>(readsCases, (info, session) => {
    const item = targets.find((entry) => entry.caseId === info.params.id);
    if (!item) return notFound();
    const allowed = session.role !== 'DIRECTOR' && readable(session).some((entry) => entry.id === item.caseId);
    return allowed ? resolve(item, info, session) : forbidden();
  });

export const callHandlers = [
  http.get(
    '/api/calls',
    guarded<Info>(readsCases, ({ request }, session) => {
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
            planMonths: 6,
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
        // As the API: without the API of 3CX (licence of 4 extensions, 19/12/2026), nothing to reach, nothing summarized.
        tcx: tcxApi() ? callState.tcx : 'CONNECTED',
        licence: tcxApi() ? 'WITH_API' : 'WITHOUT_API',
        aiAfterCall: tcxApi() && callState.aiEnabled && callState.tcx === 'CONNECTED',
        targets: visible,
        active: callState.active && visible[0]?.caseId === 'demo' ? { caseId: 'demo', seconds: 272, announced: true, phone: '0472184590' } : null,
        colleagues: DEMO_COLLEAGUES,
        stats: DEMO_STATS,
        demo: callState.demo,
      });
    }),
  ),
  http.get(
    '/api/calls/campaigns',
    guarded(readsCases, (_info, session) =>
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
        // As the API: the delegated Developer creates it for the Director, whose name it keeps too.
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
  // The window of an incoming call: whoever handles cases, the Developer for the Director too (question 410), as the API.
  http.get(
    '/api/calls/incoming',
    guarded(readsCases, () =>
      HttpResponse.json({
        // As the API: without the API of 3CX, nothing rings in Legarec.
        call:
          callState.incoming && tcxApi()
            ? {
                caseId: 'demo',
                name: 'Julien Ferrand',
                company: 'Bâtiplus SAS',
                phone: '04 72 18 45 90',
                reference: 'LGR-2026-00142',
                siret: '51233487100088',
                creditor: 'Matériaux Delta',
                last: 'Dernier échange : demande d’échéancier par e-mail ce matin, 10:24',
              }
            : null,
      }),
    ),
  ),
  // The number that rings, told by the desktop application (26/12/2026): the case of the queue that has it.
  http.post(
    '/api/calls/incoming',
    guarded(readsCases, async ({ request }) => {
      const parsed = ringingBody.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const asked = phoneE164(parsed.data.phone);
      const found =
        asked &&
        targets.find((item) => item.coordinates.some((entry) => entry.kind === 'PHONE' && entry.status !== 'INVALID' && phoneE164(entry.value) === asked));
      return HttpResponse.json({
        call: found
          ? {
              caseId: found.caseId,
              name: found.debtor,
              company: found.debtor,
              phone: formatPhone(asked),
              reference: 'LGR-2026-00142',
              creditor: found.creditor,
              last: 'Aucun échange',
            }
          : null,
      });
    }),
  ),
  http.put(
    '/api/calls/incoming',
    guarded(readsCases, () => {
      callState.incoming = false;
      return done();
    }),
  ),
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
      if (!tcxApi() || !callState.aiEnabled || callState.tcx !== 'CONNECTED') return HttpResponse.json({ code: 'AI_OFF' }, { status: 409 });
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
  // From the page of a case (22/12/2026); a case of the queue of calls goes on to the next handler.
  http.post('/api/cases/:id/coordinates', async ({ request, params }) => {
    const session = currentSession();
    if (!session || !readsCases(session)) return undefined;
    const noted = noteContact(String(params.id), (await request.clone().json()) as Parameters<typeof noteContact>[1], session);
    return targets.some((entry) => entry.caseId === params.id) ? undefined : noted;
  }),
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
  // « Utiliser quand même » (13/12/2026): an address Hunter.io had set aside, back in service from the page of the case.
  http.put('/api/cases/:id/coordinates/:coordinateId', async ({ request, params }) => {
    const session = currentSession();
    const body = (await request.clone().json()) as Partial<Coordinate>;
    const restored =
      session && readsCases(session) && body.status === 'UNVERIFIED' ? restoreCheckedEmail(String(params.id), String(params.coordinateId), session) : null;
    if (restored) return restored;
    const changed = session && readsCases(session) ? changeContact(String(params.id), String(params.coordinateId), body, session) : null;
    // Any other coordinate, or nobody signed in: the next handler answers, that of the page Appels.
    return changed ?? undefined;
  }),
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
