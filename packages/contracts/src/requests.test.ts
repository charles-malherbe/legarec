import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { LOW_VISION_PRESET, STANDARD_DISPLAY } from './display';
import { acceptsBody, billingBody, REQUEST_BODIES, requestBody } from './requests';
import { TEMPLATE_MAX_BYTES } from './templates';

describe('bodies of the requests', () => {
  it('find the schema of a real path, the most precise one first', () => {
    expect(requestBody('staff', 'POST', '/cases/reminders')).toBe(REQUEST_BODIES.staff['POST /cases/reminders']);
    expect(requestBody('staff', 'POST', '/cases/demo/reminders')).toBe(REQUEST_BODIES.staff['POST /cases/:id/reminders']);
    expect(requestBody('staff', 'PUT', '/cases/demo/reminders')).toBeNull();
    expect(requestBody('partner', 'POST', '/portal/claims')).toBe(REQUEST_BODIES.partner['POST /portal/claims']);
  });

  it('refuse what the contract refuses, and any body on a route that takes none', () => {
    expect(acceptsBody('staff', 'POST', '/cases/demo/portal-messages', '{"text":"Bonjour"}')).toBe(true);
    expect(acceptsBody('staff', 'POST', '/cases/demo/portal-messages', '{"text":""}')).toBe(false);
    expect(acceptsBody('staff', 'POST', '/cases/demo/portal-messages', '{}')).toBe(false);
    expect(acceptsBody('staff', 'POST', '/mailboxes/b1/password', '')).toBe(true);
    expect(acceptsBody('staff', 'POST', '/mailboxes/b1/password', '{}')).toBe(true);
    expect(acceptsBody('staff', 'POST', '/mailboxes/b1/password', '{"password":"x"}')).toBe(false);
  });

  it('take a quantity of three decimals at most, as the invoice prints it (27/12/2026)', () => {
    const taken = (quantity: number) =>
      billingBody.safeParse({
        type: 'INVOICE',
        templateId: 'forfait',
        clientId: null,
        lines: [{ label: 'x', quantity, unitPrice: 100 }],
        terms: [],
        draft: true,
      }).success;
    for (const quantity of [0, 1, 2.5, 0.333, 1.005, 999_999.999]) expect(taken(quantity), String(quantity)).toBe(true);
    for (const quantity of [0.3333, 0.0004, 1.0005]) expect(taken(quantity), String(quantity)).toBe(false);
  });

  it('limit every text: no body without a ceiling reaches a message or a letter', () => {
    const long = 'x'.repeat(30_000);
    for (const [path, body] of [
      ['/cases/demo/portal-messages', { text: long }],
      ['/cases/demo/reminders', { channel: 'EMAIL', template: 'FRIENDLY', recipient: 'x', message: long }],
      ['/sms/s1/messages', { text: long }],
      ['/emails/e1/replies', { text: long }],
      ['/emails/e1/forward', { to: 'u1', note: long }],
      ['/emails/e1/forward', { address: 'conseil@cabinet.example', note: long }],
      ['/emails/e1/forward', { address: `${'x'.repeat(250)}@cabinet.example` }],
      // One recipient: a colleague or an address, never both, never neither.
      ['/emails/e1/forward', { to: 'u1', address: 'conseil@cabinet.example' }],
      ['/emails/e1/forward', { note: 'Pour information' }],
      ['/emails/e1/forward', { address: 'pas une adresse' }],
      // « Commentaires » (17/12/2026): 2 000 characters at most, plain text only.
      ['/cases/demo/comments', { invoiceId: null, text: 'x'.repeat(2001) }],
      ['/cases/demo/comments', { invoiceId: null, text: 'Voir <a href="https://exemple.test">ici</a>' }],
      ['/cases/demo/comments', { invoiceId: 'x'.repeat(65), text: 'Bonjour' }],
      // « Dossier remis au créancier » (question 485): each comment once, 100 at most, and never left unsaid.
      ['/cases/demo/creditor-files', {}],
      [
        '/cases/demo/creditor-files',
        {
          comments: [
            { id: 'a', editedAt: null },
            { id: 'a', editedAt: null },
          ],
        },
      ],
      ['/cases/demo/creditor-files', { comments: Array.from({ length: 101 }, (_, index) => ({ id: `c${index}`, editedAt: null })) }],
    ] as const)
      expect(acceptsBody('staff', 'POST', path, JSON.stringify(body)), path).toBe(false);
  });
});

type Portal = keyof typeof REQUEST_BODIES;
const INVOICE = { number: 'F-2026-1132', externalRef: 'MA-2410', issuedOn: '2026-10-12', dueOn: '2026-11-11', amount: 264000, left: 164000 };
const IDENTITY = {
  legalName: 'X SAS',
  name: 'X',
  sector: '',
  vatNumber: '',
  address: '6 rue du Four',
  postalCode: '69100',
  city: 'Villeurbanne',
  managerId: null,
  portalEnabled: true,
};
const CONTACTS = [{ name: 'Élodie Rivaud', title: '', email: 'e.rivaud@exemple.test', phone: '', isMain: true }];
const MANDATE = {
  startsOn: '2026-01-01',
  endsOn: null,
  amicableRateBp: 800,
  litigationRateBp: 1200,
  openingFeeCents: 0,
  planMonthsWithoutConsent: 6,
  discountMaxBp: 500,
  litigationNeedsConsent: true,
  deferSmallRemittances: false,
  interestMode: 'NONE',
  contractRateBp: null,
  fixedIndemnity: true,
  reportingDay: 5,
  scenario: 'BUSINESS',
};
const TEMPLATE = {
  name: 'Rapport mensuel par créancier',
  period: 'month',
  sections: ['KEY_FIGURES', 'AMOUNTS', 'OUTCOMES'],
  sheets: [
    { sheet: 'KEY_FIGURES', columns: ['LABEL', 'VALUE'] },
    { sheet: 'AMOUNTS', columns: ['PERIOD', 'ENTRUSTED', 'RECOVERED', 'RATE'] },
  ],
};
const passkey = {
  id: 'cle',
  rawId: 'cle',
  type: 'public-key',
  response: { clientDataJSON: 'e30', authenticatorData: 'AA', signature: 'AA' },
  clientExtensionResults: {},
};
const auth = {
  'POST /auth/two-factor': [
    { method: 'TOTP', code: '123456' },
    { method: 'BACKUP_CODE', code: 'ABCD-2345' },
    { method: 'WEBAUTHN', response: passkey },
  ],
  'POST /auth/forgot-password': [{ email: 'cl@legarec.fr' }],
  'POST /auth/reset/:token': [{ password: 'motdepasse12' }],
  'POST /auth/invitation/:token/password': [{ password: 'motdepasse12' }],
  'POST /auth/invitation/:token/totp': [{ code: '123456' }],
  'POST /auth/setup/totp/verify': [{ code: '123456' }],
};
const qualification = {
  tcxCode: 'ABSENT',
  interlocutor: 'Julien Ferrand',
  notes: 'M. Ferrand confirme un virement de 18 600 € pour F-2026-0712 d’ici le 28/11.',
  promise: null,
  alreadyPaid: null,
  dispute: null,
  absent: null,
  months: null,
  recall: null,
  announced: true,
  sendRecap: false,
};
const letter = { channel: 'REGISTERED_LETTER', delay: 8, months: 4, options: { table: true, pay: true, indemnity: true } };

/** Bodies as the screens send them: the calls of the portals, and the demonstration data of the mockup. */
const BODIES: { [P in Portal]: Record<keyof (typeof REQUEST_BODIES)[P], readonly unknown[]> } = {
  open: { 'POST /cases/search': [{ query: '' }, { query: 'Société Exemple', creditorId: 'x', page: 2 }] },
  staff: {
    'POST /auth/login': [
      { identifier: 'camille.laurent', password: 'motdepasse12', portal: 'espace', remember: false },
      { identifier: 'cl@legarec.fr', password: 'motdepasse12', portal: 'espace', remember: false },
    ],
    ...auth,
    // « Identifiant » of the espace (19/12/2026).
    'POST /auth/forgot-password': [{ identifier: 'camille.laurent' }, { identifier: 'cl@legarec.fr' }],
    'POST /auth/proof': [
      { method: 'PASSWORD', password: 'x' },
      { method: 'TOTP', code: '123456' },
      { method: 'BACKUP_CODE', code: '4821-7730' },
      { method: 'WEBAUTHN', response: { id: 'x' } },
    ],
    'PUT /auth/preferences': [
      { theme: 'light', density: 'comfortable', display: LOW_VISION_PRESET },
      { theme: 'dark', density: 'compact' },
    ],
    'POST /notifications/read': [{ ids: ['n1', 'n2'] }, { ids: [] }],
    'PUT /notifications': [{ ids: ['n1', 'n2', 'n3', 'n4'], unread: false }],
    'POST /search': [{ query: 'batiplus' }, { query: '' }],
    'PUT /dashboard/priorities/:id': [{ done: true }],
    'PUT /account/profile': [{ personalMobile: '06 12 34 56 78' }, { personalMobile: '' }],
    'PUT /account/absence': [
      { substituteId: 'tg', from: '2026-12-01', to: '2026-12-05', autoReply: true },
      { substituteId: '', from: '', to: '', autoReply: false },
    ],
    'PUT /account/password': [{ current: 'motdepasse12', next: 'Nouveau-mot-2026' }],
    'PUT /account/unlock-code': [{ code: '2580' }],
    'PUT /account/role': [{ role: 'COLLECTION_MANAGER' }],
    'POST /account/vault': [{ name: 'Impôts', site: 'https://www.impots.gouv.fr', login: 'cabinet', password: 'valeur-fictive-de-test', note: '' }],
    'PUT /account/vault/:id': [{ name: 'Impôts', site: '', login: '', password: 'valeur-fictive-de-test', note: 'Compte du cabinet' }],
    'POST /auth/unlock': [{ code: '1234' }],
    'PUT /account/notifications': [
      { dailySummary: true },
      { quietHours: false },
      { notifications: [{ id: 'promise', label: 'Promesse non tenue', detail: 'Le jour même', inApp: true, email: false }] },
    ],
    'POST /account/two-factor/totp/verify': [{ code: '123456' }],
    'POST /account/two-factor/webauthn/verify': [
      { id: 'cle', rawId: 'cle', type: 'public-key', response: { clientDataJSON: 'e30', attestationObject: 'AA' }, authenticatorAttachment: 'platform' },
    ],
    'PUT /delegations/:holder/:kind': [{ active: false }],
    'POST /support-tickets': [{ subject: 'Question sur une fonctionnalité', message: 'Comment exporter la liste des dossiers ?' }],
    'PUT /calls/incoming': [{ answered: true }, { answered: true, caseId: '0193b1f2-7c1a-7000-8000-000000000001' }],
    'POST /calls/incoming': [{ phone: '+33612345678' }, { phone: '0612345678' }],
    'POST /calls/:id/qualification': [
      { ...qualification, outcome: 'ABSENT', absent: { voicemail: true, smsLink: false } },
      {
        ...qualification,
        outcome: 'PROMISE_TO_PAY',
        tcxCode: 'PROMESSE',
        promise: { amount: 1_860_000, date: '2026-11-28', method: 'TRANSFER', invoices: ['F-2026-0712'] },
        sendRecap: true,
      },
      { ...qualification, outcome: 'ALREADY_PAID', tcxCode: 'DEJA_PAYE', alreadyPaid: { paidOn: '2026-11-20', reference: 'VIR-123' } },
      {
        ...qualification,
        outcome: 'DISPUTE',
        tcxCode: 'LITIGE',
        dispute: { reason: 'Marchandise ou prestation non conforme', suspendReminders: true, askCreditor: true, accounts: 2 },
      },
      { ...qualification, outcome: 'PAYMENT_PLAN', tcxCode: 'ECHEANCIER', months: 4 },
      { ...qualification, outcome: 'CALLBACK', tcxCode: 'RAPPEL', recall: 'tomorrow' },
      { ...qualification, outcome: 'NO_ANSWER', tcxCode: 'NON_REPONSE', interlocutor: '', notes: '', announced: false },
    ],
    'POST /calls/:id/ai-decision': [{ decision: 'ACCEPTED' }, { decision: 'IGNORED' }],
    'POST /calls/campaigns': [
      { name: 'Retards 60 j +', minDaysLate: 60, minAmount: null, creditorId: null },
      { name: 'Matériaux Delta', minDaysLate: 30, minAmount: 500000, creditorId: 'md' },
    ],
    'PUT /calls/campaigns/:id': [{ archived: true }, { archived: false }],
    'POST /cases': [
      {
        creditorId: 'md',
        mandateId: 'md-m1',
        externalReference: '',
        kind: 'COMPANY',
        number: '732 829 320 00074',
        name: 'Menuiserie Arnal',
        nameConfirmed: true,
        legalForm: '5499',
        address: '18 chemin des Scieurs',
        postalCode: '38500',
        city: 'Voiron',
        contactName: '',
        contactTitle: '',
        contacts: [{ kind: 'PHONE', label: 'Standard', value: '04 76 00 00 21', primary: true }],
        invoices: [INVOICE],
        scenario: 'BUSINESS',
        toMe: true,
        expected: { principal: 164000, invoices: 1 },
      },
    ],
    'POST /cases/check': [{ creditorId: 'md', number: '732 829 320 00074' }],
    'POST /cases/:id/invoices': [{ version: 1, invoices: [INVOICE], expected: { principal: 164000, invoices: 1 } }],
    'POST /creditors': [{ siren: '732829320', identity: IDENTITY, contacts: CONTACTS, mandate: MANDATE }],
    'PUT /creditors/:id': [{ version: 1, siren: '732 829 007', identity: IDENTITY, contacts: CONTACTS }],
    'POST /creditors/:id/amendments': [{ amends: 'm1', mandate: MANDATE }],
    'POST /creditors/:id/bank-accounts': [{ replaces: null, account: { holder: 'X', iban: 'GB82 WEST 1234 5698 7654 32', bic: 'PSSTFRPPXXX' } }],
    'POST /creditors/:id/bank-accounts/:accountId/confirm': [{ confirmedWith: 'Élodie Rivaud' }],
    'POST /cases/:id/access-code/regenerate': [{ version: 1 }],
    'PUT /cases/:id/debtor': [{ kind: 'COMPANY', name: 'Bâti Plus SAS', seen: 'Bati Plus' }],
    'PUT /cases/:id/debtor-details': [
      { siret: '732 829 320 00074', address: '14 avenue des Tilleuls', postalCode: '69003', city: 'Lyon', contactName: 'Paul Ferrand', contactTitle: 'Gérant' },
    ],
    'POST /cases/:id/address/confirm': [{ sending: '0193a7f2-6c1e-7b3d-9f40-2b8e5d1c7a90' }],
    'POST /cases/:id/notes': [
      { text: 'Rappeler après le 5 : le gérant attend le virement d’un client.' },
      { text: 'Le débiteur règle sous huit jours.', visibleToCreditor: true },
    ],
    'POST /cases/:id/comments': [
      { invoiceId: null, text: 'Préférer le téléphone le matin, avant 10 h.' },
      { invoiceId: 'demo:F-2026-0745', text: 'Avoir partiel annoncé :\ndemander la copie au créancier.' },
    ],
    'PUT /cases/:id/comments/:commentId': [{ text: 'Préférer le téléphone le matin, avant 9 h 30.' }],
    'PUT /cases/:id/comments/:commentId/deleted': [{ deleted: true }, { deleted: false }],
    'POST /cases/:id/creditor-files': [
      { comments: [] },
      {
        comments: [
          { id: 'cm-demo-1', editedAt: null },
          { id: 'cm-demo-2', editedAt: '2026-12-18T10:00:00.000Z' },
        ],
      },
    ],
    'PUT /cases/:id/invoices/:invoiceId/state': [{ state: 'DUPLICATE_REQUEST' }, { state: 'TO_PROCESS' }],
    'POST /deposits/:id/accept': [{ expectedTotal: 1_250_000 }],
    'POST /deposits/:id/refuse': [{ reason: 'Créance déjà réglée selon le débiteur : justificatif demandé au créancier.' }],
    'POST /imports/creditors/:id': [new TextEncoder().encode('debiteur;siret\r\n')],
    'POST /imports/:id/confirm': [{ expected: 22 }],
    'POST /imports/:id/columns': [
      {
        columns: {
          debiteur: 'Client',
          siret: null,
          email: null,
          telephone: null,
          adresse: null,
          code_postal: null,
          ville: null,
          numero_facture: 'N°',
          date_emission: 'Date',
          date_echeance: 'Échéance',
          montant_ttc: 'TTC',
        },
      },
    ],
    'POST /imports/ai-columns/:id/decision': [{ decision: 'IGNORED' }],
    'POST /cases/:id/coordinates': [
      { kind: 'PHONE', label: 'Mobile', value: '0611223344', primary: false, replaces: 'p1', source: 'CALL' },
      { kind: 'EMAIL', label: 'Comptabilité', value: 'compta@batiplus.example', primary: true, replaces: null, source: 'CREDITOR' },
    ],
    'PUT /cases/:id/coordinates/:coordinateId': [
      { status: 'VERIFIED' },
      { status: 'PENDING' },
      { status: 'UNVERIFIED' },
      { status: 'INVALID', primary: false },
      { primary: true },
    ],
    'POST /cases/search': [{ query: '' }, { query: 'batiplus' }],
    'POST /documents/search': [{ query: '' }, { query: 'F-2026-0712' }],
    'POST /documents/:id/cases': [{ query: '' }, { query: 'batiplus' }],
    'POST /documents/:id/attach': [{ caseId: 'demo' }],
    'POST /cases/export': [{ query: '' }, { query: 'batiplus' }],
    'POST /payment-plans/export': [{ query: '' }, { query: 'batiplus' }],
    'POST /cases/exchanges': [{ query: '' }, { query: '1A01234567890' }],
    'POST /cases/exchanges/export': [{ query: '' }, { query: 'batiplus' }],
    'POST /cases/reminders': [
      {
        items: [
          { id: 'demo', template: 'FRIENDLY' },
          { id: 'lagarde', template: 'FIRM' },
        ],
      },
    ],
    'POST /cases/reminders/preview': [{ ids: ['demo', 'lagarde'] }],
    'POST /cases/litigation': [{ ids: ['demo'], reason: 'Promesses non tenues', consentReceived: true }],
    'PUT /litigation/:id': [{ court: 'Tribunal de commerce de Lyon', partnerName: 'Me Durieux, avocat', version: 1 }],
    'POST /litigation/:id/stage': [
      { stage: 'PAYMENT_ORDER', version: 1 },
      { stage: 'CLOSED', expectedOutcome: 'LOST', version: 2 },
    ],
    'POST /litigation/:id/consent': [{ version: 1 }],
    'POST /cases/assign': [{ ids: ['helio'], officerId: 'hb' }],
    'POST /cases/notes/preview': [{ lines: [{ line: 2, invoice: 'F-2026-0712', on: '2026-02-03', text: 'Règlement promis' }] }],
    'POST /cases/notes/import': [{ lines: [{ line: 2, invoice: 'F-2026-0712', on: '2026-02-03', text: 'Règlement promis' }], expected: 1 }],
    'POST /cases/:id/portal-messages': [{ text: 'Bien reçu, merci.' }],
    'POST /cases/:id/creditor-requests': [{ topic: 'MISSING_ATTACHMENT', text: 'Pouvez-vous nous transmettre le bon de livraison ?', accounts: 2 }],
    'POST /cases/:id/creditor-requests/ai-draft': [
      { topic: 'MISSING_ATTACHMENT', note: '' },
      { topic: 'OTHER', note: 'avoir émis sur la facture de septembre ?' },
    ],
    'PUT /cases/:id/creditor-requests/:requestId/cancel': [{ cancelled: true }, { cancelled: false }],
    'POST /cases/:id/hold': [{ reason: 'Geste commercial en cours' }],
    'POST /cases/:id/dispute/lift': [{ reason: 'Contestation non fondée' }, { reason: 'Accord trouvé avec le débiteur' }],
    'POST /cases/:id/payment-links': [{ channel: 'SMS', recipient: '0612487703' }],
    'POST /cases/:id/insolvency-lift': [
      { notice: '0193a1c2-7d4e-7f00-8000-000000000001', count: 1, reason: 'Plan de redressement respecté, accord du mandataire' },
    ],
    'POST /cases/:id/insolvency-restore': [{ count: 1 }],
    'POST /cases/:id/payments': [
      { method: 'TRANSFER', amount: 10_000, receivedOn: '2026-11-24', label: 'Virement', reconciled: true },
      { method: 'CHEQUE', amount: 150_050, chequeNumber: '1234567', bank: 'Banque test', receivedOn: '2026-11-25', depositedOn: null },
    ],
    'PUT /cases/:id/payments/:paymentId': [
      { status: 'BOUNCED', reason: 'Provision insuffisante', version: 1 },
      { status: 'CASHED', version: 2 },
      { status: 'RECONCILED', version: 1 },
    ],
    'POST /cases/:id/reminders': [
      { channel: 'EMAIL', template: 'FRIENDLY', recipient: 'compta@batiplus.example', message: 'Bonjour' },
      { channel: 'EMAIL', template: 'FIRM', recipient: 'compta@batiplus.example', capOverride: 'Le débiteur a demandé ce rappel par téléphone.' },
    ],
    'POST /gdpr/requests': [{ caseId: 'meunier', kind: 'ACCESS', origin: 'Courrier' }],
    'POST /remittances': [
      { until: '2026-11-14', expected: [{ creditorId: 'delta', toPay: 2_290_000, accountId: 'compte' }], retained: [] },
      { until: '2026-11-14', expected: [], retained: [{ creditorId: 'delta', reason: 'Litige sur le mandat' }] },
    ],
    'POST /remittances/:id/paid': [{ paidOn: '2026-11-16', expectedTotal: 2_290_000 }],
    'POST /accounting/commissions/:id/issue': [{ expectedGross: 240_000, expectedLines: 12 }],
    'PUT /accounting/switch': [
      { switchOn: '2027-01-01', expected: null },
      { switchOn: null, expected: '2027-01-01' },
    ],
    'POST /accounting/bank/connection': [{ institution: 'BNP_PARIBAS_BNPAFRPP' }],
    'POST /accounting/bank/disconnection': [{ connectionId: 'c1' }],
    'POST /accounting/bank/transactions/:id/match': [{ caseId: 'k1', mode: 'RECONCILE', expectedAmount: 120_000, version: 1 }],
    'POST /accounting/bank/transactions/:id/undo': [{ version: 2 }],
    'POST /accounting/bank/transactions/:id/out-of-scope': [{ version: 1 }],
    'POST /accounting/bank/transactions/:id/restore': [{ version: 2 }],
    'POST /accounting/bank/transactions/:id/proposals/accept': [
      {
        caseId: '0193b7a4-6f1c-7c3e-9a1b-2f5d8e9c0a11',
        invoiceIds: ['0193b7a4-6f1c-7c3e-9a1b-2f5d8e9c0a12'],
        rule: 'INVOICE_NUMBER',
        mode: 'RECORD',
        expectedAmount: 124050,
        version: 1,
      },
    ],
    'POST /accounting/bank/transactions/:id/proposals/reject': [{ caseId: '0193b7a4-6f1c-7c3e-9a1b-2f5d8e9c0a11', version: 1 }],
    'POST /accounting/bank/sync': [{}],
    'POST /credit-notes': [
      {
        invoiceId: 'fa-0116',
        scope: 'PARTIAL',
        lines: [{ lineId: 'l1', net: 20_880 }],
        reason: 'Chèque revenu impayé après reversement (dossier LGR-2026-00188).',
        followUp: 'NEXT_REMITTANCE',
        expectedLeft: 531_264,
        draftId: null,
      },
      { invoiceId: 'fa-0114', scope: 'TOTAL', lines: [], reason: 'Erreur de taux', followUp: 'DEDUCTED', expectedLeft: 128_400, draftId: 'd1' },
    ],
    'POST /credit-notes/drafts': [{ invoiceId: 'fa-0116', scope: 'PARTIAL', lines: [{ lineId: 'l1', net: 0 }], reason: '', followUp: null }],
    'POST /credit-notes/preview': [{ invoiceId: 'fa-0116', scope: 'TOTAL', lines: [], reason: '', followUp: null, number: 'AV-2026-0002' }],
    'PUT /credit-notes/drafts/:id': [{ invoiceId: 'fa-0116', scope: 'TOTAL', lines: [], reason: 'Erreur', followUp: 'TRANSFER' }],
    'PUT /gdpr/requests/:id': [
      { status: 'ANSWERED', reason: 'Copie envoyée par courrier' },
      { status: 'REFUSED', reason: 'Demande déjà traitée' },
    ],
    'POST /gdpr/requests/:id/erasure': [{ expectedCases: 2, expectedDigest: 'a'.repeat(64) }],
    'POST /reminders': [
      { caseId: 'demo', type: 'CALL', date: '2026-11-21', time: '', title: 'Point sur la promesse' },
      { caseId: 'demo', type: 'EMAIL', date: '2026-11-24', time: '10:00', title: 'Relance' },
    ],
    'PUT /reminders/:id': [{ date: '2026-11-22' }, { done: true }, { done: false }],
    'PUT /sendings/:id/settlement': [{ outcome: 'SENT' }, { outcome: 'NOT_SENT' }],
    'POST /letters/imports': [{ since: '2026-01-01' }],
    'POST /emails/imports': [{ since: '2026-01-01' }],
    'PUT /letters/imports/:id': [{ caseId: '0193b7a0-58d2-7c4e-9a51-3f2c8e1d4b6a' }, { ignored: true }, { ignored: false }],
    'POST /payment-plans': [{ caseId: 'demo', months: 4, method: 'TRANSFER', expected: 2_960_000 }],
    'POST /payment-plans/:id/reminder': [{ number: 2, amount: 31_333 }],
    'POST /payment-plans/:id/cancellation': [{ reason: 'Le débiteur a soldé par un autre moyen', version: 3 }],
    'POST /payment-plans/:id/revision': [{ months: 6, method: 'CHEQUE', expected: 1_200_000, version: 2 }],
    'POST /payment-plans/:id/deletion': [{ version: 2 }],
    'PUT /payment-plans/requests/:id': [
      { decision: 'REFUSED', reason: 'Accord refusé', version: 1 },
      { decision: 'APPROVED', version: 2 },
    ],
    'PUT /interest-rates': [{ kind: 'ECB', validFrom: '2026-07-01', rateBp: 215, expected: null }],
    'POST /interest-rates/removal': [{ kind: 'ECB', validFrom: '2026-07-01', expected: 215 }],
    'POST /documents/import': [new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])],
    'POST /creditors/:id/agreement': [new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])],
    'POST /firm-signature/image': [new Uint8Array([0x89, 0x50, 0x4e, 0x47])],
    'POST /email-check': [{ email: 'contact@exemple.fr' }],
    'POST /enrichment/jobs': [new TextEncoder().encode('societe;siren\r\n')],
    'POST /accounting/bank/imports': [new TextEncoder().encode('<OFX></OFX>')],
    'PUT /firm-signature/signer': [{ directorId: '0193a7f2-6c1e-7b3d-9f40-2b8e5d1c7a90', current: null }],
    'POST /documents/compose': [
      { ...letter, template: 'FORMAL_NOTICE', caseIds: ['demo'], filters: null, expected: 1 },
      { ...letter, template: 'FRIENDLY', caseIds: null, filters: { creditor: 'md', age: '31-60' }, expected: 13 },
      { ...letter, template: 'FRIENDLY', caseIds: null, filters: null, expected: 38 },
    ],
    'POST /documents/compose/draft': [{ template: 'FRIENDLY', caseId: 'demo' }],
    'POST /documents/compose/preview': [{ template: 'FRIENDLY', caseId: 'demo', channel: 'LETTER', delay: 8, highlight: true }],
    'POST /documents/compose/email': [
      { template: 'FIRM', caseId: 'demo' },
      { template: 'FRIENDLY', caseId: 'demo', recipient: 'compta@batiplus.example' },
    ],
    'POST /documents/compose/recipients': [{ caseId: 'demo' }, { query: 'bâti' }],
    'POST /emails/messages': [
      { to: 'compta@batiplus.example', subject: 'Votre dossier', paragraphs: ['Bonjour'], caseId: 'demo', statement: false },
      { to: 'contact@mediatel.example', subject: 'Point mensuel', paragraphs: ['Bonjour'], caseId: null, creditorId: 'md' },
    ],
    'POST /emails/recipients': [{ query: 'bati' }],
    'POST /emails/search': [{ query: 'échéancier bati' }],
    'POST /emails/ai-subject': [{ caseId: 'demo', text: 'Bonjour,\n\nVoici votre proposition d’échéancier.' }],
    'POST /emails/drafts': [
      { to: '', subject: 'Confirmation de votre engagement', text: 'Bonjour,\n\nMerci.', caseId: null },
      { id: 'd1', to: 'compta@batiplus.example', subject: 'Point', text: 'Bonjour', caseId: 'demo' },
    ],
    'PUT /emails/:id/archive': [{ archived: true }],
    'PUT /emails/:id/category': [{ category: 'OTHER' }],
    'POST /emails/:id/link': [{ caseId: 'demo', addContact: true }],
    'POST /emails/:id/replies': [{ text: 'Bonjour Monsieur Ferrand,\n\nMerci pour votre message.', statement: false }],
    'POST /emails/:id/forward': [
      { to: 'u-claire', note: 'Peux-tu reprendre ce dossier ?' },
      { to: 'u-claire' },
      { address: 'conseil@cabinet-avocats.example', note: 'Pour avis' },
    ],
    'POST /sms/:id/messages': [{ text: 'Legarec : votre règlement est attendu. 01 87 88 02 98. STOP au 36105' }],
    'POST /sms/:id/link': [{ caseId: 'demo' }],
    'POST /sms/:id/stop-lift': [{ debtorAsked: true }],
    'POST /billing': [
      {
        type: 'INVOICE',
        templateId: 'commission',
        clientId: 'md',
        lines: [{ quantity: 1, unitPrice: 497_440, label: 'Commission de recouvrement · 8 % de 62 180,00 € encaissés en novembre 2026' }],
        terms: [],
        draft: false,
      },
      { type: 'CONTRACT', templateId: 'mandat', clientId: 'md', lines: [], terms: [{ id: 'rate', label: 'Taux', value: '8 %' }], draft: true },
      {
        type: 'INVOICE',
        templateId: 'frais',
        clientId: 'md',
        lines: [{ quantity: 2, unitPrice: 1_500, label: 'Frais de courrier recommandé' }],
        terms: [],
        draft: false,
        draftId: 'd1',
        expectedGross: 3_600,
      },
    ],
    // The document being typed: a line, a name still empty.
    'POST /billing/preview': [
      { type: 'INVOICE', templateId: 'forfait', clientId: 'md', lines: [{ quantity: 1, unitPrice: 0, label: '' }], terms: [], number: 'FA-2026-0118' },
      {
        type: 'QUOTE',
        templateId: 'amiable',
        clientId: null,
        prospect: { name: '', address: '', siren: null, signer: '' },
        lines: [],
        terms: [],
      },
    ],
    'POST /billing/:id/settlement': [{ paidOn: '2026-12-04', method: 'TRANSFER', expectedLeft: 3_600 }],
    'POST /billing/:id/decision': [
      { decision: 'ACCEPTED', decidedOn: '2026-12-04' },
      { decision: 'SIGNED', decidedOn: '2026-12-04' },
    ],
    'PUT /reports/scheduled/:id': [{ active: true }],
    'POST /reports/scheduled': [{ title: 'Synthèse hebdomadaire équipe', frequency: 'WEEKLY', recipients: ['cl', 'hb'] }],
    'POST /reports/pdf': [
      { creditor: 'all', period: 'year' },
      { creditor: 'md', period: 'month' },
      { creditor: 'all', period: 'quarter', template: '0193b6a0-0000-7000-8000-000000000001' },
    ],
    'POST /reports/ai-comment': [{ creditor: 'all', period: 'month' }],
    'PUT /reports/ai-comment/:id': [{ decision: 'ACCEPTED' }, { decision: 'IGNORED' }, { decision: 'PENDING' }],
    'PUT /creditor-reports': [{ creditor: 'md', month: '2026-11', synthesis: 'Un mois calme.', actions: '', attention: '', recommendations: '' }],
    'POST /creditor-reports/ai': [{ creditor: 'md', month: '2026-11' }],
    'PUT /creditor-reports/ai/:id': [{ decision: 'ACCEPTED' }, { decision: 'IGNORED' }, { decision: 'PENDING' }],
    'POST /creditor-reports/send': [{ creditor: 'md', month: '2026-11', version: 2 }],
    'PUT /reports/scheduled/:id/settings': [
      { title: 'Rapport mensuel', frequency: 'MONTHLY', recipients: ['cl'] },
      { title: 'Rapport mensuel', frequency: 'MONTHLY', recipients: ['cl'], template: 't1' },
      { title: 'Rapport mensuel', frequency: 'MONTHLY', recipients: ['cl'], template: null },
    ],
    'POST /report-templates': [TEMPLATE],
    'PUT /report-templates/:id': [{ ...TEMPLATE, sections: ['TEAM'], sheets: [{ sheet: 'TEAM', columns: ['RATE', 'NAME'] }] }],
    'POST /report-templates/ai': [{ request: 'Rapport mensuel par créancier avec le taux de recouvrement' }],
    'PUT /report-templates/ai/:id': [{ decision: 'ACCEPTED' }, { decision: 'IGNORED' }, { decision: 'PENDING' }],
    'POST /members': [
      { firstName: 'Ana', lastName: 'Costa', role: 'CLAIMS_OFFICER', email: 'ac@legarec.fr' },
      { firstName: 'Ana', lastName: 'Costa', role: 'CREDITOR', email: 'a@exemple.fr', creditorId: 'md' },
    ],
    'PUT /members/:id': [
      { firstName: 'Hugo', lastName: 'Benali', email: 'hb@legarec.fr' },
      { firstName: 'Hugo', lastName: 'Benali', email: 'hb@legarec.fr', login: 'hugo.benali-roux' },
    ],
    'PUT /members/:id/role': [{ role: 'CLAIMS_OFFICER' }],
    'POST /members/:id/disable': [{ reason: 'Départ', cases: 12 }],
    'POST /members/:id/erase': [
      { cases: 0, erase: true },
      { cases: 12, erase: false },
    ],
    'POST /mailboxes/:id/remove': [{ address: 'lp@legarec.fr' }],
    'PUT /members/:id/extension': [{ extension: '104' }, { extension: null }],
    'PUT /settings/:scope/:id': [{ duration: '12 mois' }, { iban: '[IBAN DU COMPTE DÉDIÉ]' }, { dailyCap: true }],
    'POST /secrets': [{ name: 'IA_API_KEY', value: 'valeur-fictive-de-test', rotation: '90' }],
    'POST /secrets/:id/rotate': [{ value: 'valeur-fictive-de-test' }, {}],
    'POST /service-accounts': [{ name: 'n8n', scopes: ['STATUS'] }],
    'POST /api-keys': [{ name: 'Logiciel comptable', days: '90' }],
    'POST /mailboxes': [
      { local: 'ac', holderId: null, sizeMb: 5000, requestId: '646c222a-4b11-4a27-acc8-6cf1909fc115' },
      { local: 'ac', holderId: 'hb', sizeMb: 5000 },
    ],
    'POST /mailboxes/:id/redirections': [{ to: 'recouvrement@legarec.fr' }],
    'PUT /mailboxes/:id/redirections/:redirectionId': [{ to: 'recouvrement@legarec.fr' }],
    'PUT /mailboxes/:id/auto-reply': [
      { text: 'Bonjour, je ne fais plus partie du cabinet.', until: null },
      { text: 'Bonjour, je suis absent.', until: '2026-12-05' },
    ],
    'POST /templates': [
      { name: 'Relance après appel', kind: 'LETTER' },
      { name: 'Rappel SMS', kind: 'SMS' },
    ],
    'POST /reminder-scenarios': [
      {
        name: 'Grands comptes',
        audience: 'BUSINESS',
        steps: [
          { day: 10, channel: 'EMAIL', title: 'Relance n°1, rappel amiable', active: true },
          { day: 25, channel: 'CALL', title: 'Appel du gestionnaire', active: true },
          { day: 40, channel: 'REGISTERED_LETTER', title: 'Mise en demeure', active: false },
        ],
      },
    ],
    'PUT /reminder-scenarios/:id': [
      {
        version: 1,
        name: 'Grands comptes',
        audience: 'BUSINESS',
        steps: [
          { day: 10, channel: 'EMAIL', title: 'Relance n°1, rappel amiable', active: true },
          { day: 25, channel: 'CALL', title: 'Appel du gestionnaire', active: true },
          { day: 40, channel: 'REGISTERED_LETTER', title: 'Mise en demeure', active: false },
        ],
      },
    ],
    'PUT /reminder-scenarios/:id/visibility': [
      { version: 2, hidden: true },
      { version: 3, hidden: false },
    ],
    'POST /templates/:id/import': [
      { fileName: 'mise-en-demeure-v5.txt', source: '## corps\nMadame, Monsieur, {{debiteur.raison_sociale}}\n' },
      { fileName: 'mise-en-demeure-v5.txt', zones: { objet: 'Mise en demeure', corps: 'Madame, Monsieur, {{debiteur.raison_sociale}}' } },
    ],
    'POST /templates/:id/restore': [{}, { version: 3 }],
    'POST /templates/:id/submit': [{ acknowledged: true }],
    'POST /templates/:id/review': [{ approved: true, reason: '' }, { approved: true }, { approved: false, reason: 'Mention absente' }],
    'POST /templates/:id/preview': [{ sample: 'bp' }],
    // The editor of the espace (14/12/2026): the text being written, checked and rendered, nothing kept.
    'POST /templates/:id/draft': [
      { zones: { objet: 'Mise en demeure', corps: 'Madame, Monsieur, {{debiteur.raison_sociale}}' }, sample: 'bp', highlight: true },
    ],
    'POST /transactional-emails/:id/draft': [{ source: '{{!-- Objet : Quittance --}}\n{{#> layout}}{{/layout}}' }],
    // « E-mails transactionnels » changed by the firm (lot H3): the file of an e-mail, its subject on the first line.
    'POST /transactional-emails/:id/import': [{ fileName: 'quittance.hbs', source: '{{!-- Objet : Quittance --}}\n{{#> layout}}{{/layout}}' }],
    'POST /transactional-emails/:id/restore': [{}, { version: 2 }],
    'POST /transactional-emails/:id/submit': [{ acknowledged: false }],
    'POST /transactional-emails/:id/review': [{ approved: true }, { approved: false, reason: 'Objet trop long' }],
    'POST /remittances/statements': [
      { creditorId: 'cr-delta', from: '2026-11-01', to: '2026-11-30' },
      { creditorId: 'cr-delta', from: '2026-11-01', to: '2026-11-30', batchId: 'b-1' },
    ],
  },
  partner: {
    'POST /auth/login': [{ email: 'c.besson@materiauxdelta.example', password: 'motdepasse12', portal: 'partenaires', remember: false }],
    ...auth,
    'PUT /auth/preferences': [
      { theme: 'dark', display: STANDARD_DISPLAY },
      { theme: 'system', display: { ...LOW_VISION_PRESET, textSize: 140 } },
    ],
    'POST /portal/plans/:id/decision': [
      { accepted: true, reason: '' },
      { accepted: false, reason: 'Délai trop long' },
    ],
    'POST /portal/statement/pdf': [
      { from: '2026-11-01', to: '2026-11-30' },
      { from: '2026-10-16', to: '2026-11-15', remittanceId: 'r1' },
    ],
    'POST /portal/email-check': [{ email: 'contact@exemple.fr' }],
    'POST /portal/imports': [new TextEncoder().encode('debiteur;siret\r\n')],
    'POST /portal/attachments': [new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])],
    'POST /portal/requests/:id/answer': [
      { text: 'Voici le bon de livraison signé.', attachments: ['0197a3f2-6b1c-7d40-9a51-3e2f4c5d6e7f'] },
      { text: 'Nous sommes d’accord.', attachments: [] },
    ],
    'POST /portal/claims': [
      {
        debtor: 'Menuiserie Test',
        siret: '',
        email: 'contact@exemple.fr',
        phone: '',
        address: '1 rue du Test',
        invoices: [{ number: 'F-1', issuedOn: '2026-09-01', dueOn: '2026-10-01', amount: 125_050 }],
        attachments: ['piece-1'],
      },
    ],
  },
  debtor: {
    'POST /debtor/access': [
      { identifier: { kind: 'SIREN', value: '732829320' }, code: 'KXPM', remember: false },
      { identifier: { kind: 'REFERENCE', value: 'LGR-2026-00181' }, code: 'KXPM', remember: true },
    ],
    'POST /debtor/code-by-sms': [
      { kind: 'SIREN', value: '732829320' },
      { kind: 'REFERENCE', value: 'LGR-2026-00181' },
    ],
    'POST /debtor/cases/:id/plan/acceptance': [{ fingerprint: 'a'.repeat(64), total: 120_000, months: 3 }],
    'POST /debtor/cases/:id/plan/signature-code': [{ channel: 'SMS' }, { channel: 'EMAIL' }],
    'POST /debtor/cases/:id/plan/signature': [{ code: '042917', signerName: 'Marc Lefèvre', fingerprint: 'a'.repeat(64), total: 120_000, months: 3 }],
    'POST /debtor/limited/email-check': [{ email: 'contact@exemple.fr' }],
    'POST /debtor/limited/messages': [
      { name: 'Test', email: '', reference: '', text: 'Bonjour', attachments: [] },
      { name: 'Test', email: 'a@exemple.fr', reference: 'LGR-2026-00181', text: 'Bonjour', attachments: [{ id: 'f1', name: 'virement.pdf' }] },
    ],
    'POST /debtor/cases/:id/messages': [{ text: 'Bonjour', attachmentKind: 'TRANSFER_PROOF', attachments: [{ id: 'f1', name: 'virement.pdf' }] }],
    'POST /debtor/attachments': [new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])],
    'POST /debtor/cases/:id/requests': [
      { kind: 'PLAN', months: 6, note: '' },
      {
        kind: 'DISPUTE',
        reason: 'Le montant est erroné',
        text: 'La facture porte sur dix unités livrées sur douze.',
        attachments: [{ id: 'f1', name: 'bon.pdf' }],
      },
      { kind: 'ALREADY_PAID', paidOn: '2026-11-20', amount: 125_050, method: 'TRANSFER', attachments: [] },
      { kind: 'CALLBACK', phone: '06 12 34 56 78', slot: 'MORNING' },
    ],
  },
};
/** Only here may a body be empty: nothing to change, or a version to restore that is not named. */
const MAY_BE_EMPTY = [
  'POST /secrets/:id/rotate',
  'PUT /account/notifications',
  'PUT /cases/:id/coordinates/:coordinateId',
  'PUT /reminders/:id',
  'PUT /settings/:scope/:id',
  'POST /templates/:id/restore',
  'POST /transactional-emails/:id/restore',
  'POST /account/two-factor/webauthn/verify',
  'POST /accounting/bank/sync',
];
/** Answers of the browser, fields of a setting, terms of a contract: their content is checked further by the API. */
const OPEN = ['POST /account/two-factor/webauthn/verify', 'PUT /settings/:scope/:id'];
/** Their body is a file, not JSON: tested on their own below. */
const FILES = [
  'POST /documents/import',
  'POST /debtor/attachments',
  'POST /portal/attachments',
  'POST /portal/imports',
  'POST /imports/creditors/:id',
  'POST /creditors/:id/agreement',
  'POST /firm-signature/image',
  'POST /accounting/bank/imports',
  'POST /enrichment/jobs',
];
const ROUTES = (Object.keys(BODIES) as Portal[]).flatMap((portal) =>
  Object.entries(BODIES[portal] as Record<string, readonly unknown[]>)
    .filter(([route]) => !FILES.includes(route))
    .map(([route, bodies]) => ({
      portal,
      route,
      bodies,
      schema: (REQUEST_BODIES[portal] as Record<string, z.ZodType>)[route]!,
    })),
);
const real = (route: string) => route.split(' ') as [string, string];
const concrete = (path: string) => path.replace(/:\w+/gu, 'x1');

describe('every body of the portals', () => {
  it.each(ROUTES)('$portal $route: accepts what its screen sends, and loses nothing of it', ({ portal, route, bodies, schema }) => {
    expect(bodies.length).toBeGreaterThan(0);
    const [method, path] = real(route);
    for (const body of bodies) {
      expect(acceptsBody(portal, method, concrete(path), JSON.stringify(body)), JSON.stringify(body)).toBe(true);
      // A field that the contract does not know would never reach the API.
      expect(schema.parse(body)).toEqual(expect.objectContaining(body as object));
    }
  });

  it.each(ROUTES)('$portal $route: refuses an empty body, unless nothing is mandatory', ({ portal, route, schema }) => {
    expect(schema.safeParse({}).success).toBe(MAY_BE_EMPTY.includes(route));
    for (const nothing of [undefined, null, [], '', 'x', 0, true]) expect(schema.safeParse(nothing).success, JSON.stringify(nothing)).toBe(false);
    const [method, path] = real(route);
    expect(acceptsBody(portal, method, concrete(path), '{}')).toBe(MAY_BE_EMPTY.includes(route));
    expect(acceptsBody(portal, method, concrete(path), '[]')).toBe(false);
  });

  it('takes a file as a whole body, neither empty nor beyond 15 Mo', () => {
    const schema = REQUEST_BODIES.staff['POST /documents/import'];
    expect(schema.safeParse(new Uint8Array([1])).success).toBe(true);
    for (const wrong of [new Uint8Array(0), new Uint8Array(15 * 1024 * 1024 + 1), 'texte', { file: 'x' }, undefined])
      expect(schema.safeParse(wrong).success).toBe(false);
  });

  it('checks the type of each field, and drops the fields it does not know', () => {
    for (const { route, bodies, schema } of ROUTES.filter((item) => !OPEN.includes(item.route))) {
      for (const body of bodies as Record<string, unknown>[]) {
        for (const field of Object.keys(body)) {
          // The answer of a security key is opaque: checked by the API itself.
          if (field === 'response') continue;
          for (const wrong of [{ zz: 1 }, Number.NaN]) expect(schema.safeParse({ ...body, [field]: wrong }).success, `${route} ${field}`).toBe(false);
        }
        for (const forged of ['creditor_id', 'actorId', 'officer_id', 'isAdmin'])
          expect(schema.parse({ ...body, [forged]: 'zz' }), `${route} ${forged}`).not.toHaveProperty(forged);
      }
    }
  });

  it('is found by its own path, by no other method, and only in its portal', () => {
    for (const { portal, route, schema } of ROUTES) {
      const [method, path] = real(route);
      expect(requestBody(portal, method, concrete(path)), route).toBe(schema);
      expect(requestBody(portal, method, `${concrete(path)}/more`), route).not.toBe(schema);
      for (const other of ['GET', 'DELETE', 'PATCH', method.toLowerCase()]) expect(requestBody(portal, other, concrete(path)), `${other} ${path}`).toBeNull();
      if (portal === 'debtor') for (const other of ['staff', 'partner'] as const) expect(requestBody(other, method, concrete(path)), route).toBeNull();
    }
  });

  it('refuses the absence of a mandatory body', () => {
    for (const { portal, route } of ROUTES.filter((item) => !MAY_BE_EMPTY.includes(item.route))) {
      const [method, path] = real(route);
      expect(acceptsBody(portal, method, concrete(path), ''), route).toBe(false);
    }
  });
  it('refuses a body that is not JSON', () => {
    expect(acceptsBody('staff', 'POST', '/cases/demo/portal-messages', '{')).toBe(false);
  });
});

describe('ceilings', () => {
  const LONG = 40_000;
  const TEXTS = ['x'.repeat(LONG), `${'x'.repeat(LONG)}@legarec.fr`, 'Aa1!'.repeat(LONG / 4)];
  type Place = (string | number)[];
  const places = (value: unknown, path: Place = []): Place[] => {
    if (Array.isArray(value)) return value.length ? [path, ...places(value[0], [...path, 0])] : [];
    if (value && typeof value === 'object') return Object.entries(value).flatMap(([name, child]) => places(child, [...path, name]));
    return ['string', 'number'].includes(typeof value) ? [path] : [];
  };
  const change = (value: unknown, [head, ...tail]: Place, made: (current: unknown) => unknown): unknown => {
    if (head === undefined) return made(value);
    if (Array.isArray(value)) return value.map((item: unknown, index) => (index === head ? change(item, tail, made) : item));
    return { ...(value as object), [head]: change((value as Record<string, unknown>)[head], tail, made) };
  };
  /** Texts, lists and numbers of the body that may be as long or as big as the caller likes. */
  const open = (schema: z.ZodType, bodies: readonly unknown[]) => {
    const found = new Set<string>();
    for (const body of bodies) {
      for (const path of places(body)) {
        const name = path.map((part) => (typeof part === 'number' ? '[]' : `.${part}`)).join('');
        const list = (current: unknown) => Array.from({ length: 5_000 }, () => (current as unknown[])[0]);
        const tries = [...TEXTS, 1e12, -1e12].map((value) => change(body, path, (current) => (Array.isArray(current) ? list(current) : value)));
        // Spaces inside a valid text: what a check that removes them lets through, if nothing else stops it.
        const spaced: unknown[] = [];
        change(body, path, (current) => {
          // Inside, between two signs: around them, `trim()` takes them away.
          if (typeof current === 'string' && current.trim().length >= 2)
            spaced.push(change(body, path, () => `${current.slice(0, 1)}${' '.repeat(LONG)}${current.slice(1)}`));
          return current;
        });
        if ([...tries, ...spaced].some((attempt) => schema.safeParse(attempt).success)) found.add(name.slice(1));
      }
    }
    return [...found].sort();
  };

  it('are measured on real bodies', () => {
    const sample = z.object({
      a: z.string(),
      b: z.string().max(3),
      c: z.array(z.string().max(3)),
      d: z.array(z.string()).max(2),
      e: z.enum(['X']),
      f: z.email(),
      g: z.number().max(3),
      h: z.number().min(0).max(3),
    });
    expect(open(sample, [{ a: 'x', b: 'x', c: ['x'], d: ['x'], e: 'X', f: 'a@exemple.fr', g: 1, h: 1 }])).toEqual(['a', 'c', 'd[]', 'f', 'g']);
  });

  /** The file of a template, and its zones, are longer than any text: their own ceilings are proven below. */
  const FILES: Record<string, string[]> = {
    'POST /templates/:id/import': ['source', 'zones.corps', 'zones.objet'],
    'POST /templates/:id/draft': ['zones.corps', 'zones.objet'],
    'POST /transactional-emails/:id/import': ['source'],
    'POST /transactional-emails/:id/draft': ['source'],
  };
  it.each(ROUTES)('$portal $route: every text, every list and every number has one', ({ route, schema, bodies }) => {
    // The answer of a security key is opaque: checked by the API itself.
    if (OPEN.includes(route)) return;
    expect(open(schema, bodies).filter((place) => !place.startsWith('response'))).toEqual(FILES[route] ?? []);
  });

  it('bound what has no shape: the answer of a security key, and the settings', () => {
    const key = (size: number) => JSON.stringify({ method: 'WEBAUTHN', response: { id: 'x'.repeat(size) } });
    expect([1_000, 30_000].map((size) => acceptsBody('staff', 'POST', '/auth/two-factor', key(size)))).toEqual([true, false]);
    const settings = (count: number) => JSON.stringify(Object.fromEntries(Array.from({ length: count }, (_, index) => [`s${index}`, 'x'])));
    expect([100, 101].map((count) => acceptsBody('staff', 'PUT', '/settings/firm/rules', settings(count)))).toEqual([true, false]);
  });

  it('leave to the file of a template the size announced on its screen, and stop at the megabyte that the API reads', () => {
    const accepts = (size: number) =>
      acceptsBody('staff', 'POST', '/templates/t1/import', JSON.stringify({ fileName: 'modele.txt', source: 'x'.repeat(size) }));
    expect([accepts(TEMPLATE_MAX_BYTES), accepts(1_000_000), accepts(1_000_001)]).toEqual([true, true, false]);
    const drafts = (size: number) => [acceptsBody('staff', 'POST', '/transactional-emails/receipt/draft', JSON.stringify({ source: 'x'.repeat(size) }))];
    expect([...drafts(1_000_000), ...drafts(1_000_001)]).toEqual([true, false]);
    // The zones of a template (15/12/2026): 100 000 characters each, 20 at most; the file or the zones, never both.
    const zones = (size: number, count = 1) =>
      acceptsBody(
        'staff',
        'POST',
        '/templates/t1/draft',
        JSON.stringify({
          zones: Object.fromEntries(Array.from({ length: count }, (_, index) => [`z${index}`, 'x'.repeat(size)])),
          sample: 'bp',
          highlight: false,
        }),
      );
    expect([zones(100_000), zones(100_001), zones(1, 20), zones(1, 21)]).toEqual([true, false, true, false]);
    expect(acceptsBody('staff', 'POST', '/templates/t1/import', JSON.stringify({ fileName: 'a.txt', source: 'x', zones: { corps: 'x' } }))).toBe(false);
  });
});
