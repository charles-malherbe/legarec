import {
  bankAcceptBody,
  bankConnectBody,
  bankDisconnectBody,
  bankExportQuery,
  bankMatchBody,
  bankRejectBody,
  bankVersionBody,
  canAccessBilling,
  commissionIssue,
  commissionSwitchBody,
  commissionTotals,
  type BankData,
  type BankMatchingMode,
  type BankProposals,
  type BankTransaction,
  type CommissionData,
  type CommissionDraft,
  type CommissionSwitch,
  type InvoiceProposal,
} from '@legarec/contracts';
import { http, HttpResponse } from 'msw';
import { audit } from '../audit';
import { done, guarded, notFound } from '../http';

/**
 * Comptabilité (17/12/2026), simulated: a draft of commission for Matériaux Delta, and the dedicated account with one credit
 * associated by itself, one proposed and one unknown (debtors and creditors of maquette/donnees-demo). « Pointage des
 * virements » on « Propositions » (18/12/2026): a sure credit, and one that two pointings could explain.
 */
type Info = { request: Request; params: Record<string, string | readonly string[] | undefined> };
const conflict = (code = 'CHANGED') => HttpResponse.json({ code }, { status: 409 });
const invalid = () => HttpResponse.json({ code: 'INVALID' }, { status: 422 });

const draftOf = (lines: CommissionDraft['lines']): CommissionDraft => ({
  id: 'brouillon-md',
  creditorId: 'md',
  creditor: 'Matériaux Delta',
  coversUntil: '2026-11-30',
  preparedAt: '2026-12-01T06:30:00.000Z',
  lines,
  ...commissionTotals(lines),
});
const seedDrafts = (): CommissionDraft[] => [
  draftOf([
    {
      id: 'l1',
      kind: 'COMMISSION',
      caseId: 'demo',
      reference: 'LGR-2026-00142',
      debtor: 'Bâtiplus SAS',
      paidOn: '2026-11-04',
      amount: 1_200_000,
      rateBp: 800,
      commission: 96_000,
      live: true,
    },
    {
      id: 'l2',
      kind: 'COMMISSION',
      caseId: 'demo',
      reference: 'LGR-2026-00142',
      debtor: 'Bâtiplus SAS',
      paidOn: '2026-11-18',
      amount: 450_000,
      rateBp: 800,
      commission: 36_000,
      live: true,
    },
  ]),
];
const seedTransactions = (): BankTransaction[] => [
  {
    id: 'op-1',
    bookedOn: '2026-12-16',
    amount: 450_000,
    counterparty: 'BATIPLUS SAS',
    text: 'VIREMENT LGR-2026-00142 ECHEANCE 3',
    source: 'FEED',
    status: 'MATCHED',
    version: 3,
    failure: null,
    match: {
      caseId: 'demo',
      reference: 'LGR-2026-00142',
      debtor: 'Bâtiplus SAS',
      kind: 'AUTO',
      mode: 'RECONCILE',
      applyAfter: null,
      decidedBy: null,
      canAct: true,
    },
    proposals: [],
  },
  {
    id: 'op-2',
    bookedOn: '2026-12-16',
    amount: 120_000,
    counterparty: 'GROUPE HELIO',
    text: 'VIREMENT FACTURE 2026-118',
    source: 'FEED',
    status: 'TO_MATCH',
    version: 1,
    failure: null,
    match: null,
    proposals: [
      {
        caseId: 'helio',
        reference: 'LGR-2026-00151',
        debtor: 'Groupe Hélio',
        creditor: 'Médiatel',
        score: 35,
        reasons: ['INSTALLMENT', 'NAME'],
        mode: 'RECORD',
        canAct: true,
      },
    ],
  },
  {
    id: 'op-3',
    bookedOn: '2026-12-15',
    amount: 75_000,
    counterparty: 'M OU MME LEROY',
    text: 'REGLEMENT',
    source: 'FILE',
    status: 'TO_MATCH',
    version: 1,
    failure: null,
    match: null,
    proposals: [],
  },
  {
    id: 'op-4',
    bookedOn: '2026-12-15',
    amount: -3_000,
    counterparty: 'BANQUE',
    text: 'FRAIS DE TENUE DE COMPTE',
    source: 'FEED',
    status: 'TO_MATCH',
    version: 1,
    failure: null,
    match: null,
    proposals: [],
  },
  {
    id: 'op-5',
    bookedOn: '2026-12-14',
    amount: 1_650_000,
    counterparty: 'BATIPLUS',
    text: 'REGLEMENT FACTURES NOVEMBRE',
    source: 'FEED',
    status: 'TO_MATCH',
    version: 1,
    failure: null,
    match: null,
    proposals: [],
  },
];
/** What the rules of pointing find for each credit: the API decides, here a fixed answer. */
const INVOICE_PROPOSALS: Record<string, InvoiceProposal[]> = {
  'op-2': [
    {
      caseId: 'helio',
      caseReference: 'LGR-2026-00151',
      debtor: 'Groupe Hélio',
      creditor: 'Médiatel',
      invoices: [{ id: 'f-helio-118', number: '2026-118', reference: 'LGR-7KQ2MZ9P', dueOn: '2026-10-15', left: 120_000 }],
      rule: 'INVOICE_NUMBER',
      reason: 'EXACT',
      gap: 0,
      sure: true,
      mode: 'RECORD',
      canAct: true,
    },
  ],
  'op-5': [
    {
      caseId: 'demo',
      caseReference: 'LGR-2026-00142',
      debtor: 'Bâtiplus SAS',
      creditor: 'Matériaux Delta',
      invoices: [
        { id: 'f-bati-1', number: 'F-2026-0712', reference: 'LGR-4HXT8WNC', dueOn: '2026-08-31', left: 1_200_000 },
        { id: 'f-bati-2', number: 'F-2026-0748', reference: 'LGR-9PDR3VKA', dueOn: '2026-09-30', left: 450_000 },
      ],
      rule: 'PROPOSAL',
      reason: 'SEVERAL_INVOICES',
      gap: 0,
      sure: false,
      mode: 'RECORD',
      canAct: true,
    },
    {
      caseId: 'bati-2',
      caseReference: 'LGR-2026-00163',
      debtor: 'Bâtiplus SAS',
      creditor: 'Médiatel',
      invoices: [{ id: 'f-bati-3', number: '2026-131', reference: 'LGR-6JYB5QTE', dueOn: '2026-10-31', left: 1_800_000 }],
      rule: 'PROPOSAL',
      reason: 'PARTIAL',
      gap: -150_000,
      sure: false,
      mode: 'RECORD',
      canAct: false,
    },
  ],
};

let switchOn: string | null = '2026-11-01';
let drafts = seedDrafts();
let issued: CommissionData['issued'] = [];
let transactions = seedTransactions();
let connection: BankData['connection'] = {
  id: 'connexion-1',
  provider: 'SIMULATED',
  institution: 'BNP_PARIBAS_BNPAFRPP',
  status: 'ACTIVE',
  link: null,
  consentUntil: '2027-02-28',
  lastSyncedAt: '2026-12-17T06:00:00.000Z',
  failure: null,
};
let matching: BankMatchingMode = 'PROPOSALS';
/** The cases rejected for a credit: `operation:case`. */
let rejected = new Set<string>();
let invoiceNumber = 87;
/** « Pointage des virements » of Paramètres techniques › Banque, for the tests. */
export const setMatching = (mode: BankMatchingMode) => {
  matching = mode;
};
const proposalsOf = (item: BankTransaction) =>
  item.status === 'TO_MATCH' ? (INVOICE_PROPOSALS[item.id] ?? []).filter((proposal) => !rejected.has(`${item.id}:${proposal.caseId}`)) : [];
export const resetAccounting = () => {
  switchOn = '2026-11-01';
  drafts = seedDrafts();
  issued = [];
  transactions = seedTransactions();
  matching = 'PROPOSALS';
  rejected = new Set();
  invoiceNumber = 87;
};

const json = async (request: Request) => request.json().catch(() => undefined);
const find = (params: Info['params']) => transactions.find((item) => item.id === params.id);
const replace = (next: BankTransaction) => (transactions = transactions.map((item) => (item.id === next.id ? next : item)));

export const accountingHandlers = [
  http.get(
    '/api/accounting/commissions',
    guarded(canAccessBilling, () => HttpResponse.json({ switchOn, drafts, issued } satisfies CommissionData)),
  ),
  http.post(
    '/api/accounting/commissions/:id/issue',
    guarded<Info>(canAccessBilling, async ({ request, params }, session) => {
      const parsed = commissionIssue.safeParse(await json(request));
      if (!parsed.success) return invalid();
      const draft = drafts.find((item) => item.id === params.id);
      if (!draft) return notFound();
      if (draft.gross !== parsed.data.expectedGross || draft.count !== parsed.data.expectedLines) return conflict();
      const number = `FA-2026-${String((invoiceNumber += 1)).padStart(4, '0')}`;
      drafts = drafts.filter((item) => item.id !== draft.id);
      issued = [
        { id: `facture-${invoiceNumber}`, number, creditor: draft.creditor, issuedOn: '2026-12-17', gross: draft.gross, lines: draft.count },
        ...issued,
      ];
      audit(session, 'Facture de commission émise');
      return HttpResponse.json({ id: `facture-${invoiceNumber}`, number });
    }),
  ),
  http.get(
    '/api/accounting/switch',
    guarded(canAccessBilling, (_info, session) =>
      HttpResponse.json({
        switchOn,
        setAt: switchOn ? '2026-10-20T09:00:00.000Z' : null,
        setBy: switchOn ? 'Marie Dubreuil' : null,
        earliest: '2026-10-31',
        latest: drafts.length || issued.length ? '2026-11-04' : null,
        invoiced: drafts.length > 0 || issued.length > 0,
        canChange: session.role === 'DIRECTOR',
      } satisfies CommissionSwitch),
    ),
  ),
  http.put(
    '/api/accounting/switch',
    guarded<Info>(canAccessBilling, async ({ request }, session) => {
      if (session.role !== 'DIRECTOR') return HttpResponse.json({ code: 'FORBIDDEN' }, { status: 403 });
      const parsed = commissionSwitchBody.safeParse(await json(request));
      if (!parsed.success) return invalid();
      if (parsed.data.expected !== switchOn) return conflict();
      switchOn = parsed.data.switchOn;
      audit(session, switchOn ? 'Date de bascule de la commission fixée' : 'Date de bascule de la commission retirée');
      return done();
    }),
  ),
  http.get(
    '/api/accounting/bank',
    guarded(canAccessBilling, () => HttpResponse.json({ connection, provider: 'SIMULATED', matching, imports: 1, transactions } satisfies BankData)),
  ),
  http.post(
    '/api/accounting/bank/connection',
    guarded<Info>(canAccessBilling, async ({ request }) => {
      const parsed = bankConnectBody.safeParse(await json(request));
      if (!parsed.success) return invalid();
      if (connection && (connection.status === 'ACTIVE' || connection.status === 'PENDING')) return conflict();
      connection = {
        id: `connexion-${Date.now()}`,
        provider: 'SIMULATED',
        institution: parsed.data.institution,
        status: 'PENDING',
        link: `${window.location.origin}/comptabilite?onglet=banque`,
        consentUntil: null,
        lastSyncedAt: null,
        failure: null,
      };
      return done();
    }),
  ),
  http.post(
    '/api/accounting/bank/disconnection',
    guarded<Info>(canAccessBilling, async ({ request }) => {
      const parsed = bankDisconnectBody.safeParse(await json(request));
      if (!parsed.success) return invalid();
      if (connection?.id !== parsed.data.connectionId) return conflict();
      connection = { ...connection, status: 'REVOKED', link: null };
      return done();
    }),
  ),
  http.post(
    '/api/accounting/bank/imports',
    guarded(canAccessBilling, () => HttpResponse.json({ added: 0, duplicates: transactions.length })),
  ),
  http.post(
    '/api/accounting/bank/transactions/:id/match',
    guarded<Info>(canAccessBilling, async ({ request, params }, session) => {
      const parsed = bankMatchBody.safeParse(await json(request));
      if (!parsed.success) return invalid();
      const item = find(params);
      if (!item) return notFound();
      if (item.status !== 'TO_MATCH' || item.version !== parsed.data.version || item.amount !== parsed.data.expectedAmount) return conflict();
      const proposal = item.proposals.find((candidate) => candidate.caseId === parsed.data.caseId);
      const applyAfter = new Date(Date.now() + 60_000).toISOString();
      replace({
        ...item,
        status: 'PENDING',
        version: item.version + 1,
        match: {
          caseId: parsed.data.caseId,
          reference: proposal?.reference ?? 'LGR-2026-00142',
          debtor: proposal?.debtor ?? null,
          kind: 'MANUAL',
          mode: parsed.data.mode,
          applyAfter,
          decidedBy: `${session.firstName} ${session.lastName}`,
          canAct: true,
        },
        proposals: [],
      });
      audit(session, 'Crédit du compte dédié associé à un dossier');
      return HttpResponse.json({ applyAfter });
    }),
  ),
  http.post(
    '/api/accounting/bank/transactions/:id/undo',
    guarded<Info>(canAccessBilling, async ({ request, params }) => {
      const parsed = bankVersionBody.safeParse(await json(request));
      if (!parsed.success) return invalid();
      const item = find(params);
      if (!item) return notFound();
      if (item.status !== 'PENDING' || item.version !== parsed.data.version) return conflict();
      const seeded = seedTransactions().find((candidate) => candidate.id === item.id);
      replace({ ...item, status: 'TO_MATCH', version: item.version + 1, match: null, proposals: seeded?.proposals ?? [] });
      return done();
    }),
  ),
  http.get(
    '/api/accounting/bank/proposals',
    guarded(canAccessBilling, () =>
      matching === 'OFF'
        ? conflict('BANK_MATCHING_OFF')
        : HttpResponse.json({
            matching,
            tolerance: 500,
            credits: transactions
              .filter((item) => item.status === 'TO_MATCH' && item.amount > 0)
              .map(({ id, bookedOn, amount, counterparty, text, version, ...item }) => {
                const proposals = proposalsOf({ id, bookedOn, amount, counterparty, text, version, ...item });
                return { id, bookedOn, amount, counterparty, text, version, status: proposals.length ? 'PROPOSED' : 'UNIDENTIFIED', proposals };
              }),
          } satisfies BankProposals),
    ),
  ),
  http.post(
    '/api/accounting/bank/transactions/:id/proposals/accept',
    guarded<Info>(canAccessBilling, async ({ request, params }, session) => {
      if (matching === 'OFF') return conflict('BANK_MATCHING_OFF');
      const parsed = bankAcceptBody.safeParse(await json(request));
      if (!parsed.success) return invalid();
      const item = find(params);
      if (!item) return notFound();
      const proposal = proposalsOf(item).find((candidate) => candidate.caseId === parsed.data.caseId);
      if (!proposal || item.version !== parsed.data.version || item.amount !== parsed.data.expectedAmount) return conflict();
      const applyAfter = new Date(Date.now() + 60_000).toISOString();
      replace({
        ...item,
        status: 'PENDING',
        version: item.version + 1,
        match: {
          caseId: proposal.caseId,
          reference: proposal.caseReference,
          debtor: proposal.debtor,
          kind: 'MANUAL',
          mode: parsed.data.mode,
          applyAfter,
          decidedBy: `${session.firstName} ${session.lastName}`,
          canAct: true,
        },
        proposals: [],
      });
      audit(session, 'Crédit du compte dédié associé à un dossier');
      return HttpResponse.json({ applyAfter });
    }),
  ),
  http.post(
    '/api/accounting/bank/transactions/:id/proposals/reject',
    guarded<Info>(canAccessBilling, async ({ request, params }, session) => {
      if (matching === 'OFF') return conflict('BANK_MATCHING_OFF');
      const parsed = bankRejectBody.safeParse(await json(request));
      if (!parsed.success) return invalid();
      const item = find(params);
      if (!item) return notFound();
      if (item.status !== 'TO_MATCH' || item.version !== parsed.data.version) return conflict();
      rejected.add(`${item.id}:${parsed.data.caseId}`);
      replace({ ...item, version: item.version + 1 });
      audit(session, 'Proposition de pointage rejetée');
      return done();
    }),
  ),
  http.post(
    '/api/accounting/bank/sync',
    guarded(canAccessBilling, () => (matching === 'OFF' ? conflict('BANK_MATCHING_OFF') : HttpResponse.json({ queued: true }, { status: 202 }))),
  ),
  http.get(
    '/api/accounting/bank/export',
    guarded<Info>(canAccessBilling, ({ request }, session) => {
      if (matching === 'OFF') return conflict('BANK_MATCHING_OFF');
      const parsed = bankExportQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
      if (!parsed.success || parsed.data.to < parsed.data.from) return invalid();
      audit(session, 'Rapprochement bancaire exporté');
      return new HttpResponse('\ufeffDate;Montant;Émetteur\r\n', {
        headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="rapprochement-2026-12-18.csv"' },
      });
    }),
  ),
  ...(['out-of-scope', 'restore'] as const).map((action) =>
    http.post(
      `/api/accounting/bank/transactions/:id/${action}`,
      guarded<Info>(canAccessBilling, async ({ request, params }) => {
        const parsed = bankVersionBody.safeParse(await json(request));
        if (!parsed.success) return invalid();
        const item = find(params);
        if (!item) return notFound();
        const from = action === 'out-of-scope' ? 'TO_MATCH' : 'OUT_OF_SCOPE';
        if (item.status !== from || item.version !== parsed.data.version) return conflict();
        replace({ ...item, status: action === 'out-of-scope' ? 'OUT_OF_SCOPE' : 'TO_MATCH', version: item.version + 1 });
        return done();
      }),
    ),
  ),
];
