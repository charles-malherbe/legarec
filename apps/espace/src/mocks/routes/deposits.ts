import type { DepositItem, ImportReport } from '@legarec/contracts';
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
export const resetDeposits = () => {
  waiting = [...DEMO];
  imports = [];
};
export const depositsWaiting = () => waiting.length;

const validates = () => {
  const session = currentSession();
  return session?.role === 'DIRECTOR' || session?.role === 'COLLECTION_MANAGER';
};

const director = () => currentSession()?.role === 'DIRECTOR';

export const depositHandlers = [
  // The same answers as the API: the file read for the creditor chosen, then each debtor opened at once.
  http.post('/api/imports/creditors/:id', ({ params, request }) => {
    if (!director()) return forbidden();
    if (!/csv|spreadsheet|excel|text\/plain/u.test(request.headers.get('content-type') ?? '')) return HttpResponse.json({ code: 'UNREADABLE' }, { status: 422 });
    const report: ImportReport = {
      id: `imp-${imports.length + 1}`,
      lines: 24,
      valid: 22,
      total: 4831000,
      contacts: 3,
      errors: [
        { line: 7, message: 'Échéance manquante pour la facture MD-73102' },
        { line: 19, message: 'Montant illisible (« 1.2OO,00 »)' },
      ],
    };
    imports = [...imports, { ...report, creditorId: String(params.id) }];
    return HttpResponse.json(report);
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
