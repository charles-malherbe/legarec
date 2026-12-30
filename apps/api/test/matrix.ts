import { STANDARD_DISPLAY } from '@legarec/contracts';
import { randomBytes, randomUUID } from 'node:crypto';
import { AuthKeys } from '../src/modules/auth/keys';
import { recordingBinding } from '../src/modules/calls/recordings';
import { silentWav } from '../src/modules/calls/telephony';
import { Vault } from '../src/modules/vault/vault';
import { storageFor } from '../src/platform/storage/storage';
import type { TestApp } from './app';

/** Callers of the test set. `managerAlone` has lost the delegation; `liar` announces rights the table does not give. */
export type Caller =
  | 'nobody'
  | 'director'
  | 'manager'
  | 'managerAlone'
  | 'developer'
  | 'officerA'
  | 'officerB'
  | 'liar'
  | 'partnerA'
  | 'partnerB'
  | 'debtorA'
  | 'debtorB'
  /** n8n: a service account with its scope, and without it. */
  | 'service'
  | 'serviceWithout';

export interface MatrixEntry {
  /** Real path, for a route with parameters. Computed for each caller: what one of them does changes nothing for the next. */
  path?: (test: TestApp) => string | Promise<string>;
  body?: () => unknown;
  /** A body that is a file (PDF, unless `fileType` says otherwise). */
  file?: () => Uint8Array;
  fileType?: string;
  expect: Record<Caller, number>;
}

const everyone = (status: number): Record<Caller, number> => ({
  nobody: status,
  director: status,
  manager: status,
  managerAlone: status,
  developer: status,
  officerA: status,
  officerB: status,
  liar: status,
  partnerA: status,
  partnerB: status,
  debtorA: status,
  debtorB: status,
  service: status,
  serviceWithout: status,
});
type Some = Partial<Record<Caller, number>>;
/** Nobody signs in with the cookie of another portal. */
const elsewhere: Record<Caller, number> = { ...everyone(403), nobody: 401 };
/** The liar is a claims officer: what the guard lets through, PostgreSQL refuses. */
const staffOf = (status: number, some: Some = {}): Record<Caller, number> => ({
  ...elsewhere,
  ...{ director: status, manager: status, managerAlone: status, developer: status, officerA: status, officerB: status, liar: status },
  ...some,
});
/** The month before this one, in Paris: `2026-11`. */
const endedMonth = () => {
  const [year, month] = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' }).split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7);
};
const only = (some: Some): Record<Caller, number> => ({ ...elsewhere, ...some });
const supports = only({ director: 204, manager: 204, developer: 204 });
/** The team: also the Developer, who has the rights of the Director (19/12/2026). */
const team = supports;

/** « Pointage des virements » in « Propositions » (18/12/2026): the routes of the pointing answer; their common start back. */
async function matchingOn(test: TestApp): Promise<string> {
  await test.database.admin.query(
    `INSERT INTO settings (key, value, updated_by) SELECT 'technical.banque.pointage', to_jsonb('Propositions'::text), u.id FROM users u WHERE u.role = 'DIRECTOR'
     ORDER BY u.created_at LIMIT 1 ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
  );
  return '/staff/accounting/bank';
}

/** The Director in office created first: the Directeur signataire by default (question 378). */
let firstDirector = '';
/** A PNG of one pixel, read to its header (the signature of a Director, question 308). */
const PNG = () =>
  new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06,
    0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
  ]);

const token = randomBytes(32).toString('base64url');
const email = () => `${randomUUID()}@exemple.test`;
const member =
  (status: 'ACTIVE' | 'INVITED' | 'DISABLED', then = '', prepare?: (test: TestApp, id: string) => Promise<unknown>) =>
  async (test: TestApp) => {
    const { rows } = await test.database.admin.query<{ id: string }>(
      `INSERT INTO users (role, status, first_name, last_name, email, disabled_at)
     VALUES ('CLAIMS_OFFICER', $1::user_status, 'Nora', 'Test', $2, CASE WHEN $1::user_status = 'DISABLED' THEN now() END) RETURNING id`,
      [status, email()],
    );
    const { id } = rows[0]!;
    await prepare?.(test, id);
    return `/staff/members/${id}${then}`;
  };

const secret =
  (then: string, status = 'VALID') =>
  async (test: TestApp) => {
    await test.database.admin.query("DELETE FROM vault_secrets WHERE name = 'IA_API_KEY'");
    const { rows } = await test.database.admin.query<{ id: string }>(
      "INSERT INTO vault_secrets (name, value_cipher, status) VALUES ('IA_API_KEY', '\\x00', $1::secret_status) RETURNING id",
      [status],
    );
    return `/staff/secrets/${rows[0]!.id}/${then}`;
  };
/** Whoever holds cases, and the Developer, who has the rights of the Director (19/12/2026). */
const withCases = (status: number, some: Some = {}) =>
  only({ director: status, manager: status, managerAlone: status, developer: status, officerA: status, officerB: status, liar: status, ...some });
/** The Director, the Developer and the manager; the liar is let in by the guard, then shown nothing. */
const opens = (status: number) => only({ director: status, developer: status, manager: status, managerAlone: status, liar: status });
let lastCreditor = '';
const newCreditor = async (test: TestApp, path: string) => {
  const { rows } = await test.database.admin.query<{ id: string }>("INSERT INTO creditors (name) VALUES ('Nouveau') RETURNING id");
  lastCreditor = rows[0]!.id;
  return path;
};
let caseNumber = 50_000;
/** Held by nobody. */
/** The letter that came back from the address of a case (lot 7), as « Confirmer l'adresse » names it. */
const RETURNED_LETTER = randomUUID();
const newCase = async (test: TestApp) => {
  const debtor = await test.database.admin.query<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('INDIVIDUAL', 'X') RETURNING id");
  caseNumber += 1;
  const { rows } = await test.database.admin.query<{ id: string }>('INSERT INTO cases (reference, creditor_id, debtor_id) VALUES ($1, $2, $3) RETURNING id', [
    `LGR-2026-${caseNumber}`,
    test.s.creditorA,
    debtor.rows[0]!.id,
  ]);
  return { id: rows[0]!.id, creditorId: test.s.creditorA };
};

/** A letter read from MySendingBox, waiting for a person (13/12/2026). */
const letterImport = async (test: TestApp) => {
  const { rows } = await test.database.admin.query<{ id: string }>(
    `INSERT INTO letter_imports (provider_ref, sent_at, postage, recipient_name, recipient_postal_code, imported_by)
     VALUES ($1, now() - interval '30 days', 'REGISTERED_LETTER', 'Matrice SAS', '75002', $2) RETURNING id`,
    [`matrix_${randomUUID().replaceAll('-', '')}`, test.s.manager],
  );
  return rows[0]!.id;
};

/** A call of the manager on a case held by nobody, and its recording copied from 3CX (question 245). */
const recordedCall = async (test: TestApp) => {
  const made = await newCase(test);
  const { rows } = await test.database.admin.query<{ id: string }>(
    "INSERT INTO calls (case_id, creditor_id, direction, taken_by, ended_at, recording_announced) VALUES ($1, $2, 'OUTBOUND', $3, now(), true) RETURNING id",
    [made.id, made.creditorId, test.s.manager],
  );
  const id = randomUUID();
  const stored = await storageFor(test.config).put(new Vault(test.config).sealBytesFor(recordingBinding(id), silentWav(1)));
  await test.database.admin.query(
    'INSERT INTO call_recordings (id, call_id, case_id, creditor_id, storage_key, size_bytes, seconds) VALUES ($1, $2, $3, $4, $5, $6, 1)',
    [id, rows[0]!.id, made.id, made.creditorId, stored.key, stored.size],
  );
  return `/staff/calls/recordings/${rows[0]!.id}`;
};

/** A request of the firm waiting for its answer, on a case of creditor A held by nobody. */
const openRequest = async (test: TestApp) => {
  const made = await newCase(test);
  const { rows } = await test.database.admin.query<{ id: string }>(
    "INSERT INTO creditor_requests (case_id, creditor_id, topic, text, author_id) VALUES ($1, $2, 'OTHER', 'Bonjour', $3) RETURNING id",
    [made.id, made.creditorId, test.s.manager],
  );
  return { caseId: made.id, requestId: rows[0]!.id };
};

/** A file for the creditor asked by the manager on a case held by nobody (question 485). */
const creditorFile = async (test: TestApp) => {
  const made = await newCase(test);
  const { rows } = await test.database.admin.query<{ id: string }>(
    "INSERT INTO creditor_files (case_id, creditor_id, comments_digest, requested_by) VALUES ($1, $2, repeat('0', 64), $3) RETURNING id",
    [made.id, made.creditorId, test.s.manager],
  );
  return `/staff/cases/${made.id}/creditor-files/${rows[0]!.id}`;
};
/** A comment of the manager on a case held by nobody (« Commentaires », 17/12/2026). */
const managerComment = async (test: TestApp) => {
  const made = await newCase(test);
  const { rows } = await test.database.admin.query<{ id: string }>(
    "INSERT INTO case_comments (case_id, creditor_id, text, author_id) VALUES ($1, $2, 'Rappeler après le 5.', $3) RETURNING id",
    [made.id, made.creditorId, test.s.manager],
  );
  return `/staff/cases/${made.id}/comments/${rows[0]!.id}`;
};

/** Held by nobody, with one invoice of 100 € left to pay: an individual, so no interest nor indemnity. */
const owingCase = async (test: TestApp) => {
  const made = await newCase(test);
  await test.database.admin.query(
    "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, 'F-1', '2026-01-01', '2026-02-01', 10000, 10000)",
    [made.id, made.creditorId],
  );
  return made;
};
let gdprCase = '';
let reminderCase = '';
const plannedReminder = async (test: TestApp) => {
  const made = await newCase(test);
  const { rows } = await test.database.admin.query<{ id: string }>(
    "INSERT INTO planned_reminders (case_id, creditor_id, kind, due_on, title, created_by) VALUES ($1, $2, 'CALL', '2099-01-05', 'Appel', $3) RETURNING id",
    [made.id, made.creditorId, test.s.manager],
  );
  return `/staff/reminders/${rows[0]!.id}`;
};
let litigationCase = '';
let remindedCase = '';
/** A case held by nobody, already in litigation: its file, awaiting the agreement of the creditor or not. */
const litigationFile = (consent: 'NOT_NEEDED' | 'WAITING', suffix: string) => async (test: TestApp) => {
  const made = await newCase(test);
  await test.database.admin.query("UPDATE cases SET status = 'LITIGATION' WHERE id = $1", [made.id]);
  const { rows } = await test.database.admin.query<{ id: string }>(
    'INSERT INTO litigation_files (case_id, creditor_id, consent, created_by) VALUES ($1, $2, $3::litigation_consent, $4) RETURNING id',
    [made.id, made.creditorId, consent, test.s.manager],
  );
  return `/staff/litigation/${rows[0]!.id}${suffix}`;
};
const gdprRequest =
  (then: string, kind = 'ACCESS') =>
  async (test: TestApp) => {
    const made = await newCase(test);
    const { rows } = await test.database.admin.query<{ id: string }>(
      `INSERT INTO gdpr_requests (case_id, creditor_id, debtor_id, kind, origin, due_on, created_by)
     SELECT c.id, c.creditor_id, c.debtor_id, $3, 'Courrier', current_date + 30, $2 FROM cases c WHERE c.id = $1 RETURNING id`,
      [made.id, test.s.manager, kind],
    );
    return `/staff/gdpr/requests/${rows[0]!.id}${then}`;
  };
const cheque = () => ({
  method: 'CHEQUE',
  amount: 1000,
  chequeNumber: String(1_000_000 + Math.floor(Math.random() * 8_999_999)),
  bank: 'Banque',
  receivedOn: '2026-11-02',
  depositedOn: null,
});
/** A cheque received on a case held by nobody, allocated as an overpayment. */
const paymentPath = async (test: TestApp) => {
  const { id, creditorId } = await newCase(test);
  const { rows } = await test.database.admin.query<{ id: string }>(
    `WITH p AS (INSERT INTO payments (case_id, creditor_id, method, amount_cents, status, received_on, cheque_number, bank, recorded_by)
       VALUES ($1, $2, 'CHEQUE', 1000, 'RECEIVED', '2026-11-02', '1234567', 'Banque', $3) RETURNING id)
     INSERT INTO payment_allocations (case_id, creditor_id, payment_id, component, amount_cents) SELECT $1, $2, p.id, 'OVERPAYMENT', 1000 FROM p RETURNING payment_id AS id`,
    [id, creditorId, test.s.manager],
  );
  return `/staff/cases/${id}/payments/${rows[0]!.id}`;
};
/** A running plan of two installments on a case held by nobody that owes 100 € (17/12/2026). */
const runningPlan = async (test: TestApp) => {
  const { id, creditorId } = await owingCase(test);
  const { rows } = await test.database.admin.query<{ id: string }>(
    `WITH p AS (INSERT INTO payment_plans (case_id, creditor_id, total_cents, months, method, first_due_on, status, threshold_months, owned_by_director, requested_by)
       VALUES ($1, $2, 10000, 2, 'TRANSFER', '2099-01-15', 'ACTIVE', 6, false, $3) RETURNING id)
     INSERT INTO installments (case_id, creditor_id, plan_id, number, due_on, amount_cents)
     SELECT $1, $2, p.id, n, ('2099-01-15'::date + (n - 1) * 31), 5000 FROM p, generate_series(1, 2) n RETURNING plan_id AS id`,
    [id, creditorId, test.s.manager],
  );
  return rows[0]!.id;
};
/** A long plan asked on a case held by nobody, waiting for the manager. */
const pendingPlan = async (test: TestApp) => {
  const { id, creditorId } = await owingCase(test);
  const { rows } = await test.database.admin.query<{ id: string }>(
    `WITH p AS (INSERT INTO payment_plans (case_id, creditor_id, total_cents, months, method, first_due_on, status, threshold_months, owned_by_director, requested_by)
       VALUES ($1, $2, 10000, 8, 'TRANSFER', '2026-12-15', 'PENDING_MANAGER', 6, false, $3) RETURNING id)
     INSERT INTO plan_approvals (case_id, creditor_id, plan_id, step) SELECT $1, $2, p.id, 'COLLECTION_MANAGER' FROM p RETURNING plan_id AS id`,
    [id, creditorId, test.s.officerA],
  );
  return `/staff/payment-plans/requests/${rows[0]!.id}`;
};

/** A PDF of nothing, which ClamAV finds clean. */
const PDF = () => new TextEncoder().encode('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
/** A document of a case held by nobody, scanned and clean. */
const documentPath = async (test: TestApp, then: string) => {
  const { id, creditorId } = await newCase(test);
  const { rows } = await test.database.admin.query<{ id: string }>(
    `INSERT INTO documents (case_id, creditor_id, category, kind, title, original_name, storage_key, size_bytes, sha256, source, author_id, scan_status, scanned_at)
     VALUES ($1, $2, 'EVIDENCE', 'PDF', 'Pièce', 'piece.pdf', gen_random_uuid()::text, 10, repeat('0', 64), 'UPLOAD', $3, 'CLEAN', now()) RETURNING id`,
    [id, creditorId, test.s.manager],
  );
  return `/staff/documents/${rows[0]!.id}${then}`;
};
let filingCase = '';
/** A document to file, sent by the manager, and a case held by nobody where it may go (`filingCase`). */
const toFilePath = async (test: TestApp, then: string) => {
  filingCase = (await newCase(test)).id;
  const { rows } = await test.database.admin.query<{ id: string }>(
    `INSERT INTO documents (category, kind, title, original_name, storage_key, size_bytes, sha256, source, author_id, scan_status, scanned_at)
     VALUES ('EVIDENCE', 'PDF', 'Document importé', 'document.pdf', gen_random_uuid()::text, 10, repeat('0', 64), 'UPLOAD', $1, 'CLEAN', now()) RETURNING id`,
    [test.s.manager],
  );
  return `/staff/documents/${rows[0]!.id}${then}`;
};

/** A version of a template in the state asked for, alone of its kind. */
const templateIn = (code: string, state: 'CANCELLED' | 'IMPORTED' | 'WAITING', then: string) => async (test: TestApp) => {
  await test.database.admin.query(
    "UPDATE template_versions SET state = 'REJECTED' WHERE template_code = $1 AND state IN ('IMPORTED', 'RESTORED', 'WAITING', 'CANCELLED')",
    [code],
  );
  await test.database.admin.query(
    `INSERT INTO template_versions (template_code, source, file_name, accepted, checks, has_warnings, state, imported_by, format) VALUES ($1, '{"zones":{"corps":"x"}}', 'x.txt', true, '[]', false, $2, $3, 'text')`,
    [code, state, test.s.manager],
  );
  return `/staff/templates/${code}${then}`;
};
/** A version of a transactional e-mail in the state asked for (lot H3), alone of its kind. */
const emailIn = (id: string, state: 'CANCELLED' | 'IMPORTED' | 'WAITING', then: string) => async (test: TestApp) => {
  await templateIn(`email:${id}`, state, '')(test);
  return `/staff/transactional-emails/${id}${then}`;
};
let added = 0;
/** A template added by the firm, another one for each call, to be removed (13/12/2026). */
const customTemplate = async (test: TestApp) => {
  const code = `perso-${(++added).toString(16).padStart(12, '0')}`;
  await test.database.admin.query("INSERT INTO custom_templates (code, name, kind, created_by) VALUES ($1, $2, 'LETTER', $3)", [
    code,
    `Modèle de la matrice ${added}`,
    test.s.manager,
  ]);
  return `/staff/templates/${code}`;
};
/** A template of billing, shown or hidden before each call, so that every role meets the same state. */
const hiddenTemplate = (hidden: boolean, action: 'hide' | 'show') => async (test: TestApp) => {
  await test.database.admin.query("DELETE FROM hidden_templates WHERE code = 'dev-amiable'");
  if (hidden) await test.database.admin.query("INSERT INTO hidden_templates (code, hidden_by) VALUES ('dev-amiable', $1)", [test.s.manager]);
  return `/staff/templates/dev-amiable/${action}`;
};
let named = 0;
/** A scenario of the firm written for one call, at its first version (13/12/2026). */
const SCENARIO_STEPS = [{ day: 7, channel: 'EMAIL', title: 'Relance n°1, rappel amiable', active: true }];
const freshScenario = (then: string) => async (test: TestApp) => {
  const { rows } = await test.database.admin.query<{ id: string }>(
    'INSERT INTO reminder_scenarios (audience, name, steps) VALUES ($1, $2, $3::jsonb) RETURNING id',
    ['BUSINESS', `Scénario de la matrice ${++named}`, JSON.stringify(SCENARIO_STEPS)],
  );
  return `/staff/reminder-scenarios/${rows[0]!.id}${then}`;
};
/** The zones of a letter (15/12/2026): text only, its fields between braces. */
const TEMPLATE_ZONES = { objet: 'Relance', corps: 'Bonjour {{debiteur.raison_sociale}}' };
let sirens = 900_000_000;
/** A valid SIREN (Luhn) that names nobody, another one each time. */
const unknownSiren = (): string => {
  for (;;) {
    sirens += 1;
    const digits = String(sirens);
    const sum = [...digits].reverse().reduce((total, char, index) => {
      const value = Number(char) * (index % 2 === 1 ? 2 : 1);
      return total + (value > 9 ? value - 9 : value);
    }, 0);
    if (sum % 10 === 0) return digits;
  }
};

/** A PDF really written, shown to the debtor of the case of debtor A. */
const debtorDocument = async (test: TestApp, category: 'PAYMENT_PLAN' | 'RECEIPT') => {
  const stored = await storageFor(test.config).put(Buffer.from(PDF()));
  const { rows } = await test.database.admin.query<{ id: string }>(
    `INSERT INTO documents (case_id, creditor_id, category, kind, title, original_name, storage_key, size_bytes, sha256, source, visible_to_debtor, scan_status, scanned_at)
     SELECT c.id, c.creditor_id, $2, 'PDF', 'Document', 'document.pdf', $3, $4, $5, 'GENERATED', true, 'CLEAN', now() FROM cases c WHERE c.id = $1 RETURNING id`,
    [test.s.cases.ofA, category, stored.key, stored.size, stored.sha256],
  );
  return rows[0]!.id;
};
let invoices = 0;
/** The copy of an invoice of the case of debtor A, really written and found clean (question 271). */
const debtorInvoice = async (test: TestApp) => {
  const stored = await storageFor(test.config).put(Buffer.from(PDF()));
  invoices += 1;
  const { rows } = await test.database.admin.query<{ invoice_id: string }>(
    `WITH i AS (INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents)
       SELECT c.id, c.creditor_id, $5, current_date - 60, current_date - 30, 10000, 10000 FROM cases c WHERE c.id = $1 RETURNING id, case_id, creditor_id)
     INSERT INTO documents (case_id, creditor_id, invoice_id, category, kind, title, original_name, storage_key, size_bytes, sha256, source, scan_status, scanned_at)
     SELECT i.case_id, i.creditor_id, i.id, 'INVOICE', 'PDF', 'Document importé', 'document.pdf', $2, $3, $4, 'UPLOAD', 'CLEAN', now() FROM i RETURNING invoice_id`,
    [test.s.cases.ofA, stored.key, stored.size, stored.sha256, `COPIE-${invoices}`],
  );
  return `/debtor/cases/${test.s.cases.ofA}/invoices/${rows[0]!.invoice_id}/file`;
};
/** A PDF really written, shared with creditor A on its case (question 199). */
const partnerDocument = async (test: TestApp) => {
  const stored = await storageFor(test.config).put(Buffer.from(PDF()));
  const { rows } = await test.database.admin.query<{ id: string }>(
    `INSERT INTO documents (case_id, creditor_id, category, kind, title, original_name, storage_key, size_bytes, sha256, source, shared_with_creditor_at, scan_status, scanned_at)
     SELECT c.id, c.creditor_id, 'EVIDENCE', 'PDF', 'Document', 'document.pdf', $2, $3, $4, 'GENERATED', now(), 'CLEAN', now() FROM cases c WHERE c.id = $1 RETURNING id`,
    [test.s.cases.ofA, stored.key, stored.size, stored.sha256],
  );
  return `/partner/portal/documents/${rows[0]!.id}/file`;
};
/** A signed mandate agreement of creditor A, really written and found clean (question 198). */
const cleanAgreement = async (test: TestApp) => {
  const stored = await storageFor(test.config).put(Buffer.from(PDF()));
  await test.database.admin.query(
    `INSERT INTO creditor_agreements (creditor_id, storage_key, size_bytes, sha256, uploaded_by, scan_status, scanned_at)
     VALUES ($1, $2, $3, $4, $5, 'CLEAN', now())`,
    [test.s.creditorA, stored.key, stored.size, stored.sha256, test.s.director],
  );
};
const PLAN_FINGERPRINT = 'a'.repeat(64);
/** A plan proposed to debtor A, its PDF written: the plans left open on the case before are cancelled. */
const debtorPlan = async (test: TestApp, then: string) => {
  const caseId = test.s.cases.ofA;
  await test.database.admin.query(
    "UPDATE payment_plans SET status = 'CANCELLED' WHERE case_id = $1 AND status IN ('PENDING_MANAGER', 'WAITING_CREDITOR', 'WAITING_DEBTOR', 'ACTIVE')",
    [caseId],
  );
  const document = await debtorDocument(test, 'PAYMENT_PLAN');
  await test.database.admin.query(
    `WITH p AS (INSERT INTO payment_plans (case_id, creditor_id, total_cents, months, method, first_due_on, status, threshold_months, owned_by_director, requested_by, document_id, document_sha256)
       SELECT c.id, c.creditor_id, 10000, 2, 'TRANSFER', current_date + 30, 'WAITING_DEBTOR', 6, false, $2, $3, $4 FROM cases c WHERE c.id = $1 RETURNING id, case_id, creditor_id)
     INSERT INTO plan_approvals (case_id, creditor_id, plan_id, step) SELECT p.case_id, p.creditor_id, p.id, 'DEBTOR' FROM p`,
    [caseId, test.s.officerA, document, PLAN_FINGERPRINT],
  );
  return `/debtor/cases/${caseId}${then}`;
};
/** A mobile of the case of debtor A, where a code of signature may go (question 449). */
const debtorMobile = async (test: TestApp) => {
  await test.database.admin.query(
    `INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, status, source)
     SELECT c.id, c.creditor_id, 'PHONE', 'Mobile', '06 12 34 56 78', '0612345678', 'VERIFIED', 'IMPORT' FROM cases c WHERE c.id = $1
       AND NOT EXISTS (SELECT 1 FROM case_contacts k WHERE k.case_id = c.id AND k.value_normalized = '0612345678')`,
    [test.s.cases.ofA],
  );
};
/** A signature of a plan, sealed and its signed PDF written, as the API and the worker leave it (question 449). */
const signedPlan = async (test: TestApp, caseId: string) => {
  const stored = await storageFor(test.config).put(Buffer.from(PDF()));
  const { rows } = await test.database.admin.query<{ id: string }>(
    `WITH d AS (INSERT INTO documents (case_id, creditor_id, category, kind, title, original_name, storage_key, size_bytes, sha256, source, visible_to_debtor, scan_status, scanned_at)
       SELECT c.id, c.creditor_id, 'PAYMENT_PLAN', 'PDF', 'Document', 'document.pdf', $2, $3, $4, 'GENERATED', true, 'CLEAN', now() FROM cases c WHERE c.id = $1 RETURNING id, case_id, creditor_id),
     p AS (INSERT INTO payment_plans (case_id, creditor_id, total_cents, months, method, first_due_on, status, threshold_months, owned_by_director, requested_by, document_id, document_sha256, accepted_at)
       SELECT d.case_id, d.creditor_id, 10000, 2, 'TRANSFER', current_date + 30, 'ACTIVE', 6, false, $5, d.id, $4, now() FROM d RETURNING id, case_id, creditor_id, document_id)
     INSERT INTO plan_signatures (plan_id, case_id, creditor_id, signer_name, ip, user_agent, code_channel, code_destination_masked, consent_text, consent_version, document_id, document_sha256, seal, signed_document_id)
     SELECT p.id, p.case_id, p.creditor_id, 'Marc Test', '192.0.2.1', 'Test', 'SMS', '06 •• •• •• 78', 'J’ai lu l’échéancier.', '2026-12-12', p.document_id, $4, decode(repeat('00', 32), 'hex'), p.document_id FROM p
     RETURNING plan_id AS id`,
    [caseId, stored.key, stored.size, stored.sha256, test.s.manager],
  );
  return rows[0]!.id;
};
let receipts = 90_000;
/** A receipt of a cheque cashed on the case of debtor A, its PDF written. */
const debtorReceipt = async (test: TestApp) => {
  const caseId = test.s.cases.ofA;
  const document = await debtorDocument(test, 'RECEIPT');
  receipts += 1;
  const { rows } = await test.database.admin.query<{ id: string }>(
    `WITH p AS (INSERT INTO payments (case_id, creditor_id, method, amount_cents, status, received_on, settled_at, cheque_number, bank, recorded_by)
       SELECT c.id, c.creditor_id, 'CHEQUE', 100, 'CASHED', current_date, now(), $5, 'Banque', $2 FROM cases c WHERE c.id = $1 RETURNING id, case_id, creditor_id),
     a AS (INSERT INTO payment_allocations (case_id, creditor_id, payment_id, component, amount_cents) SELECT p.case_id, p.creditor_id, p.id, 'OVERPAYMENT', 100 FROM p)
     INSERT INTO receipts (case_id, creditor_id, payment_id, number, document_id) SELECT p.case_id, p.creditor_id, p.id, $3, $4 FROM p RETURNING id`,
    [caseId, test.s.manager, `Q-2026-${receipts}`, document, String(receipts).padStart(7, '0')],
  );
  return `/debtor/cases/${caseId}/receipts/${rows[0]!.id}/file`;
};

/** A long plan of a case of creditor A, approved by the manager, waiting for the creditor. */
const creditorPlan = async (test: TestApp) => {
  const { id, creditorId } = await owingCase(test);
  const { rows } = await test.database.admin.query<{ id: string }>(
    `WITH p AS (INSERT INTO payment_plans (case_id, creditor_id, total_cents, months, method, first_due_on, status, threshold_months, owned_by_director, requested_by)
       VALUES ($1, $2, 10000, 8, 'TRANSFER', '2026-12-15', 'WAITING_CREDITOR', 6, false, $3) RETURNING id)
     INSERT INTO plan_approvals (case_id, creditor_id, plan_id, step) SELECT $1, $2, p.id, 'CREDITOR' FROM p RETURNING plan_id AS id`,
    [id, creditorId, test.s.officerA],
  );
  return `/partner/portal/plans/${rows[0]!.id}/decision`;
};
const INVOICE_OF_CLAIM = { number: 'F-1', issuedOn: '2026-09-01', dueOn: '2026-10-01', amount: 10000 };
let assigned: unknown;
let planned: unknown;
let rateTurn = 0;
const INVOICE = { number: 'F-1', externalRef: '', issuedOn: '2026-01-01', dueOn: '2026-02-01', amount: 100, left: 100 };
const CASE = {
  mandateId: 'x',
  externalReference: '',
  kind: 'INDIVIDUAL',
  number: '',
  name: 'X',
  nameConfirmed: true,
  legalForm: '',
  address: 'x',
  postalCode: '69000',
  city: 'Lyon',
  contactName: '',
  contactTitle: '',
  contacts: [],
  invoices: [INVOICE],
  scenario: 'CONSUMER',
  toMe: true,
  expected: { principal: 100, invoices: 1 },
};
let settingTurn = 0;
const VAULT_ENTRY = { name: 'Impôts', site: '', login: '', password: 'valeur-fictive', note: '' };
const technical = only({ director: 204, developer: 204 });
/** A live service account, held by nobody's token. */
const serviceAccount = (then: string) => async (test: TestApp) => {
  const { rows } = await test.database.admin.query<{ id: string }>(
    "INSERT INTO service_accounts (name, scopes, token_hash, created_by) VALUES ($1, '{STATUS}', $2, $3) RETURNING id",
    [`n8n ${randomUUID()}`, randomBytes(32), test.s.director],
  );
  return `/staff/service-accounts/${rows[0]!.id}/${then}`;
};
const hidden = { ...technical, liar: 404 };
const apiKey = async (test: TestApp) => {
  // Ten live keys at most: those of the former callers make room.
  await test.database.admin.query('UPDATE api_keys SET token_hash = NULL, revoked_at = now(), revoked_by = created_by WHERE revoked_at IS NULL');
  const { rows } = await test.database.admin.query<{ id: string }>(
    "INSERT INTO api_keys (name, token_hash, created_by, expires_at) VALUES ($1, $2, $3, now() + interval '90 days') RETURNING id",
    [`outil ${randomUUID()}`, randomBytes(32), test.s.director],
  );
  return `/staff/api-keys/${rows[0]!.id}/revoke`;
};

/** A function mailbox, done at OVH, with what a route needs on it. */
const mailbox =
  (then = '', prepare?: (test: TestApp, id: string) => Promise<string>) =>
  async (test: TestApp) => {
    const { rows } = await test.database.admin.query<{ id: string }>(
      "INSERT INTO mailboxes (address, kind, size_mb, ovh_state, password_changed_at) VALUES ($1, 'FUNCTION', 5000, 'DONE', now()) RETURNING id",
      [`f${randomBytes(6).toString('hex')}@legarec.fr`],
    );
    const { id } = rows[0]!;
    return `/staff/mailboxes/${id}${then}${prepare ? `/${await prepare(test, id)}` : ''}`;
  };
/** The address of the last mailbox drawn: typed again to remove it. */
let lastMailbox = '';
/** A function mailbox, done at OVH, to remove. */
const mailboxToRemove = async (test: TestApp) => {
  lastMailbox = `f${randomBytes(6).toString('hex')}@legarec.fr`;
  const { rows } = await test.database.admin.query<{ id: string }>(
    "INSERT INTO mailboxes (address, kind, size_mb, ovh_state, password_changed_at) VALUES ($1, 'FUNCTION', 5000, 'DONE', now()) RETURNING id",
    [lastMailbox],
  );
  return `/staff/mailboxes/${rows[0]!.id}/remove`;
};
const redirection = async (test: TestApp, mailboxId: string) =>
  (
    await test.database.admin.query<{ id: string }>(
      "INSERT INTO mailbox_redirections (mailbox_id, target, ovh_id, ovh_state) VALUES ($1, 'suivi@exemple.test', 'sim-1', 'DONE') RETURNING id",
      [mailboxId],
    )
  ).rows[0]!.id;
/** A message received from the contact of a case held by nobody, in recouvrement@. */
const conversation = (then: string) => async (test: TestApp) => {
  const made = await newCase(test);
  const { rows } = await test.database.admin.query<{ id: string }>(
    `WITH box AS (SELECT id FROM mailboxes WHERE protected),
     made AS (INSERT INTO conversations (kind, case_id, creditor_id, mailbox_id, counterpart, counterpart_name, subject)
       SELECT 'EMAIL', $1, $2, box.id, 'compta@debiteur.example', 'Compta', 'Votre relance' FROM box RETURNING id, mailbox_id)
     INSERT INTO exchanges (conversation_id, case_id, creditor_id, channel, direction, state, mailbox_id, counterpart, text)
     SELECT made.id, $1, $2, 'EMAIL', 'IN', 'RECEIVED', made.mailbox_id, 'compta@debiteur.example', 'Bonjour' FROM made RETURNING conversation_id AS id`,
    [made.id, made.creditorId],
  );
  return `/staff/emails/${rows[0]!.id}${then}`;
};
/** The case an SMS without one is linked to: drawn with the conversation, read by the body. */
let smsTarget = '';
/** An SMS conversation: on a case held by nobody, or, `unknown`, of a number no case knows, its case made aside. */
const smsConversation =
  (then: string, unknown = false) =>
  async (test: TestApp) => {
    const made = await newCase(test);
    smsTarget = made.id;
    const number = `069${String(randomBytes(4).readUInt32BE() % 10_000_000).padStart(7, '0')}`;
    const { rows } = await test.database.admin.query<{ id: string }>(
      `WITH made AS (INSERT INTO conversations (kind, case_id, creditor_id, counterpart, counterpart_name)
       VALUES ('SMS', $1, $2, $3, '') RETURNING id)
     INSERT INTO exchanges (conversation_id, case_id, creditor_id, channel, direction, state, counterpart, text)
     SELECT made.id, $1, $2, 'SMS', 'IN', 'RECEIVED', $3, 'Bonjour' FROM made RETURNING conversation_id AS id`,
      unknown ? [null, null, number] : [made.id, made.creditorId, number],
    );
    return `/staff/sms/${rows[0]!.id}${then}`;
  };
const mailboxRequest = async (test: TestApp) => {
  const local = `n${randomBytes(6).toString('hex')}`;
  const { rows } = await test.database.admin.query<{ id: string }>(
    `WITH invited AS (INSERT INTO users (role, status, first_name, last_name, email, invited_by, invited_at)
       VALUES ('CLAIMS_OFFICER', 'INVITED', 'Nora', 'Test', $1, $2, now()) RETURNING id)
     INSERT INTO mailbox_requests (user_id, local, requested_by) SELECT id, $3, $2 FROM invited RETURNING id`,
    [`${local}@legarec.fr`, test.s.director, local],
  );
  return `/staff/mailboxes/requests/${rows[0]!.id}`;
};

const creditor =
  (then = '', prepare?: (test: TestApp, id: string) => Promise<string>) =>
  async (test: TestApp) => {
    const { rows } = await test.database.admin.query<{ id: string }>("INSERT INTO creditors (name) VALUES ('Nouveau') RETURNING id");
    const { id } = rows[0]!;
    return `/staff/creditors/${id}${then}${prepare ? await prepare(test, id) : ''}`;
  };
const bankAccount = (then: string) => async (test: TestApp, id: string) => {
  const { rows } = await test.database.admin.query<{ id: string }>(
    "INSERT INTO creditor_bank_accounts (creditor_id, holder, iban_cipher, iban_masked, bic, created_by) VALUES ($1, 'x', '\\x00', 'GB82 •••• •••• 5432', 'PSSTFRPPXXX', $2) RETURNING id",
    // Typed by someone else: whoever types it never confirms it (question 142).
    [id, test.s.officerA],
  );
  return `/bank-accounts/${rows[0]!.id}/${then}`;
};
const creditorBody = () => ({
  identity: {
    legalName: 'X',
    name: 'X',
    sector: '',
    vatNumber: '',
    address: 'x',
    postalCode: '69000',
    city: 'Lyon',
    managerId: null,
    portalEnabled: true,
  },
  contacts: [{ name: 'X', title: '', email: email(), phone: '', isMain: true }],
});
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
const ACCOUNT = { holder: 'X', iban: 'GB82 WEST 1234 5698 7654 32', bic: 'PSSTFRPPXXX' };

/** The same sign-in on both portals, open to whoever is there: the answer does not depend on it. */
const signIn = (portal: 'staff' | 'partner'): Record<string, MatrixEntry> => {
  const code = () => ({ code: 'xxxxxx' });
  const password = () => ({ password: 'un-mot-de-passe-choisi' });
  return {
    [`POST /${portal}/auth/login`]: {
      body: () =>
        portal === 'staff'
          ? { identifier: email(), password: 'un-mot-de-passe', portal: 'espace' }
          : { email: email(), password: 'un-mot-de-passe', portal: 'partenaires' },
      expect: everyone(401),
    },
    [`POST /${portal}/auth/two-factor`]: { body: () => ({ method: 'TOTP', code: '000000' }), expect: everyone(401) },
    [`POST /${portal}/auth/two-factor/webauthn`]: { expect: everyone(401) },
    [`POST /${portal}/auth/setup/totp`]: { expect: everyone(401) },
    [`POST /${portal}/auth/setup/totp/verify`]: { body: code, expect: everyone(401) },
    [`POST /${portal}/auth/logout`]: { expect: everyone(204) },
    [`POST /${portal}/auth/forgot-password`]: { body: () => (portal === 'staff' ? { identifier: email() } : { email: email() }), expect: everyone(204) },
    [`GET /${portal}/auth/reset/:token`]: { path: () => `/${portal}/auth/reset/${token}`, expect: everyone(410) },
    [`POST /${portal}/auth/reset/:token`]: { path: () => `/${portal}/auth/reset/${token}`, body: password, expect: everyone(410) },
    [`GET /${portal}/auth/invitation/:token`]: { path: () => `/${portal}/auth/invitation/${token}`, expect: everyone(410) },
    [`POST /${portal}/auth/invitation/:token/password`]: { path: () => `/${portal}/auth/invitation/${token}/password`, body: password, expect: everyone(410) },
    [`POST /${portal}/auth/invitation/:token/totp`]: { path: () => `/${portal}/auth/invitation/${token}/totp`, body: code, expect: everyone(410) },
  };
};

/** Every route of the API, with the answer expected for every caller. A route missing here fails `pnpm verifier`. */
export const MATRIX: Record<string, MatrixEntry> = {
  'GET /health': { expect: everyone(200) },
  // The legal notice (26/12/2026), open to whoever is there.
  'GET /staff/legal-notice': { expect: everyone(200) },
  'GET /partner/legal-notice': { expect: everyone(200) },
  'GET /debtor/legal-notice': { expect: everyone(200) },

  // Nobody signs in: without the signature of Resend, the same refusal for all (`resend-events.test.ts`).
  // The public site (26/12/2026): whoever asks, signed in elsewhere or not. A robot (the hidden field) writes nothing.
  'GET /public/site': { expect: everyone(200) },
  'POST /public/contact': {
    body: () => ({
      id: randomUUID(),
      profile: 'DEBTOR',
      name: 'Marc Lefèvre',
      email: 'marc@exemple.fr',
      reason: 'OTHER',
      reference: 'LGR-2026-00142',
      message: 'Bonjour',
      website: 'https://exemple.fr',
    }),
    expect: everyone(204),
  },
  'POST /hooks/resend': { body: () => ({ type: 'email.delivered' }), expect: everyone(401) },
  'POST /hooks/mysendingbox': { body: () => ({ event: { name: 'letter.distributed', letter: 'unknown_letter' } }), expect: everyone(204) },
  'POST /hooks/smspartner/:token': { body: () => ({ type: 'response', phone_number: '+33699000101', text: 'Bonjour', message_id: 1 }), expect: everyone(401) },
  ...signIn('staff'),
  ...signIn('partner'),
  'GET /staff/auth/session': { expect: staffOf(200) },
  // Lock screen (12/12/2026): nobody of the test set has chosen a code yet; unlocked by the cookie alone (`locks.test.ts`).
  'POST /staff/auth/lock': { expect: staffOf(409) },
  'POST /staff/auth/unlock': { body: () => ({ code: '1234' }), expect: everyone(401) },
  'GET /partner/auth/session': { expect: only({ partnerA: 200, partnerB: 200 }) },
  'PUT /staff/auth/preferences': { body: () => ({ theme: 'dark', density: 'compact' }), expect: staffOf(204) },
  'PUT /partner/auth/preferences': { body: () => ({ theme: 'light', display: STANDARD_DISPLAY }), expect: only({ partnerA: 204, partnerB: 204 }) },

  'GET /staff/account': { expect: staffOf(200) },
  'GET /staff/account/signature': { expect: staffOf(200) },
  // One's own activity: never the Developer, who sees no case.
  'GET /staff/account/activity': { expect: staffOf(200, { developer: 200 }) },
  'PUT /staff/account/profile': { body: () => ({ personalMobile: '' }), expect: staffOf(204) },
  'PUT /staff/account/absence': { body: () => ({ substituteId: '', from: '', to: '', autoReply: false }), expect: staffOf(204) },
  'PUT /staff/account/notifications': { body: () => ({ dailySummary: false }), expect: staffOf(204) },
  'PUT /staff/account/password': { body: () => ({ current: 'inconnu', next: 'un-mot-de-passe-2026!' }), expect: staffOf(422) },
  'POST /staff/account/two-factor/totp': { expect: staffOf(200) },
  'POST /staff/account/two-factor/totp/verify': { body: () => ({ code: 'xxxxxx' }), expect: staffOf(422) },
  'POST /staff/account/two-factor/webauthn': { expect: staffOf(200) },
  'POST /staff/account/two-factor/webauthn/verify': { body: () => ({}), expect: staffOf(422) },
  // Always required of the Developer.
  'DELETE /staff/account/two-factor': { expect: staffOf(204, { developer: 403 }) },
  'DELETE /staff/account/sessions/:id': { path: () => `/staff/account/sessions/${randomUUID()}`, expect: staffOf(404) },
  'DELETE /staff/account/sessions': { expect: staffOf(204) },
  'PUT /staff/account/unlock-code': { body: () => ({ code: '2580' }), expect: staffOf(204) },
  'DELETE /staff/account/unlock-code': { expect: staffOf(204) },
  // One's own vault (24/12/2026): what someone else keeps is unknown, whatever the role (personal-vault.test.ts).
  'GET /staff/account/vault': { expect: staffOf(200) },
  'POST /staff/account/vault': { body: () => VAULT_ENTRY, expect: staffOf(204) },
  'PUT /staff/account/vault/:id': { path: () => `/staff/account/vault/${randomUUID()}`, body: () => VAULT_ENTRY, expect: staffOf(404) },
  'POST /staff/account/vault/:id/reveal': { path: () => `/staff/account/vault/${randomUUID()}/reveal`, expect: staffOf(404) },
  'DELETE /staff/account/vault/:id': { path: () => `/staff/account/vault/${randomUUID()}`, expect: staffOf(404) },
  // « Changer mon rôle » (17/12/2026): the Director alone; here they would leave the firm without a Director, or take the role of the manager.
  'PUT /staff/account/role': { body: () => ({ role: 'COLLECTION_MANAGER' }), expect: staffOf(403, { director: 409 }) },

  'GET /staff/members': { expect: staffOf(200, { officerA: 403, officerB: 403 }) },
  'POST /staff/members': {
    body: () => ({ firstName: 'Nora', lastName: 'Test', role: 'CLAIMS_OFFICER', email: `n${randomBytes(6).toString('hex')}@legarec.fr` }),
    expect: team,
  },
  'GET /staff/members/:id/activity': {
    path: member('ACTIVE', '/activity'),
    expect: only({ developer: 200, director: 200, manager: 200, managerAlone: 200, liar: 403 }),
  },
  'DELETE /staff/members/:id': { path: member('INVITED'), expect: team },
  'POST /staff/members/:id/invitation-link': { path: member('INVITED', '/invitation-link'), expect: only({ director: 200, manager: 200, developer: 200 }) },
  'POST /staff/members/:id/disable': { path: member('ACTIVE', '/disable'), body: () => ({ reason: 'Départ', cases: 0 }), expect: team },
  'POST /staff/members/:id/enable': { path: member('DISABLED', '/enable'), expect: team },
  // « Supprimer » (10/12/2026): an account never used, deleted for good; with the rights of « Désactiver ».
  'POST /staff/members/:id/erase': {
    path: member('DISABLED', '/erase'),
    body: () => ({ cases: 0, erase: true }),
    expect: only({ director: 200, manager: 200, developer: 200 }),
  },
  // A creditor's account: its address may change, never by the Developer.
  'PUT /staff/members/:id': {
    path: async (test) => {
      const { rows } = await test.database.admin.query<{ id: string }>(
        `INSERT INTO users (role, status, first_name, last_name, email, creditor_id)
         VALUES ('CREDITOR', 'ACTIVE', 'Nora', 'Test', $1, (SELECT id FROM creditors ORDER BY name LIMIT 1)) RETURNING id`,
        [email()],
      );
      return `/staff/members/${rows[0]!.id}`;
    },
    body: () => ({ firstName: 'Nora', lastName: 'Martin', email: email() }),
    // The Developer does not even read it, though the administrative delegation shows them the creditors (question 275).
    expect: only({ director: 204, manager: 204, developer: 204 }),
  },
  // The role of the manager is taken (several Directors and Developers since 07/12/2026): what the test of the members proves otherwise.
  'PUT /staff/members/:id/role': {
    path: member('ACTIVE', '/role'),
    body: () => ({ role: 'COLLECTION_MANAGER' }),
    expect: only({ director: 409, manager: 409, developer: 409, liar: 409 }),
  },
  'PUT /staff/members/:id/extension': {
    path: member('ACTIVE', '/extension'),
    body: () => ({ extension: '118' }),
    expect: only({ developer: 204, director: 204 }),
  },
  'POST /staff/members/:id/reset-link': { path: member('ACTIVE', '/reset-link'), expect: supports },
  'POST /staff/members/:id/require-2fa': { path: member('ACTIVE', '/require-2fa'), expect: supports },
  // That of the team: the Director and the Developer.
  'POST /staff/members/:id/reset-2fa': {
    path: member('ACTIVE', '/reset-2fa', (test, id) =>
      test.database.admin.query("INSERT INTO second_factors (user_id, kind, secret_cipher, confirmed_at) VALUES ($1, 'TOTP', '\\x00', now())", [id]),
    ),
    expect: only({ director: 204, developer: 204 }),
  },
  'POST /staff/members/:id/unlock': {
    path: member('ACTIVE', '/unlock', (test, id) =>
      test.database.admin.query("INSERT INTO lockouts (key_hash, scope, failures, locked_until) VALUES ($1, 'SECOND_FACTOR', 5, now() + interval '1 hour')", [
        new AuthKeys(test.config).attempt('second-factor', id),
      ]),
    ),
    expect: supports,
  },

  'GET /staff/shell': { expect: staffOf(200) },
  'POST /staff/search': { body: () => ({ query: 'ALPHA' }), expect: staffOf(200) },
  'GET /staff/auth/proof': { expect: staffOf(200) },
  'POST /staff/auth/proof/webauthn': { expect: staffOf(200) },
  // No account of the test set has a password nor a second factor: refused, and counted.
  'POST /staff/auth/proof': { body: () => ({ method: 'TOTP', code: '123456' }), expect: staffOf(422) },
  'GET /staff/delegations': { expect: only({ developer: 200, director: 200, liar: 200 }) },
  'PUT /staff/delegations/:holder/:kind': {
    path: () => '/staff/delegations/manager/administrative',
    body: () => ({ active: true }),
    // The Developer has the rights of the Director (19/12/2026); his own delegations are gone.
    expect: only({ director: 204, developer: 204 }),
  },
  'POST /staff/support-tickets': { body: () => ({ subject: 'Question', message: 'Une question du banc de test.' }), expect: staffOf(200) },
  // « État des services » of the help page (13/12/2026): the whole team, the same closed list.
  'GET /staff/services-status': { expect: staffOf(200) },
  // The liar sees nothing of it.
  // The Developer too, reading for the Director with the administrative delegation (question 275).
  'POST /staff/cases/search': { body: () => ({ query: '' }), expect: withCases(200, { developer: 200 }) },
  'POST /staff/cases/export': { body: () => ({ query: '' }), expect: withCases(200) },
  'POST /staff/cases/exchanges': { body: () => ({ query: '' }), expect: withCases(200) },
  'POST /staff/cases/exchanges/export': { body: () => ({ query: '' }), expect: withCases(200) },
  'GET /staff/cases/choices': { expect: opens(200) },
  // The liar sees no creditor but those of their cases: the one that is asked has none.
  'POST /staff/cases/check': {
    path: (test) => newCreditor(test, '/staff/cases/check'),
    body: () => ({ creditorId: lastCreditor, number: '' }),
    expect: { ...opens(200), liar: 404 },
  },
  // Notes from a file: a reading, then nothing done when the summary confirmed is not the one of now. The liar passes the
  // guard: the policies show them their own cases alone, and `app.import_case_note` refuses them.
  'POST /staff/cases/notes/preview': {
    body: () => ({ lines: [{ line: 2, invoice: 'ABSENTE-0', on: '2026-02-03', text: 'Note' }] }),
    expect: only({ director: 200, developer: 200, liar: 200 }),
  },
  'POST /staff/cases/notes/import': {
    body: () => ({ lines: [{ line: 2, invoice: 'ABSENTE-0', on: '2026-02-03', text: 'Note' }], expected: 1 }),
    expect: only({ director: 409, developer: 409, liar: 409 }),
  },
  'POST /staff/cases/assign': {
    path: async (test) => {
      assigned = { ids: [(await newCase(test)).id], officerId: test.s.director };
      return '/staff/cases/assign';
    },
    body: () => assigned,
    expect: only({ director: 204, manager: 204, developer: 204, liar: 403 }),
  },
  // Without a mandate: what the test of the cases proves otherwise.
  'POST /staff/cases': {
    path: (test) => newCreditor(test, '/staff/cases'),
    body: () => ({ ...CASE, creditorId: lastCreditor }),
    expect: { ...opens(409), liar: 404 },
  },
  'GET /staff/cases/:id': {
    path: (test) => `/staff/cases/${test.s.cases.ofA}`,
    // « Accès refusé » for a case of someone else (question 141).
    expect: { ...withCases(200, { developer: 200 }), officerB: 403 },
  },
  // Held by nobody: the manager acts on it.
  'POST /staff/cases/:id/invoices': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/invoices`,
    body: () => ({ version: 1, invoices: [INVOICE], expected: { principal: 100, invoices: 1 } }),
    expect: only({ developer: 204, director: 403, manager: 204, managerAlone: 204, liar: 404 }),
  },
  'GET /staff/cases/:id/access-code': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/access-code`,
    expect: only({ director: 403, manager: 200, managerAlone: 200, officerA: 404, officerB: 404, liar: 404 }),
  },
  'POST /staff/cases/:id/access-code/regenerate': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/access-code/regenerate`,
    body: () => ({ version: 1 }),
    expect: only({ director: 403, manager: 204, managerAlone: 204, officerA: 404, officerB: 404, liar: 404 }),
  },
  // Claims deposited by creditors (question 155): the Director and the manager in their own right.
  'GET /staff/deposits': { path: () => '/staff/deposits', expect: only({ developer: 200, director: 200, manager: 200, managerAlone: 200, liar: 200 }) },
  'POST /staff/deposits/:id/accept': {
    path: () => `/staff/deposits/${randomUUID()}/accept`,
    body: () => ({ expectedTotal: 100 }),
    expect: only({ developer: 404, director: 404, manager: 404, managerAlone: 404, liar: 403 }),
  },
  'POST /staff/deposits/:id/refuse': {
    path: () => `/staff/deposits/${randomUUID()}/refuse`,
    body: () => ({ reason: 'Motif du refus' }),
    expect: only({ developer: 404, director: 404, manager: 404, managerAlone: 404, liar: 403 }),
  },
  // The Director's import of claims for a creditor (30/11/2026): the Director alone; the file of the matrix is a PDF.
  'POST /staff/imports/creditors/:id': {
    path: (test) => `/staff/imports/creditors/${test.s.creditorA}`,
    file: PDF,
    expect: only({ developer: 422, director: 422, liar: 422 }),
  },
  // The columns of a file that lacks those of the model (06/12/2026): the Director alone, on their own import.
  'POST /staff/imports/:id/columns': {
    path: () => `/staff/imports/${randomUUID()}/columns`,
    body: () => ({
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
    }),
    expect: only({ developer: 404, director: 404, liar: 404 }),
  },
  'POST /staff/imports/:id/ai-columns': { path: () => `/staff/imports/${randomUUID()}/ai-columns`, expect: only({ developer: 404, director: 404, liar: 404 }) },
  'GET /staff/imports/:id/ai-columns': { path: () => `/staff/imports/${randomUUID()}/ai-columns`, expect: only({ developer: 200, director: 200, liar: 200 }) },
  'POST /staff/imports/ai-columns/:id/decision': {
    path: () => `/staff/imports/ai-columns/${randomUUID()}/decision`,
    body: () => ({ decision: 'ACCEPTED' }),
    expect: only({ developer: 404, director: 404, liar: 404 }),
  },
  'POST /staff/imports/:id/confirm': {
    path: () => `/staff/imports/${randomUUID()}/confirm`,
    body: () => ({ expected: 1 }),
    expect: only({ developer: 404, director: 404, liar: 404 }),
  },
  'POST /staff/cases/:id/notes': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/notes`,
    body: () => ({ text: 'Rappeler après le 5.' }),
    expect: only({ director: 403, manager: 204, managerAlone: 204, officerA: 404, officerB: 404, liar: 404 }),
  },
  // The assistant is off: the manager is told so; the Director does not act on the case.
  'POST /staff/cases/:id/notes/ai-draft': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/notes/ai-draft`,
    expect: only({ director: 403, manager: 409, managerAlone: 409, officerA: 404, officerB: 404, liar: 404 }),
  },
  // A summary nobody asked.
  'GET /staff/cases/:id/notes/ai-draft/:askId': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/notes/ai-draft/${randomUUID()}`,
    expect: only({ developer: 404, director: 403, manager: 404, managerAlone: 404, officerA: 404, officerB: 404, liar: 404 }),
  },
  // « Commentaires » (17/12/2026): read with the case, written on a case one acts on; the officers do not see a case of nobody.
  'GET /staff/cases/:id/comments': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/comments`,
    expect: only({ director: 200, manager: 200, managerAlone: 200, developer: 200, officerA: 404, officerB: 404, liar: 404 }),
  },
  'POST /staff/cases/:id/comments': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/comments`,
    body: () => ({ invoiceId: null, text: 'Rappeler après le 5.' }),
    expect: only({ director: 403, manager: 201, managerAlone: 201, developer: 201, officerA: 404, officerB: 404, liar: 404 }),
  },
  // Changed by its author alone: neither the Director, who does not act on the case, nor the Developer who acts on it.
  'PUT /staff/cases/:id/comments/:commentId': {
    path: managerComment,
    body: () => ({ text: 'Rappeler après le 6.' }),
    expect: only({ director: 403, manager: 204, managerAlone: 204, officerA: 404, officerB: 404, liar: 404 }),
  },
  'PUT /staff/cases/:id/comments/:commentId/deleted': {
    path: async (test) => `${await managerComment(test)}/deleted`,
    body: () => ({ deleted: true }),
    expect: only({ director: 403, manager: 204, managerAlone: 204, officerA: 404, officerB: 404, liar: 404 }),
  },
  // « Dossier remis au créancier » (question 485): whoever acts on the case; the Director only reads the case of nobody.
  'POST /staff/cases/:id/creditor-files': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/creditor-files`,
    body: () => ({ comments: [] }),
    expect: only({ director: 403, manager: 200, managerAlone: 200, developer: 200, officerA: 404, officerB: 404, liar: 404 }),
  },
  'GET /staff/cases/:id/creditor-files/:fileId': {
    path: creditorFile,
    expect: only({ director: 200, manager: 200, managerAlone: 200, developer: 200, officerA: 404, officerB: 404, liar: 404 }),
  },
  // The status of an invoice (17/12/2026): whoever acts on the case, as a note; the Director holds no case of nobody.
  'PUT /staff/cases/:id/invoices/:invoiceId/state': {
    path: async (test) => {
      const { id, creditorId } = await newCase(test);
      const { rows } = await test.database.admin.query<{ id: string }>(
        "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, 'M-1', '2026-01-01', '2026-02-01', 1000, 1000) RETURNING id",
        [id, creditorId],
      );
      return `/staff/cases/${id}/invoices/${rows[0]!.id}/state`;
    },
    body: () => ({ state: 'DUPLICATE_REQUEST' }),
    expect: only({ director: 403, manager: 204, managerAlone: 204, officerA: 404, officerB: 404, liar: 404 }),
  },
  // The Director and the manager, from a case they act on (question 138), and the Developer for the Director (question 410,
  // DEVELOPER_ACTS): the Director holds no case of nobody. The name shown is not the one known: refused once let in.
  'PUT /staff/cases/:id/debtor': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/debtor`,
    body: () => ({ kind: 'COMPANY', name: 'Nouveau nom', seen: 'Autre nom' }),
    expect: only({ director: 403, manager: 409, managerAlone: 409, liar: 404 }),
  },
  // As the correction of the debtor (06/12/2026): the Director holds no case of nobody; a SIRET of another company is refused.
  'PUT /staff/cases/:id/debtor-details': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/debtor-details`,
    body: () => ({ siret: '', address: '1 rue de la Paix', postalCode: '75002', city: 'Paris', contactName: '', contactTitle: '' }),
    expect: only({ director: 403, manager: 204, managerAlone: 204, liar: 403 }),
  },
  // « Confirmer l'adresse » after a letter came back (lot 7): the manager and the Director on their cases (question 341),
  // as « Modifier le débiteur », and the Developer for the Director (question 410, DEVELOPER_ACTS). The Director holds no case
  // of nobody; the claims officers, the liar included, never.
  'POST /staff/cases/:id/address/confirm': {
    path: async (test) => {
      const { id } = await newCase(test);
      await test.database.admin.query('UPDATE cases SET address_check_since = now(), address_check_sending = $2 WHERE id = $1', [id, RETURNED_LETTER]);
      return `/staff/cases/${id}/address/confirm`;
    },
    body: () => ({ sending: RETURNED_LETTER }),
    expect: only({ director: 403, manager: 204, managerAlone: 204, liar: 403 }),
  },
  'POST /staff/cases/:id/coordinates': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/coordinates`,
    body: () => ({ kind: 'PHONE', label: 'x', value: '06 00 00 00 01', primary: false, replaces: null, source: 'CALL' }),
    expect: only({ director: 403, manager: 204, managerAlone: 204, officerA: 404, officerB: 404, liar: 404 }),
  },
  'PUT /staff/cases/:id/coordinates/:coordinateId': {
    path: async (test) => {
      const { id, creditorId } = await newCase(test);
      const { rows } = await test.database.admin.query<{ id: string }>(
        "INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, source) VALUES ($1, $2, 'PHONE', 'x', '06 00 00 00 01', '0600000001', 'CALL') RETURNING id",
        [id, creditorId],
      );
      return `/staff/cases/${id}/coordinates/${rows[0]!.id}`;
    },
    body: () => ({ status: 'VERIFIED' }),
    expect: only({ director: 403, manager: 204, managerAlone: 204, officerA: 404, officerB: 404, liar: 404 }),
  },
  // An officer: the creditors of their cases. The liar is one.
  'GET /staff/creditors': { expect: only({ director: 200, manager: 200, managerAlone: 200, developer: 200, officerA: 200, officerB: 200, liar: 200 }) },
  'GET /staff/creditors/:id': {
    path: (test) => `/staff/creditors/${test.s.creditorA}`,
    expect: only({ director: 200, manager: 200, managerAlone: 200, developer: 200, officerA: 200, officerB: 404, liar: 200 }),
  },
  'GET /staff/creditors/figures': { expect: only({ director: 200, manager: 200, managerAlone: 200, developer: 200, officerA: 200, officerB: 200, liar: 200 }) },
  'GET /staff/creditors/choices': { expect: only({ developer: 200, director: 200, manager: 200, managerAlone: 200, liar: 200 }) },
  'GET /staff/creditors/:id/file': { path: creditor('/file'), expect: only({ developer: 200, director: 200, manager: 200, managerAlone: 200, liar: 404 }) },
  // Signed mandate agreement (question 198): read with the creditor, put by the Director and the manager.
  'GET /staff/creditors/:id/agreement': {
    path: (test) => `/staff/creditors/${test.s.creditorA}/agreement`,
    expect: only({ director: 200, manager: 200, managerAlone: 200, developer: 200, officerA: 200, officerB: 404, liar: 200 }),
  },
  'GET /staff/creditors/:id/agreement/file': {
    path: async (test) => {
      await cleanAgreement(test);
      return `/staff/creditors/${test.s.creditorA}/agreement/file`;
    },
    expect: only({ director: 200, manager: 200, managerAlone: 200, developer: 200, officerA: 200, officerB: 404, liar: 200 }),
  },
  'POST /staff/creditors/:id/agreement': {
    path: creditor('/agreement'),
    file: PDF,
    expect: only({ developer: 204, director: 204, manager: 204, managerAlone: 204, liar: 404 }),
  },
  // « Signature des courriers » (questions 308 and 378): read by the team, chosen and put by a Director only.
  'GET /staff/firm-signature': { expect: staffOf(200) },
  'PUT /staff/firm-signature/signer': {
    path: async (test) => {
      await test.database.admin.query("DELETE FROM settings WHERE key = 'firm.signature.director'");
      const { rows } = await test.database.admin.query<{ id: string }>(
        "SELECT id FROM users WHERE role = 'DIRECTOR' AND status = 'ACTIVE' ORDER BY created_at, id LIMIT 1",
      );
      firstDirector = rows[0]!.id;
      return '/staff/firm-signature/signer';
    },
    body: () => ({ directorId: firstDirector, current: firstDirector }),
    expect: only({ developer: 204, director: 204, liar: 403 }),
  },
  'POST /staff/firm-signature/image': { file: PNG, fileType: 'image/png', expect: only({ developer: 204, director: 204, liar: 403 }) },
  'DELETE /staff/firm-signature/image': { expect: only({ developer: 204, director: 204, liar: 403 }) },
  'POST /staff/creditors': {
    path: async (test) => {
      await test.database.admin.query("DELETE FROM mandates USING creditors c WHERE c.id = creditor_id AND c.siren = '732829320'");
      await test.database.admin.query("DELETE FROM creditor_contacts USING creditors c WHERE c.id = creditor_id AND c.siren = '732829320'");
      await test.database.admin.query("DELETE FROM creditors WHERE siren = '732829320'");
      return '/staff/creditors';
    },
    body: () => ({ siren: '732829320', ...creditorBody(), mandate: MANDATE }),
    expect: only({ developer: 200, director: 200, manager: 200, managerAlone: 200 }),
  },
  'PUT /staff/creditors/:id': {
    path: creditor(),
    body: () => ({ version: 1, siren: '', ...creditorBody() }),
    expect: only({ developer: 204, director: 204, manager: 204, managerAlone: 204, liar: 404 }),
  },
  // Nothing to amend: what the test of the creditors proves otherwise.
  'POST /staff/creditors/:id/amendments': {
    path: creditor('/amendments'),
    body: () => ({ amends: randomUUID(), mandate: MANDATE }),
    expect: only({ developer: 409, director: 409, manager: 409, managerAlone: 409, liar: 404 }),
  },
  'POST /staff/creditors/:id/bank-accounts': {
    path: creditor('/bank-accounts'),
    body: () => ({ replaces: null, account: ACCOUNT }),
    expect: only({ developer: 204, director: 204, manager: 204, liar: 404 }),
  },
  'POST /staff/creditors/:id/bank-accounts/:accountId/confirm': {
    path: creditor('', bankAccount('confirm')),
    body: () => ({ confirmedWith: 'X' }),
    expect: only({ developer: 204, director: 204, manager: 204, liar: 409 }),
  },
  // Not encrypted with the key of the tests: refused to all but those who may read it.
  'POST /staff/creditors/:id/bank-accounts/:accountId/reveal': {
    path: creditor('', bankAccount('reveal')),
    expect: only({ developer: 500, director: 500, manager: 500, liar: 404 }),
  },
  'GET /staff/settings/:scope': { path: () => '/staff/settings/firm', expect: staffOf(200) },
  'GET /staff/settings/:scope/:id': { path: () => '/staff/settings/techniques/audit', expect: only({ director: 200, developer: 200, liar: 200 }) },
  'PUT /staff/settings/:scope/:id': {
    path: async (test) => {
      const { rows } = await test.database.admin.query<{ version: number }>(
        "SELECT coalesce(sum(version), 0)::int AS version FROM settings WHERE key LIKE 'firm.relances.%'",
      );
      return `/staff/settings/firm/relances?version=${rows[0]!.version}`;
    },
    // Each caller changes something.
    body: () => ({ calls: String(1 + (settingTurn++ % 2) * 2) }),
    // The Developer too, with their administrative delegation.
    expect: only({ director: 204, manager: 204, developer: 204 }),
  },
  'GET /staff/secrets': { expect: only({ director: 200, developer: 200, liar: 200 }) },
  'POST /staff/secrets': {
    path: async (test) => {
      await test.database.admin.query("DELETE FROM vault_secrets WHERE name = 'TCX_API_CLIENT_ID'");
      return '/staff/secrets';
    },
    body: () => ({ name: 'TCX_API_CLIENT_ID', value: 'valeur-fictive', rotation: 'MANUAL' }),
    expect: technical,
  },
  // Service accounts (lot X): the token is shown once; the liar is let in by the guard, then refused by PostgreSQL.
  'GET /staff/service-accounts': { expect: only({ director: 200, developer: 200, liar: 200 }) },
  'POST /staff/service-accounts': {
    body: () => ({ name: `n8n ${randomUUID().slice(0, 8)}`, scopes: ['STATUS'] }),
    expect: only({ director: 200, developer: 200 }),
  },
  // API keys (26/12/2026).
  'GET /staff/api-keys': { expect: only({ director: 200, developer: 200, liar: 200 }) },
  // The liar is let in by the guard, then refused by PostgreSQL.
  'POST /staff/api-keys': { body: () => ({ name: `outil ${randomUUID()}`, days: '90' }), expect: only({ director: 200, developer: 200, liar: 403 }) },
  'POST /staff/api-keys/:id/revoke': { path: apiKey, expect: hidden },
  // Read with a key of the person; `account` names the key itself, which these made-up ones do not have (open.test.ts).
  'GET /open/account': { expect: withCases(401) },
  'POST /open/cases/search': { body: () => ({ query: '' }), expect: withCases(200) },
  'GET /open/cases/:id': { path: (test) => `/open/cases/${test.s.cases.ofA}`, expect: { ...withCases(200), officerB: 404 } },
  'GET /open/creditors': { expect: withCases(200) },
  'GET /open/creditors/:id': { path: (test) => `/open/creditors/${test.s.creditorA}`, expect: withCases(200, { officerB: 404 }) },
  'GET /open/figures': { expect: withCases(200) },
  // The documentation, for anyone.
  'GET /docs': { expect: everyone(200) },
  'GET /docs/openapi.json': { expect: everyone(200) },
  'POST /staff/service-accounts/:id/renew': { path: serviceAccount('renew'), expect: { ...only({ director: 200, developer: 200 }), liar: 404 } },
  'POST /staff/service-accounts/:id/revoke': { path: serviceAccount('revoke'), expect: hidden },
  // n8n itself: its account, with the scope of the route; no cookie opens it.
  'GET /service/whoami': { expect: only({ service: 200 }) },
  'POST /staff/secrets/:id/rotate': { path: secret('rotate'), body: () => ({ value: 'valeur-fictive' }), expect: hidden },
  'POST /staff/secrets/:id/revoke': { path: secret('revoke'), expect: hidden },
  // OVH mailboxes (lot R): read by the Director and the Developer, changed by the Director or under the technical delegation.
  'GET /staff/mailboxes': { expect: only({ director: 200, developer: 200, liar: 200 }) },
  'POST /staff/mailboxes': {
    body: () => ({ local: `f${randomBytes(6).toString('hex')}`, holderId: null, sizeMb: 5000 }),
    expect: only({ director: 200, developer: 200 }),
  },
  'DELETE /staff/mailboxes/requests/:id': { path: mailboxRequest, expect: technical },
  // « Supprimer la boîte » (10/12/2026): the Director, or the Developer under the technical delegation.
  'POST /staff/mailboxes/:id/remove': { path: mailboxToRemove, body: () => ({ address: lastMailbox }), expect: hidden },
  'POST /staff/mailboxes/:id/password': { path: mailbox('/password'), expect: { ...only({ director: 200, developer: 200 }), liar: 404 } },
  'POST /staff/mailboxes/:id/redirections': { path: mailbox('/redirections'), body: () => ({ to: 'suivi@exemple.test' }), expect: hidden },
  'PUT /staff/mailboxes/:id/redirections/:redirectionId': {
    path: mailbox('/redirections', redirection),
    body: () => ({ to: 'autre@exemple.test' }),
    expect: hidden,
  },
  'DELETE /staff/mailboxes/:id/redirections/:redirectionId': { path: mailbox('/redirections', redirection), expect: hidden },
  'PUT /staff/mailboxes/:id/auto-reply': { path: mailbox('/auto-reply'), body: () => ({ text: 'Absent jusqu’au 2 janvier.', until: null }), expect: hidden },
  'DELETE /staff/mailboxes/:id/auto-reply': {
    path: async (test) => {
      const path = await mailbox('/auto-reply')(test);
      await test.database.admin.query("INSERT INTO mailbox_auto_replies (mailbox_id, text, ovh_state) VALUES ($1, 'Absent.', 'DONE')", [path.split('/')[3]]);
      return path;
    },
    expect: hidden,
  },
  // Messages of the team (lot R): whoever reads cases; the Developer reads none. Nobody here has a mailbox at OVH: nothing
  // can leave (409). A conversation of a case held by nobody: the officers do not see it, the Director does not act on it.
  'GET /staff/emails': { expect: withCases(200) },
  'POST /staff/emails/drafts': { body: () => ({ to: '', subject: 'Brouillon', text: '', caseId: null }), expect: withCases(200) },
  'DELETE /staff/emails/drafts/:id': { path: () => `/staff/emails/drafts/${randomUUID()}`, expect: withCases(204) },
  'POST /staff/emails/messages': {
    body: () => ({ to: 'prospect@exemple.test', subject: 'Bonjour', paragraphs: ['Bonjour.'], caseId: null, statement: false }),
    expect: withCases(409),
  },
  'POST /staff/emails/refresh': { expect: withCases(202) },
  'POST /staff/emails/recipients': { body: () => ({ query: 'test' }), expect: withCases(200) },
  'POST /staff/emails/search': { body: () => ({ query: 'test' }), expect: withCases(200) },
  // A case nobody knows, a subject nobody asked.
  'POST /staff/emails/ai-subject': { body: () => ({ caseId: randomUUID(), text: 'Bonjour, voici votre proposition.' }), expect: withCases(404) },
  'GET /staff/emails/ai-subject/:askId': { path: () => `/staff/emails/ai-subject/${randomUUID()}`, expect: withCases(404) },
  'POST /staff/emails/:id/read': { path: conversation('/read'), expect: withCases(404, { director: 403, manager: 204, managerAlone: 204 }) },
  // The cases an e-mail may concern: none for one that already has its case, for whoever reads it; linking it again is refused.
  'GET /staff/emails/:id/cases': { path: conversation('/cases'), expect: withCases(404, { director: 200, manager: 200, managerAlone: 200 }) },
  'POST /staff/emails/:id/link': {
    path: conversation('/link'),
    body: () => ({ caseId: randomUUID(), addContact: false }),
    expect: withCases(404, { director: 403, manager: 409, managerAlone: 409 }),
  },
  'PUT /staff/emails/:id/archive': {
    path: conversation('/archive'),
    body: () => ({ archived: true }),
    expect: withCases(404, { director: 403, manager: 204, managerAlone: 204 }),
  },
  'PUT /staff/emails/:id/category': {
    path: conversation('/category'),
    body: () => ({ category: 'PAYMENT' }),
    expect: withCases(404, { director: 403, manager: 204, managerAlone: 204 }),
  },
  'POST /staff/emails/:id/replies': {
    path: conversation('/replies'),
    body: () => ({ text: 'Merci.', statement: false }),
    expect: withCases(404, { director: 403, manager: 409, managerAlone: 409 }),
  },
  'GET /staff/emails/:id/forward-recipients': {
    path: conversation('/forward-recipients'),
    expect: withCases(404, { director: 403, manager: 200, managerAlone: 200 }),
  },
  // To no one of the list: refused before anything is queued.
  'POST /staff/emails/:id/forward': {
    path: conversation('/forward'),
    body: () => ({ to: randomUUID() }),
    expect: withCases(404, { director: 403, manager: 422, managerAlone: 422 }),
  },
  // The draft of the assistant: whoever acts on the case of the conversation; off in the tests (409).
  'POST /staff/emails/:id/ai-draft': {
    path: conversation('/ai-draft'),
    expect: withCases(404, { director: 403, manager: 409, managerAlone: 409 }),
  },
  'GET /staff/sms': { expect: withCases(200) },
  // The templates of SMS filled with the case of the conversation (30/12/2026): whoever acts on it.
  'GET /staff/sms/:id/templates': { path: smsConversation('/templates'), expect: withCases(404, { director: 403, manager: 200, managerAlone: 200 }) },
  // The draft of the assistant for an SMS (question 376): whoever acts on the case of the conversation; off in the tests (409).
  'POST /staff/sms/:id/ai-draft': {
    path: smsConversation('/ai-draft'),
    expect: withCases(404, { director: 403, manager: 409, managerAlone: 409 }),
  },
  'POST /staff/sms/:id/read': { path: smsConversation('/read'), expect: withCases(404, { director: 403, manager: 204, managerAlone: 204 }) },
  'POST /staff/sms/:id/messages': {
    path: smsConversation('/messages'),
    body: () => ({ text: 'Merci.' }),
    expect: withCases(404, { director: 403, manager: 204, managerAlone: 204 }),
  },
  // A number no case knows: the manager alone sees it, and links it.
  'POST /staff/sms/:id/link': {
    path: smsConversation('/link', true),
    body: () => ({ caseId: smsTarget }),
    expect: withCases(404, { manager: 204, managerAlone: 204 }),
  },
  // Lifting a STOP: the manager, the Director on a case of their own, the Developer for the Director (question 410,
  // DEVELOPER_ACTS); nobody else. The number of the test has no STOP: whoever may lift it is told it changed (409).
  'POST /staff/sms/:id/stop-lift': {
    path: smsConversation('/stop-lift'),
    body: () => ({ debtorAsked: true }),
    expect: withCases(404, { director: 403, manager: 409, managerAlone: 409 }),
  },
  'POST /staff/secrets/:id/test': {
    path: async (test) => {
      await test.database.admin.query("DELETE FROM vault_secrets WHERE name = 'SOCIETE_CONTACTS_API_KEY'");
      const { rows } = await test.database.admin.query<{ id: string }>(
        "INSERT INTO vault_secrets (name, value_cipher) VALUES ('SOCIETE_CONTACTS_API_KEY', '\\x00') RETURNING id",
      );
      return `/staff/secrets/${rows[0]!.id}/test`;
    },
    expect: hidden,
  },
  'POST /staff/secrets/:id/keep': { path: secret('keep', 'REVOKE_PENDING'), expect: only({ developer: 204, director: 204, liar: 404 }) },
  // Dashboard: whoever reads cases; the Developer reads none. A case held by nobody: officers do not see it.
  'GET /staff/dashboard': { expect: withCases(200) },
  'GET /staff/dashboard/export': { path: () => '/staff/dashboard/export?creditor=all&period=month', expect: withCases(200) },
  'PUT /staff/dashboard/priorities/:id': {
    path: async (test) => `/staff/dashboard/priorities/call:${(await newCase(test)).id}`,
    body: () => ({ done: true }),
    expect: withCases(404, { developer: 204, manager: 204, managerAlone: 204 }),
  },
  // Registry of the RGPD: written by whoever acts on the case, the delegated Developer too (DEVELOPER_ACTS, 13/12/2026), kept
  // by the Director and their administrative delegates, the Developer as the manager (question 275).
  'POST /staff/gdpr/requests': {
    path: async (test) => {
      gdprCase = (await newCase(test)).id;
      return '/staff/gdpr/requests';
    },
    body: () => ({ caseId: gdprCase, kind: 'ACCESS', origin: 'Courrier' }),
    expect: withCases(403, { manager: 204, managerAlone: 204 }),
  },
  'GET /staff/gdpr/requests': { expect: only({ director: 200, manager: 200, developer: 200 }) },
  'PUT /staff/gdpr/requests/:id': { path: gdprRequest(''), body: () => ({ status: 'ANSWERED', reason: 'Données envoyées' }), expect: supports },
  'POST /staff/gdpr/requests/:id/export': { path: gdprRequest('/export'), expect: only({ director: 200, manager: 200, developer: 200 }) },
  // Erasure: the Director alone (question 248); the case is still open, so it is refused with its reason.
  'GET /staff/gdpr/requests/:id/erasure': { path: gdprRequest('/erasure', 'ERASURE'), expect: only({ developer: 200, director: 200 }) },
  'POST /staff/gdpr/requests/:id/erasure': {
    path: gdprRequest('/erasure', 'ERASURE'),
    body: () => ({ expectedCases: 1, expectedDigest: '0'.repeat(64) }),
    expect: only({ developer: 409, director: 409 }),
  },
  // Remittances: the Director, or the manager acting for them; an empty batch is not validated.
  'GET /staff/remittances/draft': { expect: only({ director: 200, manager: 200, developer: 200 }) },
  'POST /staff/remittances': {
    body: () => ({ until: '2026-01-01', expected: [], retained: [] }),
    expect: only({ director: 409, manager: 409, developer: 409 }),
  },
  'GET /staff/remittances': { expect: only({ director: 200, manager: 200, developer: 200 }) },
  // « Reprises »: as the remittances.
  'GET /staff/remittances/clawbacks': { expect: only({ director: 200, manager: 200, developer: 200 }) },
  // « Détail des encaissements »: as the remittances; an unknown creditor has no line, an unknown batch is nothing.
  'GET /staff/remittances/draft/:creditorId/lines': {
    path: () => `/staff/remittances/draft/${randomUUID()}/lines`,
    expect: only({ director: 200, manager: 200, developer: 200 }),
  },
  'GET /staff/remittances/:id/lines/:creditorId': {
    path: () => `/staff/remittances/${randomUUID()}/lines/${randomUUID()}`,
    expect: only({ director: 404, manager: 404, developer: 404 }),
  },
  'GET /staff/remittances/:id': { path: () => `/staff/remittances/${randomUUID()}`, expect: only({ director: 404, manager: 404, developer: 404 }) },
  'POST /staff/remittances/:id/paid': {
    path: () => `/staff/remittances/${randomUUID()}/paid`,
    body: () => ({ paidOn: '2026-01-02', expectedTotal: 0 }),
    expect: only({ director: 409, manager: 409, developer: 409 }),
  },
  // The statement of a creditor in PDF: as the remittances; an unknown creditor or request is nothing.
  'POST /staff/remittances/statements': {
    body: () => ({ creditorId: randomUUID(), from: '2026-01-01', to: '2026-01-31' }),
    expect: only({ director: 404, manager: 404, developer: 404 }),
  },
  'GET /staff/remittances/statements/:id/file': {
    path: () => `/staff/remittances/statements/${randomUUID()}/file`,
    expect: only({ director: 404, manager: 404, developer: 404 }),
  },
  // Credit notes: as all of the billing, the Director or the manager acting for them; an unknown invoice or draft is nothing.
  'GET /staff/credit-notes': { expect: only({ director: 200, manager: 200, developer: 200 }) },
  'POST /staff/credit-notes': {
    body: () => ({ invoiceId: randomUUID(), scope: 'TOTAL', lines: [], reason: 'Erreur de taux', followUp: 'DEDUCTED', expectedLeft: 100, draftId: null }),
    // The identity of the firm is still between brackets in the test set: nothing is issued.
    expect: only({ director: 409, manager: 409, developer: 409 }),
  },
  // The document being typed, as it would be issued (27/12/2026): the rights of its issuance, nothing kept.
  'POST /staff/credit-notes/preview': {
    body: () => ({ invoiceId: randomUUID(), scope: 'TOTAL', lines: [], reason: '', followUp: null }),
    expect: only({ director: 404, manager: 404, developer: 404 }),
  },
  'POST /staff/credit-notes/drafts': {
    body: () => ({ invoiceId: randomUUID(), scope: 'PARTIAL', lines: [], reason: '', followUp: null }),
    expect: only({ director: 404, manager: 404, developer: 404 }),
  },
  'PUT /staff/credit-notes/drafts/:id': {
    path: () => `/staff/credit-notes/drafts/${randomUUID()}`,
    body: () => ({ invoiceId: randomUUID(), scope: 'PARTIAL', lines: [], reason: '', followUp: null }),
    expect: only({ director: 404, manager: 404, developer: 404 }),
  },
  'DELETE /staff/credit-notes/drafts/:id': {
    path: () => `/staff/credit-notes/drafts/${randomUUID()}`,
    expect: only({ director: 404, manager: 404, developer: 404 }),
  },
  // The Facturation screen: as the credit notes. An invoice typed by hand for an unknown creditor is nothing (question 298).
  'GET /staff/billing': { expect: only({ director: 200, manager: 200, developer: 200 }) },
  'GET /staff/billing/statistics': { expect: only({ director: 200, manager: 200, developer: 200 }) },
  // Comptabilité (17/12/2026): the rights of Facturation, the Director or the administrative delegation.
  'GET /staff/accounting/commissions': { expect: only({ director: 200, manager: 200, developer: 200 }) },
  'POST /staff/accounting/commissions/:id/issue': {
    path: () => `/staff/accounting/commissions/${randomUUID()}/issue`,
    body: () => ({ expectedGross: 1200, expectedLines: 1 }),
    // The identity of the firm is still between brackets: nothing is numbered, whatever the draft.
    expect: only({ director: 409, manager: 409, developer: 409 }),
  },
  'GET /staff/accounting/switch': { expect: only({ director: 200, manager: 200, developer: 200 }) },
  // The switch-over: the Director alone, in their own name.
  'PUT /staff/accounting/switch': {
    body: () => ({ switchOn: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10), expected: null }),
    expect: only({ director: 204, manager: 403, developer: 409 }),
  },
  'GET /staff/accounting/bank': { expect: only({ director: 200, manager: 200, developer: 200 }) },
  // One connection at a time: the one of the caller before is ended first.
  'POST /staff/accounting/bank/connection': {
    path: async (test) => {
      await test.database.admin.query("UPDATE bank_connections SET status = 'REVOKED', ended_at = now() WHERE status IN ('PENDING', 'ACTIVE')");
      return '/staff/accounting/bank/connection';
    },
    body: () => ({ institution: 'BNP_PARIBAS_BNPAFRPP' }),
    expect: only({ director: 204, manager: 204, developer: 204 }),
  },
  'POST /staff/accounting/bank/disconnection': {
    body: () => ({ connectionId: randomUUID() }),
    expect: only({ director: 409, manager: 409, developer: 409 }),
  },
  // Not connected in the tests: the rights answer first (enrichment.test.ts connects it).
  'GET /staff/enrichment/jobs': { expect: only({ developer: 200, director: 200, manager: 200, managerAlone: 200, liar: 200 }) },
  'POST /staff/enrichment/jobs': {
    file: () => new TextEncoder().encode('societe;siren\r\nExemple;\r\n'),
    fileType: 'text/csv',
    expect: only({ developer: 409, director: 409, manager: 409, managerAlone: 409, liar: 409 }),
  },
  // A reading for anyone of the team; not connected, it says nothing.
  'POST /staff/email-check': { body: () => ({ email: 'contact@exemple.fr' }), expect: staffOf(200) },
  'GET /staff/enrichment/jobs/:id/file': {
    path: () => `/staff/enrichment/jobs/${randomUUID()}/file`,
    expect: only({ developer: 409, director: 409, manager: 409, managerAlone: 409, liar: 409 }),
  },
  'DELETE /staff/enrichment/jobs/:id': {
    path: () => `/staff/enrichment/jobs/${randomUUID()}`,
    expect: only({ developer: 409, director: 409, manager: 409, managerAlone: 409, liar: 409 }),
  },
  'POST /staff/accounting/bank/imports': {
    file: () => new TextEncoder().encode('<OFX><BANKTRANLIST></BANKTRANLIST></OFX>'),
    fileType: 'application/octet-stream',
    expect: only({ director: 200, manager: 200, developer: 200 }),
  },
  'POST /staff/accounting/bank/transactions/:id/match': {
    path: () => `/staff/accounting/bank/transactions/${randomUUID()}/match`,
    body: () => ({ caseId: randomUUID(), mode: 'RECORD', expectedAmount: 100, version: 1 }),
    expect: only({ director: 404, manager: 404, developer: 404 }),
  },
  'POST /staff/accounting/bank/transactions/:id/undo': {
    path: () => `/staff/accounting/bank/transactions/${randomUUID()}/undo`,
    body: () => ({ version: 1 }),
    expect: only({ director: 404, manager: 404, developer: 404 }),
  },
  'POST /staff/accounting/bank/transactions/:id/out-of-scope': {
    path: () => `/staff/accounting/bank/transactions/${randomUUID()}/out-of-scope`,
    body: () => ({ version: 1 }),
    expect: only({ director: 404, manager: 404, developer: 404 }),
  },
  'POST /staff/accounting/bank/transactions/:id/restore': {
    path: () => `/staff/accounting/bank/transactions/${randomUUID()}/restore`,
    body: () => ({ version: 1 }),
    expect: only({ director: 404, manager: 404, developer: 404 }),
  },
  // Pointage sur les factures (18/12/2026): behind « Pointage des virements », turned to « Propositions » for these calls.
  'GET /staff/accounting/bank/transactions': {
    path: async (test) => `${await matchingOn(test)}/transactions?status=TO_MATCH&size=50`,
    expect: only({ director: 200, manager: 200, developer: 200 }),
  },
  'GET /staff/accounting/bank/invoices/unpaid': {
    path: async (test) => `${await matchingOn(test)}/invoices/unpaid`,
    expect: only({ director: 200, manager: 200, developer: 200 }),
  },
  'GET /staff/accounting/bank/proposals': {
    path: async (test) => `${await matchingOn(test)}/proposals`,
    expect: only({ director: 200, manager: 200, developer: 200 }),
  },
  'GET /staff/accounting/bank/export': {
    path: async (test) => `${await matchingOn(test)}/export?from=2026-12-01&to=2026-12-18&format=csv`,
    expect: only({ director: 200, manager: 200, developer: 200 }),
  },
  'POST /staff/accounting/bank/transactions/:id/proposals/accept': {
    path: async (test) => `${await matchingOn(test)}/transactions/${randomUUID()}/proposals/accept`,
    body: () => ({ caseId: randomUUID(), invoiceIds: [randomUUID()], rule: 'INVOICE_NUMBER', mode: 'RECORD', expectedAmount: 100, version: 1 }),
    expect: only({ director: 404, manager: 404, developer: 404 }),
  },
  'POST /staff/accounting/bank/transactions/:id/proposals/reject': {
    path: async (test) => `${await matchingOn(test)}/transactions/${randomUUID()}/proposals/reject`,
    body: () => ({ caseId: randomUUID(), version: 1 }),
    expect: only({ director: 404, manager: 404, developer: 404 }),
  },
  'POST /staff/accounting/bank/sync': {
    path: async (test) => `${await matchingOn(test)}/sync`,
    body: () => ({}),
    expect: only({ director: 202, manager: 202, developer: 202 }),
  },
  'POST /staff/billing': {
    body: () => ({ type: 'INVOICE', templateId: 'forfait', clientId: randomUUID(), lines: [], terms: [], draft: true }),
    expect: only({ director: 404, manager: 404, developer: 404 }),
  },
  'POST /staff/billing/preview': {
    body: () => ({ type: 'INVOICE', templateId: 'forfait', clientId: randomUUID(), lines: [], terms: [] }),
    expect: only({ director: 404, manager: 404, developer: 404 }),
  },
  'DELETE /staff/billing/drafts/:id': { path: () => `/staff/billing/drafts/${randomUUID()}`, expect: only({ director: 404, manager: 404, developer: 404 }) },
  'POST /staff/billing/:id/settlement': {
    path: () => `/staff/billing/${randomUUID()}/settlement`,
    body: () => ({ paidOn: '2026-12-01', method: 'TRANSFER', expectedLeft: 100 }),
    expect: only({ director: 404, manager: 404, developer: 404 }),
  },
  // The answer of the client to a quote or a contract (question 299): as the billing; an unknown document is nothing.
  'POST /staff/billing/:id/decision': {
    path: () => `/staff/billing/${randomUUID()}/decision`,
    body: () => ({ decision: 'ACCEPTED', decidedOn: '2026-12-01' }),
    expect: only({ director: 404, manager: 404, developer: 404 }),
  },
  // The PDF of an invoice or a credit note: as the billing; an unknown document, or a request of someone else, is nothing.
  'POST /staff/billing/:id/pdf': { path: () => `/staff/billing/${randomUUID()}/pdf`, expect: only({ director: 404, manager: 404, developer: 404 }) },
  'GET /staff/billing/pdfs/:id/file': { path: () => `/staff/billing/pdfs/${randomUUID()}/file`, expect: only({ director: 404, manager: 404, developer: 404 }) },
  'GET /staff/billing/:id/recipients': {
    path: () => `/staff/billing/${randomUUID()}/recipients`,
    expect: only({ director: 404, manager: 404, developer: 404 }),
  },
  // Reports: whoever reads cases, each on the cases they read. Scheduled reports: those who steer, as PostgreSQL knows them;
  // an unknown report is found by nobody, a recipient outside the team is refused.
  'GET /staff/reports': { expect: withCases(200) },
  'GET /staff/reports/export': { path: () => '/staff/reports/export?creditor=all&period=year', expect: withCases(200) },
  // Its PDF (question 272): asked by whoever reads the reports, on their cases; a request of someone else is nothing.
  'POST /staff/reports/pdf': { body: () => ({ creditor: 'all', period: 'year' }), expect: withCases(200) },
  'GET /staff/reports/pdfs/:id/file': { path: () => `/staff/reports/pdfs/${randomUUID()}/file`, expect: withCases(404) },
  // Its comment proposed by the assistant (06/12/2026): one's own only; asked of the worker when the AI is on, off here.
  'GET /staff/reports/ai-comment': { path: () => '/staff/reports/ai-comment?creditor=all&period=month', expect: withCases(200) },
  'POST /staff/reports/ai-comment': { body: () => ({ creditor: 'all', period: 'month' }), expect: withCases(409) },
  'PUT /staff/reports/ai-comment/:id': {
    path: () => `/staff/reports/ai-comment/${randomUUID()}`,
    body: () => ({ decision: 'ACCEPTED' }),
    expect: withCases(404),
  },
  // Templates of the reports (17/12/2026): the firm's, read and added by whoever reads the reports; an unknown one is
  // nothing; the assistant is off here (409 AI_OFF) and a proposal of someone else is nothing.
  'GET /staff/report-templates': { expect: withCases(200) },
  'POST /staff/report-templates': {
    body: () => ({ name: 'Rapport mensuel', period: 'month', sections: ['KEY_FIGURES'], sheets: [{ sheet: 'KEY_FIGURES', columns: ['LABEL', 'VALUE'] }] }),
    expect: withCases(201),
  },
  'PUT /staff/report-templates/:id': {
    path: () => `/staff/report-templates/${randomUUID()}`,
    body: () => ({ name: 'Rapport mensuel', period: 'month', sections: ['KEY_FIGURES'], sheets: [{ sheet: 'KEY_FIGURES', columns: ['LABEL'] }] }),
    expect: withCases(404),
  },
  'DELETE /staff/report-templates/:id': { path: () => `/staff/report-templates/${randomUUID()}`, expect: withCases(404) },
  'POST /staff/report-templates/ai': { body: () => ({ request: 'Un rapport mensuel avec le taux de recouvrement' }), expect: withCases(409) },
  'GET /staff/report-templates/ai/:id': { path: () => `/staff/report-templates/ai/${randomUUID()}`, expect: withCases(404) },
  'PUT /staff/report-templates/ai/:id': {
    path: () => `/staff/report-templates/ai/${randomUUID()}`,
    body: () => ({ decision: 'ACCEPTED' }),
    expect: withCases(404),
  },
  // The written report to a creditor (question 313): the Director's and the manager's under the administrative delegation (question 431), never the Developer's (PostgreSQL refuses the liar a draft); an unknown creditor is nothing.
  'GET /staff/creditor-reports': {
    path: () => `/staff/creditor-reports?creditor=${randomUUID()}&month=${endedMonth()}`,
    expect: only({ developer: 404, director: 404, manager: 404, liar: 404 }),
  },
  'PUT /staff/creditor-reports': {
    body: () => ({ creditor: randomUUID(), month: endedMonth(), synthesis: 'Un mois calme.', actions: '', attention: '', recommendations: '' }),
    expect: only({ developer: 404, director: 404, manager: 404, liar: 404 }),
  },
  'POST /staff/creditor-reports/ai': {
    body: () => ({ creditor: randomUUID(), month: endedMonth() }),
    expect: only({ developer: 404, director: 404, manager: 404, liar: 404 }),
  },
  'PUT /staff/creditor-reports/ai/:id': {
    path: () => `/staff/creditor-reports/ai/${randomUUID()}`,
    body: () => ({ decision: 'ACCEPTED' }),
    expect: only({ developer: 404, director: 404, manager: 404, liar: 404 }),
  },
  'POST /staff/creditor-reports/send': {
    body: () => ({ creditor: randomUUID(), month: endedMonth(), version: 1 }),
    expect: only({ developer: 404, director: 404, manager: 404, liar: 404 }),
  },
  'POST /staff/reports/scheduled': {
    body: () => ({ title: 'Synthèse', frequency: 'WEEKLY', recipients: [randomUUID()] }),
    expect: only({ developer: 422, director: 422, manager: 422, managerAlone: 422, liar: 403 }),
  },
  'PUT /staff/reports/scheduled/:id/settings': {
    path: () => `/staff/reports/scheduled/${randomUUID()}/settings`,
    body: () => ({ title: 'Synthèse', frequency: 'MONTHLY', recipients: [randomUUID()] }),
    expect: only({ developer: 422, director: 422, manager: 422, managerAlone: 422, liar: 403 }),
  },
  'PUT /staff/reports/scheduled/:id': {
    path: () => '/staff/reports/scheduled/r1',
    body: () => ({ active: false }),
    expect: only({ developer: 404, director: 404, manager: 404, managerAlone: 404, liar: 403 }),
  },
  // The activity of the team: those who steer, as PostgreSQL knows them.
  'GET /staff/team': { expect: only({ developer: 200, director: 200, manager: 200, managerAlone: 200, liar: 403 }) },
  'GET /staff/team/export': {
    path: () => '/staff/team/export?period=day',
    expect: only({ developer: 200, director: 200, manager: 200, managerAlone: 200, liar: 403 }),
  },
  // Agenda of the reminders: read with the cases; planned on a case one acts on (here held by nobody: the managers).
  'GET /staff/reminders': { expect: withCases(200) },
  // « Exporter l'agenda »: the reminders of one's own cases, read with the cases (13/12/2026). The Developer under the
  // administrative delegation is let in, and gets an empty calendar: no case is assigned to him.
  'GET /staff/reminders/calendar': { expect: withCases(200, { developer: 200 }) },
  // The manager and the Director, and the Developer for the Director (question 410, DEVELOPER_ACTS); the liar is let in by the
  // guard, then shown nothing.
  'GET /staff/sendings/uncertain': { expect: opens(200) },
  // An e-mail taken three days ago on a case held by nobody: the manager decides, as the Developer for the Director
  // (DEVELOPER_ACTS); the Director acts on none but theirs.
  'PUT /staff/sendings/:id/settlement': {
    path: async (test) => {
      const { id, creditorId } = await newCase(test);
      const { rows } = await test.database.admin.query<{ id: string }>(
        `WITH k AS (INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, source, status, is_primary)
           VALUES ($1, $2, 'EMAIL', 'Comptabilité', 'compta@exemple.test', 'compta@exemple.test', 'CREDITOR', 'VERIFIED', true) RETURNING id)
         INSERT INTO sendings (case_id, creditor_id, channel, template, level, contact_id, created_by, created_at)
         SELECT $1, $2, 'EMAIL', 'FIRM', 2, k.id, $3, now() - interval '3 days' FROM k RETURNING id`,
        [id, creditorId, test.s.manager],
      );
      await test.database.admin.query("UPDATE sendings SET status = 'UNCERTAIN' WHERE id = $1", [rows[0]!.id]);
      return `/staff/sendings/${rows[0]!.id}/settlement`;
    },
    body: () => ({ outcome: 'NOT_SENT' }),
    expect: only({ director: 403, manager: 204, managerAlone: 204, liar: 403 }),
  },
  // « Importer depuis MySendingBox » (13/12/2026): the Director, the manager, the Developer for the Director; the liar is let in
  // by the guard, then shown nothing and refused the rest.
  'GET /staff/letters/imports': { expect: only({ director: 200, manager: 200, managerAlone: 200, developer: 200, liar: 200 }) },
  // « Importer depuis Resend » (30/12/2026): the same people.
  'GET /staff/emails/imports': { expect: only({ director: 200, manager: 200, managerAlone: 200, developer: 200, liar: 200 }) },
  'POST /staff/emails/imports': {
    body: () => ({ since: '2026-01-01' }),
    expect: only({ director: 204, manager: 204, managerAlone: 204, developer: 204, liar: 403 }),
  },
  'POST /staff/letters/imports': {
    body: () => ({ since: '2026-01-01' }),
    expect: only({ director: 204, manager: 204, managerAlone: 204, developer: 204, liar: 403 }),
  },
  'PUT /staff/letters/imports/:id': {
    path: async (test) => `/staff/letters/imports/${await letterImport(test)}`,
    body: () => ({ ignored: true }),
    expect: only({ director: 204, manager: 204, managerAlone: 204, developer: 204, liar: 403 }),
  },
  // Waiting for a person: nothing to dissociate.
  'DELETE /staff/letters/imports/:id/case': {
    path: async (test) => `/staff/letters/imports/${await letterImport(test)}/case`,
    expect: only({ director: 409, manager: 409, managerAlone: 409, developer: 409, liar: 403 }),
  },
  'GET /staff/reminders/targets': { expect: withCases(200) },
  'POST /staff/reminders': {
    path: async (test) => {
      reminderCase = (await newCase(test)).id;
      return '/staff/reminders';
    },
    body: () => ({
      caseId: reminderCase,
      type: 'CALL',
      date: new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10),
      time: '10:00',
      title: 'Point sur la promesse',
    }),
    expect: withCases(404, { director: 403, manager: 200, managerAlone: 200 }),
  },
  'PUT /staff/reminders/:id': {
    path: plannedReminder,
    body: () => ({ done: true }),
    expect: withCases(404, { director: 403, manager: 204, managerAlone: 204 }),
  },
  'DELETE /staff/reminders/:id': { path: plannedReminder, expect: withCases(404, { director: 403, manager: 204, managerAlone: 204 }) },
  // A reminder from a case one acts on (here held by nobody: the managers); its debtor is an individual, to whom no e-mail reminder goes.
  'POST /staff/cases/:id/reminders': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/reminders`,
    body: () => ({ channel: 'EMAIL', template: 'FRIENDLY', recipient: 'compta@exemple.test', message: 'Bonjour' }),
    expect: withCases(404, { director: 403, manager: 409, managerAlone: 409 }),
  },
  // Reminders from the list: all or nothing on the rights; then the individual is left out with its reason (200).
  'POST /staff/cases/reminders': {
    path: async (test) => {
      remindedCase = (await newCase(test)).id;
      return '/staff/cases/reminders';
    },
    body: () => ({ items: [{ id: remindedCase, template: 'FRIENDLY' }] }),
    expect: withCases(404, { director: 403, manager: 200, managerAlone: 200 }),
  },
  'POST /staff/cases/reminders/preview': {
    path: async (test) => {
      remindedCase = (await newCase(test)).id;
      return '/staff/cases/reminders/preview';
    },
    body: () => ({ ids: [remindedCase] }),
    expect: withCases(404, { director: 403, manager: 200, managerAlone: 200 }),
  },
  // Calls (lot T): the queue of whoever reads cases; the window of an incoming call for whoever handles cases, the Developer
  // for the Director too (question 410; nothing rings in simulation); a call ended and qualified on a case one acts on (here
  // held by nobody: the managers).
  'GET /staff/calls': { expect: withCases(200) },
  'GET /staff/calls/incoming': { expect: staffOf(200) },
  // Campaigns of calls (question 242): read, created and archived by whoever calls (question 427), the Developer for the
  // Director too (question 410, DEVELOPER_ACTS).
  'GET /staff/calls/campaigns': { expect: withCases(200) },
  'POST /staff/calls/campaigns': {
    body: () => ({ name: `Campagne ${randomUUID().slice(0, 8)}`, minDaysLate: 60, minAmount: null, creditorId: null }),
    // Whoever calls creates them (question 427).
    expect: withCases(201),
  },
  'PUT /staff/calls/campaigns/:id': {
    path: () => `/staff/calls/campaigns/${randomUUID()}`,
    body: () => ({ archived: true }),
    expect: withCases(404),
  },
  'PUT /staff/calls/incoming': { body: () => ({ answered: false }), expect: staffOf(204) },
  // The number that rings, told by the desktop application (26/12/2026): nothing is written.
  'POST /staff/calls/incoming': { body: () => ({ phone: '0999999999' }), expect: staffOf(200) },
  'POST /staff/calls/:id/hangup': {
    path: async (test) => `/staff/calls/${(await newCase(test)).id}/hangup`,
    expect: withCases(404, { director: 403, manager: 204, managerAlone: 204 }),
  },
  'POST /staff/calls/:id/qualification': {
    path: async (test) => `/staff/calls/${(await newCase(test)).id}/qualification`,
    body: () => ({
      outcome: 'NO_ANSWER',
      tcxCode: 'NON_REPONSE',
      interlocutor: 'standard',
      notes: '',
      promise: null,
      alreadyPaid: null,
      dispute: null,
      absent: null,
      months: null,
      recall: null,
      announced: true,
      sendRecap: false,
    }),
    expect: withCases(404, { director: 403, manager: 204, managerAlone: 204 }),
  },
  'DELETE /staff/calls/:id/qualification': {
    path: async (test) => `/staff/calls/${(await newCase(test)).id}/qualification`,
    expect: withCases(404, { director: 403, manager: 204, managerAlone: 204 }),
  },
  // The recording of a call (question 245): the Director and the manager, on a case they read, and the Developer for the
  // Director (question 410, DEVELOPER_ACTS); the liar reads none.
  'GET /staff/calls/recordings/:id': { path: recordedCall, expect: only({ director: 200, manager: 200, managerAlone: 200, liar: 404 }) },
  // The transcription of a call (question 396): the Director and the manager, and the Developer for the Director (question
  // 410, DEVELOPER_ACTS); none kept here.
  'GET /staff/calls/transcripts/:id': {
    path: () => `/staff/calls/transcripts/${randomUUID()}`,
    expect: only({ director: 404, manager: 404, managerAlone: 404, liar: 404 }),
  },
  // The summary of the last call by the assistant: whoever acts on the case; off in the tests (409).
  'POST /staff/calls/:id/ai-summary': {
    path: async (test) => `/staff/calls/${(await newCase(test)).id}/ai-summary`,
    expect: withCases(404, { director: 403, manager: 409, managerAlone: 409 }),
  },
  // The sheet proposed after the last call of the caller: none on a new case, nothing to decide (404).
  'POST /staff/calls/:id/ai-decision': {
    path: async (test) => `/staff/calls/${(await newCase(test)).id}/ai-decision`,
    body: () => ({ decision: 'IGNORED' }),
    expect: withCases(404, { director: 403 }),
  },
  // Litigation: read with the cases; opened and followed on a case one acts on (here held by nobody: the managers).
  'GET /staff/litigation': { expect: withCases(200) },
  'POST /staff/cases/litigation': {
    path: async (test) => {
      litigationCase = (await newCase(test)).id;
      return '/staff/cases/litigation';
    },
    body: () => ({ ids: [litigationCase], reason: 'Promesses non tenues', consentReceived: false }),
    expect: withCases(404, { director: 403, manager: 204, managerAlone: 204 }),
  },
  'PUT /staff/litigation/:id': {
    path: litigationFile('NOT_NEEDED', ''),
    body: () => ({ court: 'Tribunal de commerce de Lyon', partnerName: 'Me Durieux', version: 1 }),
    expect: withCases(404, { director: 403, manager: 204, managerAlone: 204 }),
  },
  'POST /staff/litigation/:id/stage': {
    path: litigationFile('NOT_NEEDED', '/stage'),
    body: () => ({ stage: 'PAYMENT_ORDER', version: 1 }),
    expect: withCases(404, { director: 403, manager: 204, managerAlone: 204 }),
  },
  'POST /staff/litigation/:id/consent': {
    path: litigationFile('WAITING', '/consent'),
    body: () => ({ version: 1 }),
    expect: withCases(404, { director: 403, manager: 204, managerAlone: 204 }),
  },
  // The summary of the assistant: whoever acts on the case; off in the tests (409), nothing to report yet (404).
  'POST /staff/cases/:id/ai-summary': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/ai-summary`,
    expect: withCases(404, { director: 403, manager: 409, managerAlone: 409 }),
  },
  'POST /staff/cases/:id/ai-summary/report': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/ai-summary/report`,
    expect: withCases(404, { director: 403 }),
  },
  // The journal of the assistant: the Director and the Developer; PostgreSQL refuses the liar.
  'GET /staff/ai/journal': { expect: only({ director: 200, developer: 200, liar: 403 }) },
  'GET /staff/ai/journal/export': { expect: only({ director: 200, developer: 200, liar: 403 }) },
  'GET /staff/notifications': { expect: staffOf(200) },
  'PUT /staff/notifications': { body: () => ({ ids: [randomUUID()], unread: false }), expect: staffOf(204) },
  'POST /staff/notifications/read': { body: () => ({ ids: [] }), expect: staffOf(204) },
  // Money: whoever acts on the case, the delegated Developer too (DEVELOPER_ACTS, 13/12/2026); the Director reads it without
  // acting.
  'POST /staff/cases/:id/payments': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/payments`,
    body: cheque,
    expect: only({ director: 403, manager: 204, managerAlone: 204, officerA: 404, officerB: 404, liar: 404 }),
  },
  'PUT /staff/cases/:id/payments/:paymentId': {
    path: paymentPath,
    body: () => ({ status: 'CASHED', version: 1 }),
    expect: only({ director: 403, manager: 204, managerAlone: 204, officerA: 404, officerB: 404, liar: 404 }),
  },
  'GET /staff/payment-plans': { expect: withCases(200) },
  'GET /staff/payment-plans/simulation/:id': {
    path: async (test) => `/staff/payment-plans/simulation/${(await owingCase(test)).id}`,
    expect: only({ director: 403, manager: 200, managerAlone: 200, officerA: 404, officerB: 404, liar: 404 }),
  },
  'POST /staff/payment-plans': {
    path: async (test) => {
      planned = { caseId: (await owingCase(test)).id, months: 3, method: 'TRANSFER', expected: 10000 };
      return '/staff/payment-plans';
    },
    body: () => planned,
    expect: only({ director: 403, manager: 200, managerAlone: 200, officerA: 404, officerB: 404, liar: 404 }),
  },
  // A plan of a case held by nobody: whoever may act on it is let in, then told the installment has changed (409).
  'POST /staff/payment-plans/:id/reminder': {
    path: async (test) => {
      const { id, creditorId } = await owingCase(test);
      const { rows } = await test.database.admin.query<{ id: string }>(
        `INSERT INTO payment_plans (case_id, creditor_id, total_cents, months, method, first_due_on, status, threshold_months, owned_by_director, requested_by)
         VALUES ($1, $2, 10000, 2, 'TRANSFER', '2099-01-15', 'ACTIVE', 6, false, $3) RETURNING id`,
        [id, creditorId, test.s.manager],
      );
      return `/staff/payment-plans/${rows[0]!.id}/reminder`;
    },
    body: () => ({ number: 1, amount: 5000 }),
    expect: withCases(404, { director: 403, manager: 409, managerAlone: 409 }),
  },
  // « Exporter » of Échéanciers (17/12/2026): whoever reads plans, each their own.
  'POST /staff/payment-plans/export': { path: () => '/staff/payment-plans/export?format=csv', body: () => ({ query: '' }), expect: withCases(200) },
  // « Annuler le plan » and « Modifier le plan » (17/12/2026), of a running plan on a case held by nobody: whoever acts on it;
  // the Director reads it only (403), the others do not see it (404).
  'POST /staff/payment-plans/:id/cancellation': {
    path: async (test) => `/staff/payment-plans/${await runningPlan(test)}/cancellation`,
    body: () => ({ reason: 'Accord trouvé autrement', version: 1 }),
    expect: withCases(404, { director: 403, manager: 204, managerAlone: 204 }),
  },
  // « Supprimer » a plan never signed (19/12/2026), waiting for the manager on a case held by nobody: whoever acts on it.
  'POST /staff/payment-plans/:id/deletion': {
    path: async (test) => `${(await pendingPlan(test)).replace('/requests/', '/')}/deletion`,
    body: () => ({ version: 1 }),
    expect: withCases(404, { director: 403, manager: 204, managerAlone: 204 }),
  },
  'POST /staff/payment-plans/:id/revision': {
    path: async (test) => `/staff/payment-plans/${await runningPlan(test)}/revision`,
    body: () => ({ months: 2, method: 'CHEQUE', expected: 10000, version: 1 }),
    expect: withCases(404, { director: 403, manager: 200, managerAlone: 200 }),
  },
  // « Vérifier la signature » (question 449), of a plan on a case held by nobody: whoever reads it.
  'GET /staff/payment-plans/:id/signature': {
    path: async (test) => `/staff/payment-plans/${await signedPlan(test, (await owingCase(test)).id)}/signature`,
    // The Developer under the administrative delegation reads the cases held by nobody, as the manager (question 410).
    expect: withCases(404, { director: 200, manager: 200, managerAlone: 200, developer: 200 }),
  },
  // The manager only (question 86), never the delegated Developer who asks for plans: the liar is let in by the guard, then
  // refused by PostgreSQL.
  'PUT /staff/payment-plans/requests/:id': {
    path: pendingPlan,
    body: () => ({ decision: 'APPROVED', version: 1 }),
    expect: only({ manager: 204, managerAlone: 204 }),
  },
  'GET /staff/interest-rates': { expect: staffOf(200) },
  'PUT /staff/interest-rates': {
    // Each caller writes a semester of its own: the value shown is that of nobody.
    body: () => ({ kind: 'ECB', validFrom: `${2030 + (rateTurn++ % 40)}-01-01`, rateBp: 215, expected: null }),
    expect: only({ director: 204, manager: 204, developer: 204, liar: 403 }),
  },
  // No rate of that value is shown to anybody: refused as changed, once the guard and PostgreSQL let the caller in.
  'POST /staff/interest-rates/removal': {
    body: () => ({ kind: 'LEGAL_INDIVIDUAL', validFrom: '2079-07-01', expected: 4999 }),
    expect: only({ director: 409, manager: 409, developer: 409, liar: 403 }),
  },
  // Documents: the cases one reads; a file is read from the disk, which the test does not fill: 500 for whoever gets that far.
  'POST /staff/documents/search': { body: () => ({ query: '' }), expect: withCases(200) },
  // Dropped in « Documents » of a case held by nobody (13/12/2026): the manager acts on it, the Director reads it without
  // acting on it, an officer does not see it. Without a case, the file is filed by its numbers: documents.test.ts.
  'POST /staff/documents/import': {
    path: async (test) => `/staff/documents/import?caseId=${(await newCase(test)).id}`,
    file: PDF,
    expect: withCases(404, { director: 403, manager: 200, managerAlone: 200 }),
  },
  'GET /staff/documents/compose': { expect: withCases(200) },
  // A grouped sending is the manager's, and the Developer's for the Director (question 410, DEVELOPER_ACTS); a count nobody
  // confirmed is refused, nothing is written.
  'POST /staff/documents/compose': {
    body: () => ({
      template: 'FRIENDLY',
      caseIds: null,
      filters: { creditor: 'all', age: '31-60' },
      expected: 99_999,
      channel: 'LETTER',
      delay: 8,
      months: 4,
      options: { table: true, pay: true, indemnity: true },
    }),
    expect: withCases(403, { manager: 409, managerAlone: 409 }),
  },
  // A case nobody holds: not found for whoever acts on cases.
  'POST /staff/documents/compose/email': { body: () => ({ template: 'FRIENDLY', caseId: '00000000-0000-4000-8000-000000000000' }), expect: withCases(404) },
  'POST /staff/documents/compose/preview': {
    body: () => ({ template: 'FRIENDLY', caseId: '00000000-0000-4000-8000-000000000000', channel: 'LETTER', delay: 8, highlight: false }),
    expect: withCases(404),
  },
  'POST /staff/documents/compose/recipients': { body: () => ({ query: 'aucun débiteur' }), expect: withCases(200) },
  'POST /staff/documents/compose/draft': { body: () => ({ template: 'FRIENDLY', caseId: '00000000-0000-4000-8000-000000000000' }), expect: withCases(404) },
  'POST /staff/documents/:id/share': {
    path: (test) => documentPath(test, '/share'),
    expect: only({ director: 403, manager: 204, managerAlone: 204, officerA: 404, officerB: 404, liar: 404 }),
  },
  // « Corbeille » (17/12/2026): the Director, the manager and the Developer for the Director, on what they act on; the
  // Director acts on none of the cases of nobody. A document not in the trash is not restored: 404 for everyone.
  'GET /staff/documents/trash': { expect: withCases(200) },
  'POST /staff/documents/:id/trash': {
    path: (test) => documentPath(test, '/trash'),
    expect: only({ director: 403, manager: 204, managerAlone: 204, officerA: 404, officerB: 404, liar: 404 }),
  },
  'POST /staff/documents/:id/restore': {
    path: (test) => documentPath(test, '/restore'),
    expect: only({ director: 404, manager: 404, managerAlone: 404, officerA: 404, officerB: 404, liar: 404 }),
  },
  // « Rattacher à un dossier »: a document to file is seen by the manager, the Developer for the Director (question 410,
  // DEVELOPER_ACTS) and its author alone (here the manager); it joins a case held by nobody, on which they act.
  'POST /staff/documents/:id/cases': {
    path: (test) => toFilePath(test, '/cases'),
    body: () => ({ query: 'X' }),
    expect: only({ director: 404, manager: 200, managerAlone: 200, officerA: 404, officerB: 404, liar: 404 }),
  },
  'POST /staff/documents/:id/attach': {
    path: (test) => toFilePath(test, '/attach'),
    body: () => ({ caseId: filingCase }),
    expect: only({ director: 404, manager: 204, managerAlone: 204, officerA: 404, officerB: 404, liar: 404 }),
  },
  // Posted to the debtor: the manager acts on the case held by nobody, which has no postal address; nothing leaves.
  'POST /staff/documents/:id/send': {
    path: (test) => documentPath(test, '/send'),
    expect: only({ director: 403, manager: 409, managerAlone: 409, officerA: 404, officerB: 404, liar: 404 }),
  },
  'GET /staff/documents/:id/history': {
    path: (test) => documentPath(test, '/history'),
    expect: only({ director: 200, manager: 200, managerAlone: 200, officerA: 404, officerB: 404, liar: 404 }),
  },
  'GET /staff/documents/:id/file': {
    path: (test) => documentPath(test, '/file'),
    expect: only({ director: 500, manager: 500, managerAlone: 500, officerA: 404, officerB: 404, liar: 404 }),
  },
  // A proof of sending (11/12/2026): this document proves none.
  'GET /staff/documents/:id/proof': {
    path: (test) => documentPath(test, '/proof'),
    expect: only({ director: 404, manager: 404, managerAlone: 404, officerA: 404, officerB: 404, liar: 404 }),
  },
  // The original that carried the access code (question 118): the Director alone, checked again by PostgreSQL; this document has none.
  'GET /staff/documents/:id/original': { path: (test) => documentPath(test, '/original'), expect: only({ developer: 404, director: 404, liar: 404 }) },
  // Templates: read by the team; imported, restored and submitted by the Director and the manager; published by the Director,
  // or the manager on their behalf. The liar is let in by the guard, then refused by PostgreSQL.
  'GET /staff/templates': { expect: staffOf(200) },
  // Reminder scenarios (13/12/2026): read by the team; created, changed, hidden by the Director or the holder of the
  // administrative delegation. The liar is let in by the guard, then refused by PostgreSQL.
  'GET /staff/reminder-scenarios': { expect: staffOf(200) },
  'POST /staff/reminder-scenarios': {
    body: () => ({ name: `Scénario ajouté ${++named}`, audience: 'BUSINESS', steps: SCENARIO_STEPS }),
    expect: only({ director: 200, manager: 200, developer: 200, liar: 403 }),
  },
  'PUT /staff/reminder-scenarios/:id': {
    path: freshScenario(''),
    body: () => ({ version: 1, name: `Scénario modifié ${++named}`, audience: 'CONSUMER', steps: SCENARIO_STEPS }),
    expect: only({ director: 204, manager: 204, developer: 204, liar: 403 }),
  },
  'PUT /staff/reminder-scenarios/:id/visibility': {
    path: freshScenario('/visibility'),
    body: () => ({ version: 1, hidden: true }),
    expect: only({ director: 204, manager: 204, developer: 204, liar: 403 }),
  },
  'GET /staff/templates/:id': { path: () => '/staff/templates/amiable', expect: staffOf(200) },
  // An invoice (13/12/2026): rendered as its PDF prints it, by the same rule as a letter.
  'GET /staff/templates/:id/render': { path: () => '/staff/templates/fac-com/render?sample=gh&highlight=1', expect: staffOf(200) },
  'POST /staff/templates': {
    body: () => ({ name: `Relance ajoutée ${++named}`, kind: 'LETTER' }),
    expect: only({ developer: 200, director: 200, manager: 200, managerAlone: 200, liar: 403 }),
  },
  // Hidden, shown again: by whoever validates templates (05/12/2026), as the review. Removed by them too, those of the firm
  // alone (13/12/2026).
  'DELETE /staff/templates/:id': { path: customTemplate, expect: only({ director: 204, manager: 204, developer: 204, liar: 403 }) },
  'POST /staff/templates/:id/hide': {
    path: hiddenTemplate(false, 'hide'),
    expect: only({ director: 204, manager: 204, developer: 204, liar: 403 }),
  },
  'POST /staff/templates/:id/show': {
    path: hiddenTemplate(true, 'show'),
    expect: only({ director: 204, manager: 204, developer: 204, liar: 403 }),
  },
  'POST /staff/templates/:id/import': {
    path: () => '/staff/templates/amiable/import',
    body: () => ({ zones: TEMPLATE_ZONES, fileName: 'amiable.txt' }),
    expect: only({ developer: 204, director: 204, manager: 204, managerAlone: 204, liar: 403 }),
  },
  'DELETE /staff/templates/:id/import': {
    path: () => '/staff/templates/amiable/import',
    expect: only({ developer: 204, director: 204, manager: 204, managerAlone: 204, liar: 403 }),
  },
  'POST /staff/templates/:id/import/undo': {
    path: templateIn('ferme', 'CANCELLED', '/import/undo'),
    expect: only({ developer: 204, director: 204, manager: 204, managerAlone: 204, liar: 403 }),
  },
  'POST /staff/templates/:id/restore': {
    path: () => '/staff/templates/echeancier/restore',
    body: () => ({}),
    expect: only({ developer: 204, director: 204, manager: 204, managerAlone: 204, liar: 403 }),
  },
  'POST /staff/templates/:id/submit': {
    path: templateIn('attestation', 'IMPORTED', '/submit'),
    body: () => ({ acknowledged: true }),
    expect: only({ developer: 204, director: 204, manager: 204, managerAlone: 204, liar: 403 }),
  },
  // A test sent to oneself: by whoever imports templates; a text waits for lot R.
  // A PDF preview: asked by whoever reads templates, read by whoever asked it alone.
  'POST /staff/templates/:id/preview': { path: () => '/staff/templates/amiable/preview', body: () => ({ sample: 'bp' }), expect: staffOf(200) },
  // The editor of the espace (14/12/2026): by whoever imports templates, asked of PostgreSQL too; nothing kept.
  'POST /staff/templates/:id/draft': {
    path: () => '/staff/templates/amiable/draft',
    body: () => ({ zones: TEMPLATE_ZONES, sample: 'bp', highlight: false }),
    expect: only({ developer: 200, director: 200, manager: 200, managerAlone: 200, liar: 403 }),
  },
  'GET /staff/templates/previews/:id/file': { path: () => `/staff/templates/previews/${randomUUID()}/file`, expect: staffOf(404) },
  'POST /staff/templates/:id/test': {
    path: () => '/staff/templates/sms/test',
    expect: only({ developer: 409, director: 409, manager: 409, managerAlone: 409, liar: 403 }),
  },
  'POST /staff/templates/:id/review': {
    path: templateIn('rappel', 'WAITING', '/review'),
    body: () => ({ approved: true }),
    expect: only({ director: 204, manager: 204, developer: 204, liar: 403 }),
  },
  // « E-mails transactionnels » (13/12/2026): read by the team, as the templates; the demonstration only, written by nobody.
  'GET /staff/transactional-emails': { expect: staffOf(200) },
  'GET /staff/transactional-emails/:id/preview': { path: () => '/staff/transactional-emails/case-closed/preview', expect: staffOf(200) },
  // Changed by the firm since lot H3, as a template: imported, restored and submitted by the Director and the manager,
  // published by the Director or the holder of the administrative delegation; the liar is refused by PostgreSQL.
  'GET /staff/transactional-emails/:id': { path: () => '/staff/transactional-emails/case-closed', expect: staffOf(200) },
  'POST /staff/transactional-emails/:id/import': {
    path: () => '/staff/transactional-emails/case-closed/import',
    body: () => ({ source: '<p>x</p>', fileName: 'x.hbs' }),
    expect: only({ developer: 204, director: 204, manager: 204, managerAlone: 204, liar: 403 }),
  },
  'POST /staff/transactional-emails/:id/draft': {
    path: () => '/staff/transactional-emails/case-closed/draft',
    body: () => ({ source: '<p>x</p>' }),
    expect: only({ developer: 200, director: 200, manager: 200, managerAlone: 200, liar: 403 }),
  },
  'DELETE /staff/transactional-emails/:id/import': {
    path: () => '/staff/transactional-emails/case-closed/import',
    expect: only({ developer: 204, director: 204, manager: 204, managerAlone: 204, liar: 403 }),
  },
  'POST /staff/transactional-emails/:id/import/undo': {
    path: emailIn('receipt', 'CANCELLED', '/import/undo'),
    expect: only({ developer: 204, director: 204, manager: 204, managerAlone: 204, liar: 403 }),
  },
  'POST /staff/transactional-emails/:id/restore': {
    path: () => '/staff/transactional-emails/cheque-bounced/restore',
    body: () => ({}),
    expect: only({ developer: 204, director: 204, manager: 204, managerAlone: 204, liar: 403 }),
  },
  'POST /staff/transactional-emails/:id/submit': {
    path: emailIn('installment-missed', 'IMPORTED', '/submit'),
    body: () => ({ acknowledged: true }),
    expect: only({ developer: 204, director: 204, manager: 204, managerAlone: 204, liar: 403 }),
  },
  'POST /staff/transactional-emails/:id/review': {
    path: emailIn('import-report', 'WAITING', '/review'),
    body: () => ({ approved: true }),
    expect: only({ director: 204, manager: 204, developer: 204, liar: 403 }),
  },
  // Debtors: no account; the sign-in answers the same to whoever is there.
  'POST /debtor/access': {
    // A SIREN known of nobody: refused alike, and counted on a key of its own each time.
    body: () => ({ identifier: { kind: 'SIREN', value: unknownSiren() }, code: 'ABCD', remember: false }),
    expect: everyone(401),
  },
  'POST /debtor/logout': { expect: everyone(204) },
  'GET /debtor/session': { expect: only({ debtorA: 200, debtorB: 200 }) },
  // A case announced to debtor A only.
  'GET /debtor/cases/:id': { path: (test) => `/debtor/cases/${test.s.cases.ofA}`, expect: only({ debtorA: 200, debtorB: 404 }) },
  'GET /debtor/cases/:id/messages': { path: (test) => `/debtor/cases/${test.s.cases.ofA}/messages`, expect: only({ debtorA: 200, debtorB: 404 }) },
  'POST /debtor/cases/:id/messages': {
    path: (test) => `/debtor/cases/${test.s.cases.ofA}/messages`,
    body: () => ({ text: 'Bonjour', attachmentKind: 'OTHER', attachments: [] }),
    expect: only({ debtorA: 204, debtorB: 404 }),
  },
  'POST /debtor/cases/:id/messages/read': { path: (test) => `/debtor/cases/${test.s.cases.ofA}/messages/read`, expect: only({ debtorA: 204, debtorB: 404 }) },
  'POST /debtor/cases/:id/requests': {
    path: (test) => `/debtor/cases/${test.s.cases.ofA}/requests`,
    body: () => ({ kind: 'CALLBACK', phone: '06 12 34 56 78', slot: 'MORNING' }),
    expect: only({ debtorA: 204, debtorB: 404 }),
  },
  'POST /debtor/attachments': { file: PDF, expect: only({ debtorA: 200, debtorB: 200 }) },
  // The plan proposed to debtor A, and its files: debtor B sees none of them.
  // Gone since the signature by a code (question 449): accepts nothing, from anybody.
  'POST /debtor/cases/:id/plan/acceptance': {
    path: (test) => debtorPlan(test, '/plan/acceptance'),
    body: () => ({ fingerprint: PLAN_FINGERPRINT, total: 10000, months: 2 }),
    expect: only({ debtorA: 410, debtorB: 410 }),
  },
  'POST /debtor/cases/:id/plan/signature-code': {
    path: async (test) => (await debtorMobile(test), debtorPlan(test, '/plan/signature-code')),
    body: () => ({ channel: 'SMS' }),
    expect: only({ debtorA: 200, debtorB: 404 }),
  },
  // No code asked: debtor A is told so (409), debtor B does not see the plan.
  'POST /debtor/cases/:id/plan/signature': {
    path: (test) => debtorPlan(test, '/plan/signature'),
    body: () => ({ code: '000000', signerName: 'Marc Test', fingerprint: PLAN_FINGERPRINT, total: 10000, months: 2 }),
    expect: only({ debtorA: 409, debtorB: 404 }),
  },
  'GET /debtor/cases/:id/plan/signed-file': {
    path: async (test) => {
      await test.database.admin.query(
        "UPDATE payment_plans SET status = 'CANCELLED' WHERE case_id = $1 AND status IN ('PENDING_MANAGER', 'WAITING_CREDITOR', 'WAITING_DEBTOR', 'ACTIVE')",
        [test.s.cases.ofA],
      );
      await signedPlan(test, test.s.cases.ofA);
      return `/debtor/cases/${test.s.cases.ofA}/plan/signed-file`;
    },
    expect: only({ debtorA: 200, debtorB: 404 }),
  },
  'GET /debtor/cases/:id/plan/file': { path: (test) => debtorPlan(test, '/plan/file'), expect: only({ debtorA: 200, debtorB: 404 }) },
  'GET /debtor/cases/:id/receipts/:receipt/file': { path: debtorReceipt, expect: only({ debtorA: 200, debtorB: 404 }) },
  'GET /debtor/cases/:id/invoices/:invoice/file': { path: debtorInvoice, expect: only({ debtorA: 200, debtorB: 404 }) },
  // Held by nobody: the manager answers; the Director reads it without acting.
  'POST /staff/cases/:id/portal-messages': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/portal-messages`,
    body: () => ({ text: 'Bonjour' }),
    expect: only({ director: 403, manager: 204, managerAlone: 204, officerA: 404, officerB: 404, liar: 404 }),
  },
  // Held by nobody, without a first letter: the manager is told so; the Director does not act on it.
  'POST /staff/cases/:id/payment-links': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/payment-links`,
    body: () => ({ channel: 'SMS', recipient: '06 12 48 77 03' }),
    expect: only({ director: 403, manager: 409, managerAlone: 409, officerA: 404, officerB: 404, liar: 404 }),
  },
  // Held by nobody, its debtor in no procedure: nothing to lift for the manager; the Director does not act on it; a claims
  // officer is stopped by the guard, the liar by PostgreSQL.
  'POST /staff/cases/:id/insolvency-lift': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/insolvency-lift`,
    body: () => ({ notice: randomUUID(), count: 1, reason: 'Accord écrit du mandataire judiciaire' }),
    expect: only({ developer: 409, director: 403, manager: 409, managerAlone: 409, liar: 403 }),
  },
  // « Actualiser » the BODACC (17/12/2026): whoever acts on the case; held by nobody, its debtor an individual: not
  // applicable for the manager; the Director does not act on it; the officers do not read it.
  // The contacts Société Contacts publishes for the debtor (22/12/2026): whoever acts on the case; no key in the tests.
  'GET /staff/cases/:id/contact-suggestions': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/contact-suggestions`,
    expect: only({ developer: 200, director: 403, manager: 200, managerAlone: 200, officerA: 404, officerB: 404, liar: 404 }),
  },
  'POST /staff/cases/:id/contact-suggestions': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/contact-suggestions`,
    expect: only({ director: 403, manager: 409, managerAlone: 409, officerA: 404, officerB: 404, liar: 404 }),
  },
  'POST /staff/cases/:id/contact-suggestions/search': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/contact-suggestions/search`,
    expect: only({ director: 403, manager: 409, managerAlone: 409, officerA: 404, officerB: 404, liar: 404 }),
  },
  'POST /staff/cases/:id/bodacc-refresh': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/bodacc-refresh`,
    expect: only({ director: 403, manager: 409, managerAlone: 409, officerA: 404, officerB: 404, liar: 404 }),
  },
  // « Annuler » after « Lever la suspension » (17/12/2026): nothing lifted by the manager on a case held by nobody; the
  // Director does not act on it; a claims officer is stopped by the guard, the liar by PostgreSQL.
  'POST /staff/cases/:id/insolvency-restore': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/insolvency-restore`,
    body: () => ({ count: 1 }),
    expect: only({ developer: 409, director: 403, manager: 409, managerAlone: 409, liar: 403 }),
  },
  // Held by nobody, with another number of accounts than the confirmation said: the manager is told so; the Director does not act on it.
  'POST /staff/cases/:id/creditor-requests': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/creditor-requests`,
    body: () => ({ topic: 'OTHER', text: 'Bonjour', accounts: 999 }),
    expect: only({ director: 403, manager: 409, managerAlone: 409, officerA: 404, officerB: 404, liar: 404 }),
  },
  // The assistant is off: the manager is told so; the Director does not act on the case.
  'POST /staff/cases/:id/creditor-requests/ai-draft': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/creditor-requests/ai-draft`,
    body: () => ({ topic: 'MISSING_ATTACHMENT', note: '' }),
    expect: only({ director: 403, manager: 409, managerAlone: 409, officerA: 404, officerB: 404, liar: 404 }),
  },
  // A draft nobody asked.
  'GET /staff/cases/:id/creditor-requests/ai-draft/:askId': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/creditor-requests/ai-draft/${randomUUID()}`,
    expect: only({ developer: 404, director: 403, manager: 404, managerAlone: 404, officerA: 404, officerB: 404, liar: 404 }),
  },
  // Held by nobody and not in dispute: the manager is told it changed; the Director does not act on it.
  'POST /staff/cases/:id/dispute/lift': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/dispute/lift`,
    body: () => ({ reason: 'Contestation non fondée' }),
    expect: only({ director: 403, manager: 409, managerAlone: 409, officerA: 404, officerB: 404, liar: 404 }),
  },
  // Whoever acts on the case holds it; the manager on one held by nobody.
  'POST /staff/cases/:id/hold': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/hold`,
    body: () => ({ reason: 'Geste commercial en cours' }),
    expect: only({ director: 403, manager: 204, managerAlone: 204, officerA: 404, officerB: 404, liar: 404 }),
  },
  // Not held: the manager is told it changed.
  'POST /staff/cases/:id/hold/lift': {
    path: async (test) => `/staff/cases/${(await newCase(test)).id}/hold/lift`,
    expect: only({ director: 403, manager: 409, managerAlone: 409, officerA: 404, officerB: 404, liar: 404 }),
  },
  // « Annuler la demande »: whoever acts on the case; the Director does not act on it, the officers do not see it.
  'PUT /staff/cases/:id/creditor-requests/:requestId/cancel': {
    path: async (test) => {
      const { caseId, requestId } = await openRequest(test);
      return `/staff/cases/${caseId}/creditor-requests/${requestId}/cancel`;
    },
    body: () => ({ cancelled: true }),
    expect: only({ director: 403, manager: 204, managerAlone: 204, officerA: 404, officerB: 404, liar: 404 }),
  },
  // Creditors: their own cases only; the cases of A are not those of B.
  'GET /partner/portal/dashboard': { expect: only({ partnerA: 200, partnerB: 200 }) },
  'GET /partner/portal/payouts': { expect: only({ partnerA: 200, partnerB: 200 }) },
  'GET /partner/portal/documents': { expect: only({ partnerA: 200, partnerB: 200 }) },
  'GET /partner/portal/agreement': { expect: only({ partnerA: 200, partnerB: 200 }) },
  // Creditor B has none: its own, never that of A.
  'GET /partner/portal/agreement/file': {
    path: async (test) => {
      await cleanAgreement(test);
      return '/partner/portal/agreement/file';
    },
    expect: only({ partnerA: 200, partnerB: 404 }),
  },
  'GET /partner/portal/reports': { expect: only({ partnerA: 200, partnerB: 200 }) },
  'GET /partner/portal/documents/:id/file': { path: partnerDocument, expect: only({ partnerA: 200, partnerB: 404 }) },
  'GET /partner/portal/statement': { path: () => '/partner/portal/statement?from=2026-01-01&to=2026-12-31', expect: only({ partnerA: 200, partnerB: 200 }) },
  'POST /partner/portal/statement/pdf': { body: () => ({ from: '2026-01-01', to: '2026-12-31' }), expect: only({ partnerA: 200, partnerB: 200 }) },
  'GET /partner/portal/statement/pdfs/:id/file': {
    path: () => `/partner/portal/statement/pdfs/${randomUUID()}/file`,
    expect: only({ partnerA: 404, partnerB: 404 }),
  },
  // « Factures et avoirs »: its own documents only; an unknown document or request is nothing (apps/api billing-pdf.test.ts for another creditor's).
  'GET /partner/portal/billing': { expect: only({ partnerA: 200, partnerB: 200 }) },
  'POST /partner/portal/billing/:id/pdf': { path: () => `/partner/portal/billing/${randomUUID()}/pdf`, expect: only({ partnerA: 404, partnerB: 404 }) },
  'GET /partner/portal/billing/pdfs/:id/file': {
    path: () => `/partner/portal/billing/pdfs/${randomUUID()}/file`,
    expect: only({ partnerA: 404, partnerB: 404 }),
  },
  'GET /partner/portal/cases': { expect: only({ partnerA: 200, partnerB: 200 }) },
  'GET /partner/portal/cases/:id': { path: (test) => `/partner/portal/cases/${test.s.cases.ofA}`, expect: only({ partnerA: 200, partnerB: 404 }) },
  'POST /partner/portal/plans/:id/decision': { path: creditorPlan, body: () => ({ accepted: true }), expect: only({ partnerA: 204, partnerB: 404 }) },
  // « Demandes »: its own requests only; a request of creditor A is nothing to creditor B.
  'GET /partner/portal/requests': { expect: only({ partnerA: 200, partnerB: 200 }) },
  'POST /partner/portal/requests/:id/answer': {
    path: async (test) => `/partner/portal/requests/${(await openRequest(test)).requestId}/answer`,
    body: () => ({ text: 'Voici la pièce.', attachments: [] }),
    expect: only({ partnerA: 204, partnerB: 404 }),
  },
  // Without a mandate in force (the test set has none), a deposit is refused alike for both creditors.
  'POST /partner/portal/claims': {
    body: () => ({
      debtor: 'Bâtiplus SAS',
      siret: '',
      email: '',
      phone: '',
      address: '14 rue des Forges, 69007 Lyon',
      attachments: [],
      invoices: [INVOICE_OF_CLAIM],
    }),
    expect: only({ partnerA: 409, partnerB: 409 }),
  },
  'POST /partner/portal/email-check': { body: () => ({ email: 'contact@exemple.fr' }), expect: only({ partnerA: 200, partnerB: 200 }) },
  'POST /partner/portal/attachments': { file: PDF, expect: only({ partnerA: 200, partnerB: 200 }) },
  // The file of the matrix is a PDF: unreadable as claims, alike for both creditors.
  'POST /partner/portal/imports': { file: PDF, expect: only({ partnerA: 422, partnerB: 422 }) },
  'POST /partner/portal/imports/:id/confirm': { path: () => `/partner/portal/imports/${randomUUID()}/confirm`, expect: only({ partnerA: 404, partnerB: 404 }) },
  // Before any code: open to whoever is there, and the same answer for all.
  'GET /debtor/links/:token': { path: () => `/debtor/links/${randomBytes(9).toString('base64url')}`, expect: everyone(404) },
  'POST /debtor/code-by-sms': { body: () => ({ kind: 'SIREN', value: unknownSiren() }), expect: everyone(200) },
  'GET /debtor/limited/payment': { expect: everyone(200) },
  // The values of the test set are between brackets: no RIB, for anyone (question 273).
  'GET /debtor/limited/rib/file': { expect: everyone(409) },
  'POST /debtor/limited/email-check': { body: () => ({ email: 'contact@exemple.fr' }), expect: everyone(200) },
  'POST /debtor/limited/messages': {
    body: () => ({ name: 'Jean Martin', email: '', reference: '', text: 'Bonjour', attachments: [] }),
    expect: everyone(204),
  },
};

/**
 * Question 410 (11/12/2026): the Developer under the administrative delegation acts on the cases he reads for the Director,
 * as the manager does; on these routes he gets what the manager gets.
 */
const DEVELOPER_ACTS: Record<string, number> = {
  'POST /staff/cases/notes/import': 409,
  'POST /staff/cases/notes/preview': 200,
  'DELETE /staff/calls/:id/qualification': 204,
  'DELETE /staff/emails/drafts/:id': 204,
  'DELETE /staff/reminders/:id': 204,
  'GET /staff/calls': 200,
  'GET /staff/calls/campaigns': 200,
  'GET /staff/calls/recordings/:id': 200,
  'GET /staff/calls/transcripts/:id': 404,
  'GET /staff/cases/:id/access-code': 200,
  'GET /staff/documents/:id/file': 500,
  'GET /staff/documents/:id/history': 200,
  'GET /staff/documents/:id/proof': 404,
  'GET /staff/documents/compose': 200,
  'GET /staff/documents/trash': 200,
  'GET /staff/emails': 200,
  'GET /staff/emails/:id/cases': 200,
  'GET /staff/emails/:id/forward-recipients': 200,
  'GET /staff/litigation': 200,
  'GET /staff/payment-plans': 200,
  'GET /staff/payment-plans/simulation/:id': 200,
  'POST /staff/payment-plans/export': 200,
  'GET /staff/reminders': 200,
  'GET /staff/reminders/targets': 200,
  'GET /staff/sendings/uncertain': 200,
  'GET /staff/sms': 200,
  'GET /staff/sms/:id/templates': 200,
  'POST /staff/calls/:id/ai-decision': 404,
  'POST /staff/calls/:id/ai-summary': 409,
  'POST /staff/calls/:id/hangup': 204,
  'POST /staff/calls/:id/qualification': 204,
  'POST /staff/calls/campaigns': 201,
  'POST /staff/cases/:id/access-code/regenerate': 204,
  'POST /staff/cases/:id/address/confirm': 204,
  'POST /staff/cases/:id/ai-summary': 409,
  'POST /staff/cases/:id/ai-summary/report': 404,
  'POST /staff/cases/:id/coordinates': 204,
  'POST /staff/cases/:id/bodacc-refresh': 409,
  'POST /staff/cases/:id/contact-suggestions': 409,
  'POST /staff/cases/:id/contact-suggestions/search': 409,
  'POST /staff/cases/:id/creditor-requests': 409,
  'POST /staff/cases/:id/creditor-requests/ai-draft': 409,
  'POST /staff/cases/:id/dispute/lift': 409,
  'POST /staff/cases/:id/hold': 204,
  'POST /staff/cases/:id/hold/lift': 409,
  'POST /staff/cases/:id/notes': 204,
  'POST /staff/cases/:id/notes/ai-draft': 409,
  'POST /staff/cases/:id/payment-links': 409,
  'POST /staff/cases/:id/payments': 204,
  'POST /staff/cases/:id/portal-messages': 204,
  'POST /staff/cases/:id/reminders': 409,
  'POST /staff/cases/exchanges': 200,
  'POST /staff/cases/exchanges/export': 200,
  'POST /staff/cases/export': 200,
  'POST /staff/cases/litigation': 204,
  'POST /staff/cases/reminders': 200,
  'POST /staff/cases/reminders/preview': 200,
  'POST /staff/documents/:id/attach': 204,
  'POST /staff/documents/:id/cases': 200,
  'POST /staff/documents/:id/restore': 404,
  'POST /staff/documents/:id/send': 409,
  'POST /staff/documents/:id/share': 204,
  'POST /staff/documents/:id/trash': 204,
  'POST /staff/documents/compose': 409,
  'POST /staff/documents/compose/draft': 404,
  'POST /staff/documents/compose/email': 404,
  'POST /staff/documents/compose/preview': 404,
  'POST /staff/documents/compose/recipients': 200,
  'POST /staff/documents/import': 200,
  'POST /staff/documents/search': 200,
  'POST /staff/emails/:id/ai-draft': 409,
  'POST /staff/emails/:id/forward': 422,
  'POST /staff/emails/:id/link': 409,
  'POST /staff/emails/:id/read': 204,
  'POST /staff/emails/:id/replies': 409,
  'POST /staff/emails/drafts': 200,
  'POST /staff/emails/messages': 409,
  'POST /staff/emails/recipients': 200,
  'POST /staff/emails/search': 200,
  'POST /staff/emails/ai-subject': 404,
  'POST /staff/gdpr/requests': 204,
  'POST /staff/litigation/:id/consent': 204,
  'POST /staff/litigation/:id/stage': 204,
  'POST /staff/payment-plans': 200,
  'POST /staff/payment-plans/:id/reminder': 409,
  'POST /staff/payment-plans/:id/cancellation': 204,
  'POST /staff/payment-plans/:id/deletion': 204,
  'POST /staff/payment-plans/:id/revision': 200,
  'POST /staff/reminders': 200,
  'POST /staff/sms/:id/ai-draft': 409,
  'POST /staff/sms/:id/link': 404,
  'POST /staff/sms/:id/messages': 204,
  'POST /staff/sms/:id/read': 204,
  'POST /staff/sms/:id/stop-lift': 409,
  'PUT /staff/calls/campaigns/:id': 404,
  'PUT /staff/cases/:id/coordinates/:coordinateId': 204,
  'PUT /staff/cases/:id/creditor-requests/:requestId/cancel': 204,
  'PUT /staff/cases/:id/debtor': 409,
  'PUT /staff/cases/:id/debtor-details': 204,
  'PUT /staff/cases/:id/invoices/:invoiceId/state': 204,
  'PUT /staff/cases/:id/payments/:paymentId': 204,
  'PUT /staff/emails/:id/archive': 204,
  'PUT /staff/emails/:id/category': 204,
  'PUT /staff/litigation/:id': 204,
  'PUT /staff/reminders/:id': 204,
  'PUT /staff/sendings/:id/settlement': 204,
};
for (const [route, status] of Object.entries(DEVELOPER_ACTS)) MATRIX[route] = { ...MATRIX[route]!, expect: { ...MATRIX[route]!.expect, developer: status } };
