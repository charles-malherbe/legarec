/** Invented answers, shown in the documentation; a test checks each one against the schema of its route. */
const item = {
  id: '0199f0c2-6b1e-7c3a-9d54-2f8a1b7c4e10',
  reference: 'LGR-2026-00999',
  debtor: 'Société Exemple',
  identifier: 'SIRET 000 000 000 00000',
  creditorId: '0199f0c2-1a2b-7d4e-8f60-7a9b3c5d1e20',
  creditor: 'Créancier Exemple',
  status: 'REMINDER',
  statusLabel: 'En relance',
  principalLeft: 125_000,
  daysLate: 42,
  officer: null,
};
const amounts = { principal: 125_000, interest: 1_520, fees: 4_000, total: 130_520, paid: 0, left: 130_520 };
const creditor = { id: item.creditorId, name: item.creditor, siren: '000 000 000', debtors: 12, invoices: 31, outstanding: 4_250_000, recovered: 1_830_000 };

export const EXAMPLES: Record<string, { body?: unknown; answer: unknown }> = {
  'GET /open/account': { answer: { firm: 'Legarec', key: 'Logiciel comptable', expires: '2027-03-26', owner: 'Camille EXEMPLE' } },
  'POST /open/cases/search': { body: { query: 'Société Exemple', page: 1 }, answer: { total: 1, page: 1, pages: 1, items: [item] } },
  'GET /open/cases/{id}': {
    answer: {
      ...item,
      creditorRef: 'CLI-0042',
      amounts,
      invoices: [
        { id: '0199f0c2-9c8d-7e6f-a5b4-c3d2e1f00112', number: 'F-2026-118', issued: '2026-10-15', due: '2026-11-14', state: 'Impayée', daysLate: 42, amounts },
      ],
      url: 'https://espace.legarec.fr/debiteurs/LGR-2026-00999',
    },
  },
  'GET /open/creditors': { answer: { items: [creditor] } },
  'GET /open/creditors/{id}': { answer: { ...creditor, mandateSince: '2026-09-01', url: 'https://espace.legarec.fr/creanciers/000000000' } },
  'GET /open/figures': {
    answer: {
      date: '2026-12-26',
      outstanding: 4_250_000,
      debtors: 12,
      invoices: 31,
      overdue30: 2_100_000,
      recoveredWeek: 85_000,
      recoveredMonth: 410_000,
      recoveredYear: 1_830_000,
    },
  },
};
