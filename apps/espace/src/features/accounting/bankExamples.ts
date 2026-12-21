import { daysLater, type BankData, type BankProposals, type BankTransaction, type InvoiceProposal } from '@legarec/contracts';

/**
 * The examples of Comptabilité › Banque: what the simulations serve in development, and what the page shows in production
 * while the reading is « Simulé » and nothing was imported (19/12/2026, `demo` of the API). Fictitious debtors of
 * maquette/donnees-demo, never a case of the firm.
 */
/** The last day with operations is `last`. */
export const bankExamples = (last: string): BankTransaction[] => [
  {
    id: 'op-1',
    bookedOn: last,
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
    bookedOn: last,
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
    bookedOn: daysLater(last, -1),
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
    bookedOn: daysLater(last, -1),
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
    bookedOn: daysLater(last, -2),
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
/** What the rules of pointing find for each credit: a fixed answer, where the API decides. */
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
  'op-6': [
    {
      caseId: 'verne',
      caseReference: 'LGR-2026-00177',
      debtor: 'Ateliers Verne',
      creditor: 'Matériaux Delta',
      invoices: [{ id: 'f-verne-204', number: '2026-204', reference: 'LGR-3WFC6LXS', dueOn: '2026-10-20', left: 98_000 }],
      rule: 'INVOICE_NUMBER',
      reason: 'EXACT',
      gap: 0,
      sure: true,
      mode: 'RECORD',
      canAct: true,
    },
  ],
};

/** The proposals of a credit, without the cases rejected for it (`operation:case`). */
export const proposalsFor = (item: BankTransaction, rejected: ReadonlySet<string>): InvoiceProposal[] =>
  item.status === 'TO_MATCH' ? (INVOICE_PROPOSALS[item.id] ?? []).filter((proposal) => !rejected.has(`${item.id}:${proposal.caseId}`)) : [];
export const creditsOf = (transactions: readonly BankTransaction[], rejected: ReadonlySet<string>): BankProposals['credits'] =>
  transactions
    .filter((item) => item.status === 'TO_MATCH' && item.amount > 0)
    .map((item) => {
      const { id, bookedOn, amount, counterparty, text, version } = item;
      const proposals = proposalsFor(item, rejected);
      return { id, bookedOn, amount, counterparty, text, version, status: proposals.length ? ('PROPOSED' as const) : ('UNIDENTIFIED' as const), proposals };
    });

/** The credit that « Synchroniser maintenant » brings, once. */
const arrived = (today: string): BankTransaction => ({
  id: 'op-6',
  bookedOn: today,
  amount: 98_000,
  counterparty: 'ATELIERS VERNE',
  text: 'VIREMENT FACTURE 2026-204',
  source: 'FEED',
  status: 'TO_MATCH',
  version: 1,
  failure: null,
  match: null,
  proposals: [],
});
/** The cases « Associer à un autre dossier » offers in the demonstration: never a search among those of the firm. */
export const EXAMPLE_CASES = [
  { id: 'demo', reference: 'LGR-2026-00142', debtor: 'Bâtiplus SAS' },
  { id: 'helio', reference: 'LGR-2026-00151', debtor: 'Groupe Hélio' },
];

export interface BankDemoState {
  connection: BankData['connection'];
  transactions: BankTransaction[];
  rejected: ReadonlySet<string>;
}
const connected = (institution: string, today: string, now: string): BankData['connection'] => ({
  id: 'connexion-demo',
  provider: 'SIMULATED',
  institution,
  status: 'ACTIVE',
  link: null,
  consentUntil: daysLater(today, 90),
  lastSyncedAt: now,
  failure: null,
});
export const bankDemo = (today: string, now: string): BankDemoState => ({
  connection: connected('BANQUE_POPULAIRE_CCBPFRPP', today, now),
  transactions: bankExamples(daysLater(today, -1)),
  rejected: new Set(),
});

export interface BankDemoChange {
  path: string;
  body: Record<string, unknown>;
  today: string;
  /** The moment of the change, and the one it is applied at (ISO). */
  now: string;
  applyAfter: string;
  by: string;
}
/** What the API would do of a change of the page, on the examples alone: nothing is sent, nothing is kept. */
export function changeDemo(state: BankDemoState, { path, body, today, now, applyAfter, by }: BankDemoChange): BankDemoState {
  if (path === '/accounting/bank/connection') return { ...state, connection: connected(String(body.institution), today, now) };
  if (path === '/accounting/bank/disconnection') return { ...state, connection: state.connection && { ...state.connection, status: 'REVOKED' } };
  if (path === '/accounting/bank/sync')
    return {
      ...state,
      connection: state.connection && { ...state.connection, lastSyncedAt: now },
      transactions: state.transactions.some((item) => item.id === 'op-6') ? state.transactions : [arrived(today), ...state.transactions],
    };
  const [, id = '', action] = /^\/accounting\/bank\/transactions\/([^/]+)\/(.+)$/u.exec(path) ?? [];
  const on = (change: (item: BankTransaction) => Partial<BankTransaction>) =>
    state.transactions.map((item) => (item.id === id ? { ...item, ...change(item), version: item.version + 1 } : item));
  const caseId = String(body.caseId);
  if (action === 'proposals/reject') return { ...state, rejected: new Set([...state.rejected, `${id}:${caseId}`]), transactions: on(() => ({})) };
  if (action === 'out-of-scope') return { ...state, transactions: on(() => ({ status: 'OUT_OF_SCOPE' })) };
  if (action === 'restore' || action === 'undo')
    return {
      ...state,
      transactions: on(() => ({ status: 'TO_MATCH', match: null, proposals: bankExamples(today).find((item) => item.id === id)?.proposals ?? [] })),
    };
  if (action !== 'match' && action !== 'proposals/accept') return state;
  return {
    ...state,
    transactions: on((item) => {
      const pointed = proposalsFor(item, state.rejected).find((proposal) => proposal.caseId === caseId);
      const known = EXAMPLE_CASES.find((example) => example.id === caseId);
      return {
        status: 'PENDING',
        proposals: [],
        match: {
          caseId,
          reference: pointed?.caseReference ?? known?.reference ?? '',
          debtor: pointed?.debtor ?? known?.debtor ?? null,
          kind: 'MANUAL',
          mode: body.mode === 'RECONCILE' ? 'RECONCILE' : 'RECORD',
          applyAfter,
          decidedBy: by,
          canAct: true,
        },
      };
    }),
  };
}
/** What was due by `now` is applied, as the worker does a minute later. */
export const settleDemo = (state: BankDemoState, now: string): BankDemoState => ({
  ...state,
  transactions: state.transactions.map((item) =>
    item.status === 'PENDING' && item.match?.applyAfter && item.match.applyAfter <= now ? { ...item, status: 'MATCHED', version: item.version + 1 } : item,
  ),
});
