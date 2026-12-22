import { ADDED_IMPORT_COLUMNS, IMPORT_COLUMNS, type DepositItem, type ImportColumn, type ImportReport, directs } from '@legarec/contracts';
import { http, HttpResponse } from 'msw';
import { done, forbidden, notFound } from '../http';
import { currentSession } from '../state';

/** Claims deposited by creditors, waiting for the Director or the manager (question 155): the same answers as the API. */
const DEMO: DepositItem[] = [
  {
    id: 'dep-1',
    creditorId: 'md',
    creditor: 'Matériaux Delta',
    debtor: 'Menuiserie Arnal',
    identifier: 'SIRET 512 334 871 00088',
    address: '18 chemin des Scieurs, 38500 Voiron',
    email: 'compta@arnal.example',
    phone: '04 76 00 00 21',
    otherEmails: ['direction@arnal.example'],
    otherPhones: ['06 12 34 56 78'],
    invoices: [
      { number: 'MA-1042', issuedOn: '2026-08-28', dueOn: '2026-09-27', amount: 486000 },
      { number: 'MA-1077', issuedOn: '2026-09-15', dueOn: '2026-10-15', amount: 129000 },
    ],
    total: 615000,
    files: 2,
    depositedOn: '2026-11-24',
  },
  {
    id: 'dep-2',
    creditorId: 'er',
    creditor: 'Énergies Rhône',
    debtor: 'Studio Pixelia',
    identifier: 'Particulier',
    address: '3 rue des Arts, 75011 Paris',
    email: '',
    phone: '',
    otherEmails: [],
    otherPhones: [],
    invoices: [{ number: 'ER-2290', issuedOn: '2026-09-01', dueOn: '2026-10-01', amount: 98000 }],
    total: 98000,
    files: 0,
    depositedOn: '2026-11-25',
  },
];
let waiting = [...DEMO];
/** The Director's imports read and not yet confirmed (30/11/2026). */
let imports: (ImportReport & { creditorId: string })[] = [];
/** The proposals of the assistant for the columns of an import (06/12/2026), by import. */
let proposals: { id: string; importId: string; at: string; decision: 'PENDING' | 'ACCEPTED' | 'IGNORED'; columns: Record<ImportColumn, string | null> }[] = [];
export const resetDeposits = () => {
  waiting = [...DEMO];
  imports = [];
  proposals = [];
};
/** What the assistant would propose, in the simulation: by the words of the names of the columns. */
const WORDS: Record<ImportColumn, RegExp> = {
  debiteur: /client|débiteur|debiteur|raison|nom/iu,
  siret: /siret/iu,
  email: /mail/iu,
  telephone: /t[ée]l/iu,
  adresse: /adresse/iu,
  code_postal: /postal|^cp$/iu,
  ville: /ville|commune/iu,
  numero_facture: /n°|num[ée]ro|facture/iu,
  date_emission: /[ée]mis|[ée]mission/iu,
  date_echeance: /[ée]ch[ée]ance/iu,
  montant_ttc: /montant|ttc|total/iu,
};
const proposedFor = (headers: string[]) => {
  const left = [...headers];
  return Object.fromEntries(
    IMPORT_COLUMNS.map((column) => {
      const found = left.find((name) => WORDS[column].test(name));
      if (found) left.splice(left.indexOf(found), 1);
      return [column, found ?? null];
    }),
  ) as Record<ImportColumn, string | null>;
};
const REPORT = {
  lines: 24,
  valid: 22,
  total: 4831000,
  contacts: 3,
  errors: [
    { line: 7, message: 'Échéance manquante pour la facture MD-73102' },
    { line: 19, message: 'Montant illisible (« 1.2OO,00 »)' },
  ],
};
export const depositsWaiting = () => waiting.length;

const validates = () => {
  const session = currentSession();
  return directs(session?.role) || session?.role === 'COLLECTION_MANAGER';
};

const director = () => directs(currentSession()?.role);

export const depositHandlers = [
  // The same answers as the API: the file read for the creditor chosen, then each debtor opened at once.
  http.post('/api/imports/creditors/:id', async ({ params, request }) => {
    if (!director()) return forbidden();
    const type = request.headers.get('content-type') ?? '';
    if (!/csv|spreadsheet|excel|text\/plain/u.test(type)) return HttpResponse.json({ code: 'UNREADABLE' }, { status: 422 });
    const id = `imp-${imports.length + 1}`;
    // A CSV without the columns of the model: its columns, to choose which is which (06/12/2026).
    const first = /csv|text\/plain/u.test(type) ? ((await request.text()).replace(/^\uFEFF/u, '').split(/\r?\n/u, 1)[0] ?? '') : '';
    const headers = first
      .split(first.includes(';') ? ';' : ',')
      .map((name) => name.trim())
      .filter(Boolean);
    const missing = first ? IMPORT_COLUMNS.filter((column) => !ADDED_IMPORT_COLUMNS.has(column) && !headers.some((name) => name.toLowerCase() === column)) : [];
    const report: ImportReport = missing.length
      ? {
          id,
          lines: 0,
          valid: 0,
          total: 0,
          contacts: 0,
          errors: [{ line: 1, message: `Colonnes manquantes : ${missing.join(', ')}` }],
          headers,
          missing,
          aiColumns: true,
        }
      : { id, ...REPORT };
    imports = [...imports, { ...report, creditorId: String(params.id) }];
    return HttpResponse.json(report);
  }),
  http.post('/api/imports/:id/columns', async ({ params, request }) => {
    if (!director()) return forbidden();
    const found = imports.find((item) => item.id === params.id);
    if (!found?.headers) return notFound();
    const { columns } = (await request.json()) as { columns: Record<string, string | null> };
    if (Object.values(columns).some((name) => name && !found.headers?.includes(name)))
      return HttpResponse.json({ code: 'INVALID', fields: ['columns'] }, { status: 422 });
    const read: ImportReport & { creditorId: string } = { ...found, ...REPORT, missing: IMPORT_COLUMNS.filter((column) => !columns[column]) };
    imports = imports.map((item) => (item === found ? read : item));
    const { creditorId: _creditor, ...report } = read;
    return HttpResponse.json(report);
  }),
  http.post('/api/imports/:id/ai-columns', ({ params }) => {
    if (!director()) return forbidden();
    const found = imports.find((item) => item.id === params.id);
    if (!found?.headers) return notFound();
    proposals = [
      ...proposals,
      { id: `aic-${proposals.length + 1}`, importId: found.id, at: new Date().toISOString(), decision: 'PENDING', columns: proposedFor(found.headers) },
    ];
    return done();
  }),
  http.get('/api/imports/:id/ai-columns', ({ params }) => {
    if (!director()) return forbidden();
    const last = proposals.filter((item) => item.importId === params.id).at(-1);
    return HttpResponse.json({ proposal: last ? { id: last.id, at: last.at, outcome: 'SUGGESTED', decision: last.decision, columns: last.columns } : null });
  }),
  http.post('/api/imports/ai-columns/:id/decision', async ({ params, request }) => {
    if (!director()) return forbidden();
    const found = proposals.find((item) => item.id === params.id);
    if (!found) return notFound();
    if (found.decision !== 'PENDING') return HttpResponse.json({ code: 'DECIDED' }, { status: 409 });
    found.decision = ((await request.json()) as { decision: 'ACCEPTED' | 'IGNORED' }).decision;
    return done();
  }),
  http.post('/api/imports/:id/confirm', async ({ params, request }) => {
    if (!director()) return forbidden();
    const report = imports.find((item) => item.id === params.id);
    if (!report) return notFound();
    const { expected } = (await request.json()) as { expected: number };
    if (expected !== report.valid) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
    imports = imports.filter((item) => item !== report);
    return HttpResponse.json({ created: report.valid, pending: report.errors.length });
  }),
  http.get('/api/deposits', () => (validates() ? HttpResponse.json({ items: waiting, count: waiting.length }) : forbidden())),
  http.post('/api/deposits/:id/accept', async ({ params, request }) => {
    if (!validates()) return forbidden();
    const found = waiting.find((item) => item.id === params.id);
    if (!found) return notFound();
    const { expectedTotal } = (await request.json()) as { expectedTotal: number };
    if (expectedTotal !== found.total) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
    waiting = waiting.filter((item) => item.id !== found.id);
    // The demo case stands for the one opened.
    return HttpResponse.json({ caseId: 'demo' });
  }),
  http.post('/api/deposits/:id/refuse', async ({ params, request }) => {
    if (!validates()) return forbidden();
    const found = waiting.find((item) => item.id === params.id);
    if (!found) return notFound();
    const { reason } = (await request.json()) as { reason: string };
    if (reason.trim().length < 5) return HttpResponse.json({ code: 'INVALID', fields: ['reason'] }, { status: 422 });
    waiting = waiting.filter((item) => item.id !== found.id);
    return done();
  }),
];
