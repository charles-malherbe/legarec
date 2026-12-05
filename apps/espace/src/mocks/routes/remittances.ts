import { canAccessBilling, monthlyReportName, staffStatementBody, type RemittanceClawback, type RemittanceLine, type RemittanceRow } from '@legarec/contracts';
import { http, HttpResponse } from 'msw';
import { audit } from '../audit';
import { done, guarded, notFound } from '../http';
import { CREDITORS } from './creditors';

type Info = { request: Request; params: Record<string, string | readonly string[] | undefined> };
const UNTIL = '2026-11-20';
const row = (
  creditorId: string,
  creditor: string,
  payments: number,
  collected: number,
  feesNet: number,
  state: RemittanceRow['state'],
  account: string | null,
): RemittanceRow => {
  const feesVat = Math.round(feesNet * 0.2);
  return {
    creditorId,
    creditor,
    state,
    payments,
    collected,
    feesNet,
    feesVat,
    feesGross: feesNet + feesVat,
    credits: 0,
    clawbacks: 0,
    toPay: Math.max(collected - feesNet - feesVat, 0),
    accountId: account ? `compte-${creditorId}` : null,
    account,
    invoice: null,
    reason: null,
  };
};
/** Fictitious batch, the creditors of the demonstration (docs/propositions, écran 3). */
const seed = (): RemittanceRow[] => [
  // A cheque of 1 200 € unpaid after the batch paid on 15/11/2026: taken back from this one (question 297).
  { ...row('md', 'Matériaux Delta', 4, 2490200, 203716, 'READY', 'FR76 •••• 4521'), clawbacks: 120_000, toPay: 2490200 - 203716 - 40743 - 120_000 },
  row('er', 'Énergies Rhône', 17, 4264366, 298506, 'READY', 'FR76 •••• 8830'),
  row('mt', 'Médiatel', 9, 1825000, 167250, 'READY', 'FR76 •••• 1107'),
  row('ta', 'TransAlp Leasing', 5, 1260000, 126000, 'NO_ACCOUNT', null),
  row('ch', 'Crédit Horizon', 1, 9400, 1128, 'BELOW_MINIMUM', 'FR76 •••• 2093'),
];
/** Debtors of the demonstration (maquette/donnees-demo/Dossiers.json). */
const DEBTORS = [
  'Bâtiplus SAS',
  'Groupe Hélio',
  'Garage Valmont',
  'Nordis Logistique',
  'Atelier Mistral',
  'Cabinet Orsay',
  'Fromagerie Durand',
  'Imprimerie Castel',
];
/** « Détail des encaissements »: as many payments as the row counts, adding up to its amounts (the API reads them in SQL). */
const linesOf = (row: RemittanceRow, validated: boolean): RemittanceLine[] => {
  const seedOf = [...row.creditorId].reduce((sum, letter) => sum + letter.charCodeAt(0), 0);
  return Array.from({ length: row.payments }, (_item, index) => {
    const last = index === row.payments - 1;
    const share = (total: number) => (last ? total - Math.floor(total / row.payments) * (row.payments - 1) : Math.floor(total / row.payments));
    return {
      kind: 'PAYMENT' as const,
      on: `2026-11-${String(2 + ((seedOf + index * 3) % 17)).padStart(2, '0')}`,
      reference: `LGR-2026-${String(1000 + ((seedOf * 7 + index * 13) % 900)).padStart(5, '0')}`,
      externalReference: null,
      debtor: DEBTORS[(seedOf + index) % DEBTORS.length]!,
      method: index % 3 === 2 ? ('CHEQUE' as const) : ('TRANSFER' as const),
      amount: share(row.collected),
      feeNet: share(row.feesNet),
      feeVat: validated ? share(row.feesVat) : null,
    };
  }).sort((a, b) => (a.on ?? '').localeCompare(b.on ?? ''));
};
interface Batch {
  id: string;
  until: string;
  status: 'VALIDATED' | 'PAID';
  total: number;
  transfers: number;
  validatedAt: string;
  validatedBy: string;
  paidOn: string | null;
  rows: RemittanceRow[];
}
/** The batch paid on 15/11/2026, whose invoices FA-2026-0116 and 0117 are those of the Facturation screen (mocks/routes/creditNotes.ts). */
const paidBatch = (): Batch => {
  const rows = [
    { ...row('er', 'Énergies Rhône', 17, 10_105_500, 820_440, 'PAID', 'FR76 •••• 8830'), invoice: 'FA-2026-0117' },
    { ...row('md', 'Matériaux Delta', 12, 5_459_000, 442_720, 'PAID', 'FR76 •••• 4521'), invoice: 'FA-2026-0116' },
  ];
  return {
    id: 'lot-2026-11-02',
    until: '2026-11-01',
    status: 'PAID',
    total: rows.reduce((sum, item) => sum + item.toPay, 0),
    transfers: rows.length,
    validatedAt: '2026-11-02T09:00:00.000Z',
    validatedBy: 'Camille Laurent',
    paidOn: '2026-11-15',
    rows,
  };
};
/** The reprise of Matériaux Delta: a cheque remitted with FA-2026-0116, unpaid since (question 297). */
const seedClawbacks = (): RemittanceClawback[] => [
  {
    id: 'reprise-md-1',
    creditorId: 'md',
    creditor: 'Matériaux Delta',
    reference: 'LGR-2026-01218',
    cheque: '0004512',
    bouncedOn: '2026-11-18',
    amount: 120_000,
    feeNet: 9_600,
    feeVat: 1_920,
    remittedOn: '2026-11-15',
    invoiceId: 'FA-2026-0116',
    invoice: 'FA-2026-0116',
    takenOn: null,
  },
];
let clawbacks = seedClawbacks();
let draft = seed();
let batches: Batch[] = [paidBatch()];
/** The statement in PDF asked by each colleague, served once. */
const statements = new Map<string, { id: string; from: string; to: string; batchId?: string }>();
let statementCount = 0;
export const resetRemittances = () => {
  statements.clear();
  clawbacks = seedClawbacks();
  draft = seed();
  batches = [paidBatch()];
};

export const remittanceHandlers = [
  // The statement of a creditor in PDF: written at once here; the API has the worker write it, and serves it once.
  http.post(
    '/api/remittances/statements',
    guarded<Info>(canAccessBilling, async ({ request }, session) => {
      const parsed = staffStatementBody.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const { creditorId, batchId } = parsed.data;
      // With a batch: the remittance of this creditor in it (« Relevé de reversement »).
      const rows = batchId ? (batches.find((batch) => batch.id === batchId)?.rows ?? []) : [...draft, ...batches.flatMap((batch) => batch.rows)];
      // Without a batch, any creditor known (the monthly report of its page, question 274), as the API.
      if (
        batchId
          ? !rows.some((item) => item.creditorId === creditorId && (item.state === 'READY' || item.state === 'PAID'))
          : !CREDITORS.some((item) => item.id === creditorId) && !rows.some((item) => item.creditorId === creditorId)
      )
        return notFound();
      const made = { id: `releve-${(statementCount += 1)}`, from: parsed.data.from, to: parsed.data.to, batchId };
      statements.set(session.userId, made);
      return HttpResponse.json({ id: made.id });
    }),
  ),
  http.get(
    '/api/remittances/statements/:id/file',
    guarded<Info>(canAccessBilling, ({ params }, session) => {
      const asked = statements.get(session.userId);
      if (!asked || asked.id !== params.id) return notFound();
      statements.delete(session.userId);
      audit(session, asked.batchId ? 'Relevé de reversement téléchargé' : 'Relevé PDF d’un créancier téléchargé', 'ADMINISTRATIVE');
      // Named as the API names it: a whole month is the monthly report of the creditor.
      const name = asked.batchId
        ? `releve-reversement-${asked.to}.pdf`
        : monthlyReportName(asked.from, asked.to)
          ? `rapport-mensuel-${asked.from.slice(0, 7)}.pdf`
          : `releve-${asked.from}-au-${asked.to}.pdf`;
      return new HttpResponse('%PDF-1.4\n%%EOF\n', {
        headers: { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${name}"` },
      });
    }),
  ),
  http.get(
    '/api/remittances/draft',
    guarded(canAccessBilling, () => {
      const ready = draft.filter((item) => item.state === 'READY');
      return HttpResponse.json({ until: UNTIL, rows: draft, total: ready.reduce((sum, item) => sum + item.toPay, 0), transfers: ready.length });
    }),
  ),
  http.post(
    '/api/remittances',
    guarded<Info>(canAccessBilling, async ({ request }, session) => {
      const body = (await request.json()) as { expected: { creditorId: string; toPay: number }[]; retained: { creditorId: string; reason: string }[] };
      const kept = new Set(body.retained.map((item) => item.creditorId));
      const ready = draft.filter((item) => item.state === 'READY' && !kept.has(item.creditorId));
      const same =
        ready.length === body.expected.length &&
        ready.every((item) => body.expected.some((wanted) => wanted.creditorId === item.creditorId && wanted.toPay === item.toPay));
      if (!same) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      const id = crypto.randomUUID();
      const rows = draft
        .filter((item) => item.state === 'READY')
        .map((item, index) =>
          kept.has(item.creditorId)
            ? { ...item, state: 'RETAINED' as const, reason: body.retained.find((entry) => entry.creditorId === item.creditorId)!.reason }
            : { ...item, invoice: `FA-2026-${String(118 + index).padStart(4, '0')}` },
        );
      batches = [
        {
          id,
          until: UNTIL,
          status: 'VALIDATED',
          total: ready.reduce((sum, item) => sum + item.toPay, 0),
          transfers: ready.length,
          validatedAt: '2026-11-21T09:00:00.000Z',
          validatedBy: 'Camille Laurent',
          paidOn: null,
          rows,
        },
        ...batches,
      ];
      draft = draft.filter((item) => item.state !== 'READY' || kept.has(item.creditorId));
      // The reprises of the creditors remitted are taken back by this batch.
      clawbacks = clawbacks.map((item) =>
        item.takenOn === null && ready.some((entry) => entry.creditorId === item.creditorId) ? { ...item, takenOn: '2026-11-21' } : item,
      );
      audit(session, 'Lot de reversements validé', 'ADMINISTRATIVE');
      return HttpResponse.json({ id });
    }),
  ),
  http.get(
    '/api/remittances',
    guarded(canAccessBilling, () => HttpResponse.json({ items: batches.map(({ rows: _rows, ...batch }) => batch) })),
  ),
  http.get(
    '/api/remittances/clawbacks',
    guarded(canAccessBilling, () => HttpResponse.json({ items: clawbacks })),
  ),
  http.get(
    '/api/remittances/draft/:creditorId/lines',
    guarded<Info>(canAccessBilling, ({ params }) => {
      const found = draft.find((item) => item.creditorId === params.creditorId);
      return HttpResponse.json({ creditorId: params.creditorId, lines: found ? linesOf(found, false) : [] });
    }),
  ),
  http.get(
    '/api/remittances/:id/lines/:creditorId',
    guarded<Info>(canAccessBilling, ({ params }) => {
      const found = batches
        .find((item) => item.id === params.id)
        ?.rows.find((item) => item.creditorId === params.creditorId && (item.state === 'READY' || item.state === 'PAID'));
      return found ? HttpResponse.json({ creditorId: params.creditorId, lines: linesOf(found, true) }) : notFound();
    }),
  ),
  http.get(
    '/api/remittances/:id',
    guarded<Info>(canAccessBilling, ({ params }) => {
      const batch = batches.find((item) => item.id === params.id);
      return batch ? HttpResponse.json(batch) : notFound();
    }),
  ),
  http.post(
    '/api/remittances/:id/paid',
    guarded<Info>(canAccessBilling, async ({ params, request }, session) => {
      const batch = batches.find((item) => item.id === params.id);
      if (!batch) return notFound();
      const { paidOn, expectedTotal } = (await request.json()) as { paidOn: string; expectedTotal: number };
      if (batch.status !== 'VALIDATED' || batch.total !== expectedTotal) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      batches = batches.map((item) =>
        item.id === batch.id
          ? { ...item, status: 'PAID', paidOn, rows: item.rows.map((entry) => (entry.state === 'READY' ? { ...entry, state: 'PAID' as const } : entry)) }
          : item,
      );
      audit(session, 'Reversements marqués comme versés', 'ADMINISTRATIVE');
      return done();
    }),
  ),
];
