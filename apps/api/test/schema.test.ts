import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { migrate } from '../src/platform/database/migrate';
import { createTestDatabase, type TestDatabase } from './database';
import { readPrismaSchema } from './prisma-schema';

/** These rules hold for every table, those of the next lots included. */
let test: TestDatabase;
const rows = async <T extends object>(sql: string, values: unknown[] = []) => (await test.admin.query<T>(sql, values)).rows;
const TABLES = "c.relkind = 'r' AND n.nspname = 'public' AND c.relname <> '_prisma_migrations'";

beforeAll(async () => {
  test = await createTestDatabase();
});
afterAll(() => test.drop());

describe('row-level security', () => {
  it('is enabled and forced on every table, with at least one policy', async () => {
    const open = await rows(`
      SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE ${TABLES} AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid))`);
    expect(open).toEqual([]);
  });

  it('gives nothing to everyone, nor to the login roles', async () => {
    const granted = await rows(`
      SELECT n.nspname, c.relname, coalesce(r.rolname, 'PUBLIC') AS grantee
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace CROSS JOIN LATERAL aclexplode(c.relacl) a LEFT JOIN pg_roles r ON r.oid = a.grantee
      WHERE n.nspname IN ('public', 'app') AND (a.grantee = 0 OR r.rolname IN ('legarec_app', 'legarec_jobs'))`);
    expect(granted).toEqual([]);
    const functions = await rows(`
      SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'app' AND p.prokind = 'f' AND (p.proacl IS NULL OR EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee = 0))`);
    // Trigger functions are never called directly.
    expect(functions.map((row) => (row as { proname: string }).proname).filter((name) => name !== 'refuse_change')).toEqual([]);
  });

  it.each(['app', 'jobs'] as const)('refuses everything to legarec_%s until it takes a role', async (role) => {
    const client = new pg.Client({ connectionString: test.url(role) });
    await client.connect();
    try {
      const tables = await rows<{ relname: string }>(`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE ${TABLES}`);
      expect(tables.length).toBeGreaterThan(10);
      for (const { relname } of tables) {
        for (const sql of [`SELECT * FROM public.${relname}`, `DELETE FROM public.${relname}`])
          await expect(client.query(sql)).rejects.toThrow(/permission denied/u);
      }
      await expect(client.query('SELECT app.log($1, NULL, NULL, $1)', ['X'])).rejects.toThrow(/permission denied/u);
      for (const forbidden of ['legarec_owner', 'legarec_definer', role === 'app' ? 'legarec_worker' : 'legarec_auth', 'legarec_admin']) {
        await expect(client.query(`SET ROLE ${forbidden}`)).rejects.toThrow(/permission denied|does not exist/u);
      }
    } finally {
      await client.end();
    }
  });

  it('cannot be bypassed by any role of the application', async () => {
    const roles = await rows(
      "SELECT rolname FROM pg_roles WHERE rolname LIKE 'legarec\\_%' AND rolname <> 'legarec_admin' AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolinherit OR rolreplication)",
    );
    expect(roles).toEqual([]);
  });
});

describe('tables of a case', () => {
  it('carry the creditor of the case, checked by a composite key without cascade', async () => {
    const tables = await rows<{ table_name: string }>(
      "SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'case_id'",
    );
    expect(tables.length).toBeGreaterThan(0);
    for (const { table_name } of tables) {
      const keys = await rows<{ definition: string; confupdtype: string; confdeltype: string }>(
        "SELECT pg_get_constraintdef(oid) AS definition, confupdtype, confdeltype FROM pg_constraint WHERE conrelid = $1::regclass AND contype = 'f' AND confrelid = 'cases'::regclass",
        [table_name],
      );
      expect(keys, table_name).toEqual([
        { definition: 'FOREIGN KEY (case_id, creditor_id) REFERENCES cases(id, creditor_id)', confupdtype: 'a', confdeltype: 'a' },
      ]);
      const optional = await rows("SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = 'case_id' AND is_nullable = 'YES'", [
        table_name,
      ]);
      if (optional.length) {
        const check = await rows(
          "SELECT 1 FROM pg_constraint WHERE conrelid = $1::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%case_id IS NULL%creditor_id IS NOT NULL%'",
          [table_name],
        );
        expect(check, `${table_name}: a case without its creditor`).toHaveLength(1);
      }
    }
  });

  it('never cascade a change nor a deletion, whatever the table', async () => {
    const cascades = await rows(
      "SELECT conrelid::regclass::text AS source, conname FROM pg_constraint WHERE contype = 'f' AND connamespace = 'public'::regnamespace AND (confupdtype <> 'a' OR confdeltype NOT IN ('a', 'r'))",
    );
    expect(cascades).toEqual([]);
  });
});

describe('functions that see more than their caller', () => {
  it('belong to a role without login, with a fixed search path', async () => {
    const wrong = await rows(`
      SELECT p.proname, r.rolname, p.proconfig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace JOIN pg_roles r ON r.oid = p.proowner
      WHERE n.nspname IN ('app', 'public') AND p.prosecdef AND ((r.rolname <> 'legarec_definer' AND NOT (r.rolname = 'legarec_forgetter' AND p.proname IN ('forget_case', 'forget_debtor', 'forget_remittances', 'forget_lone_invoices', 'forget_bounced_payments', 'forget_accounting_documents', 'forget_trash', 'forget_waiting_files', 'forget_case_story', 'forget_old_history', 'forget_imported_letter'))) OR r.rolcanlogin OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public, pg_temp'])`);
    expect(wrong).toEqual([]);
  });
});

const rightsOf = async (role: string) =>
  (
    await rows<{ entry: string }>(
      `SELECT c.relname || ' ' || a.privilege_type || ' (*)' AS entry
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace CROSS JOIN LATERAL aclexplode(c.relacl) a JOIN pg_roles r ON r.oid = a.grantee
       WHERE n.nspname = 'public' AND r.rolname = $1
       UNION ALL
       SELECT c.relname || ' ' || a.privilege_type || ' (' || string_agg(t.attname, ', ' ORDER BY t.attname) || ')'
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_attribute t ON t.attrelid = c.oid CROSS JOIN LATERAL aclexplode(t.attacl) a JOIN pg_roles r ON r.oid = a.grantee
       WHERE n.nspname = 'public' AND r.rolname = $1 GROUP BY c.relname, a.privilege_type
       ORDER BY 1`,
      [role],
    )
  ).map((row) => row.entry);

const IDEMPOTENCY = [
  'idempotency_keys INSERT (actor, key, request_hash, route)',
  'idempotency_keys SELECT (actor, created_at, key, request_hash, result, route, status)',
  'idempotency_keys UPDATE (created_at, request_hash, result, route, status)',
];
const CASE_EVENTS =
  'case_events SELECT (actor_id, actor_kind, actor_label, case_id, creditor_id, detail, id, kind, occurred_at, on_behalf_of_id, title, tone, visible_to_creditor)';
const DEBTORS = 'debtors SELECT (anonymized_at, created_at, id, kind, legal_form_checked_at, legal_form_code, legal_form_source, name, name_confirmed, siren)';

const MONEY_OUTSIDE = [
  // Documents shared with them, clean and without the access code (policies).
  'documents SELECT (case_id, category, created_at, creditor_id, id, kind, original_name, size_bytes, title)',
  'installments SELECT (amount_cents, case_id, creditor_id, due_on, id, number, plan_id)',
  'payment_allocations SELECT (amount_cents, case_id, component, creditor_id, id, invoice_id, payment_id, reverses_id)',
  'payment_plans SELECT (accepted_at, case_id, creditor_id, first_due_on, id, method, months, status, total_cents)',
  'payments SELECT (amount_cents, case_id, creditor_id, id, method, received_on, status)',
];

describe('rights of the roles that face the outside', () => {
  // Any addition shows here: it must be wanted.
  const expected: Record<string, string[]> = {
    // Sign-in: the credentials of one account at a time, which its policies choose.
    legarec_auth: [
      'auth_tokens INSERT (expires_at, purpose, session_id, token_hash, user_id)',
      'auth_tokens SELECT (created_at, expires_at, id, opened_at, purpose, session_id, token_hash, used_at, user_id)',
      'auth_tokens UPDATE (expires_at, opened_at, used_at)',
      'backup_codes DELETE (*)',
      'backup_codes INSERT (code_hash, user_id)',
      'backup_codes SELECT (code_hash, id, used_at, user_id)',
      'backup_codes UPDATE (used_at)',
      'second_factors DELETE (*)',
      'second_factors INSERT (confirmed_at, credential_id, id, kind, public_key, secret_cipher, sign_count, transports, user_id)',
      'second_factors SELECT (confirmed_at, created_at, credential_id, id, kind, last_step, last_used_at, public_key, secret_cipher, sign_count, transports, user_id)',
      'second_factors UPDATE (confirmed_at, last_step, last_used_at, secret_cipher, sign_count)',
      'user_devices INSERT (expires_at, label, token_hash, user_id)',
      'user_devices SELECT (expires_at, id, token_hash, user_id)',
      'user_devices UPDATE (expires_at, label, last_seen_at)',
      'user_sessions INSERT (device_label, expires_at, ip, mobile, persistent, portal, second_factor_at, second_factor_needed, token_hash, user_id)',
      'user_sessions SELECT (created_at, device_label, expires_at, id, ip, last_seen_at, locked_at, mobile, persistent, portal, proved_at, revoked_at, second_factor_at, second_factor_needed, user_id)',
      'user_sessions UPDATE (expires_at, last_seen_at, locked_at, proved_at, revoked_at, second_factor_at, token_hash)',
      // The code of the lock screen (12/12/2026): one account at a time, as the second factors.
      'staff_unlock_codes DELETE (*)',
      'staff_unlock_codes INSERT (code_hash, user_id)',
      'staff_unlock_codes SELECT (code_hash, created_at, updated_at, user_id)',
      'staff_unlock_codes UPDATE (code_hash, updated_at)',
      'users SELECT (creditor_id, email, first_name, id, last_name, last_seen_at, password_hash, role, status, two_factor_required)',
      'users UPDATE (last_seen_at, password_changed_at, password_hash, status)',
    ],
    legarec_hook: [
      'webhook_events INSERT (id, kind, occurred_at, provider, provider_event_id, provider_ref, sending_id, status)',
      'webhook_events SELECT (id, provider, provider_event_id)',
    ],
    // The public site reads and writes by its two functions alone.
    legarec_public: [],
    // n8n (lot X): the name and the scopes of its own account, never a digest.
    legarec_service: [...IDEMPOTENCY, 'service_accounts SELECT (id, name, revoked_at, scopes)'],
    legarec_partner: [
      'case_events SELECT (actor_kind, actor_label, case_id, creditor_id, detail, id, kind, occurred_at, title, tone, visible_to_creditor)',
      // The collective procedure told to its cases and not lifted (question 346): neither the reason nor who lifted it.
      'case_insolvencies SELECT (case_id, creditor_id, lifted_at, notice_id)',
      'cases SELECT (anonymized_at, closed_on, creditor_id, debtor_id, deposited_name, external_reference, id, opened_on, reference, status)',
      // « Demandes » (07/12/2026): its own requests, none cancelled, without who wrote, answered or withdrew them.
      'creditor_request_attachments SELECT (case_id, creditor_id, document_id, id, request_id)',
      'creditor_requests SELECT (answer, answered_at, case_id, created_at, creditor_id, id, state, text, topic)',
      'creditors SELECT (id, name, siren, status)',
      'debtors SELECT (id, kind, name, siren)',
      // Who signed the plans of its cases, when, and the signed PDF (question 449).
      'plan_signatures SELECT (case_id, code_channel, creditor_id, id, plan_id, signed_at, signed_document_id, signer_name)',
      'insolvency_notices SELECT (id, judged_on, kind, nature, published_on)',
      ...IDEMPOTENCY,
      'users SELECT (creditor_id, email, first_name, id, last_name, role, status)',
      'case_invoices SELECT (case_id, claimed_cents, creditor_id, due_on, external_ref, id, issued_on, number, principal_cents, principal_paid_cents, reference, state, waived_cents)',
      // The creditor step of a plan, and the payments of its cases: date, amount, means.
      ...MONEY_OUTSIDE.filter((entry) => !entry.startsWith('payment_plans')),
      // When a plan was asked, and beyond which length it needs the creditor.
      'payment_plans SELECT (accepted_at, case_id, created_at, creditor_id, first_due_on, id, method, months, status, threshold_months, total_cents)',
      'plan_approvals SELECT (case_id, creditor_id, decided_at, decision, id, plan_id, step)',
      // Its imports of claims, until it confirms them.
      'claim_imports INSERT (by_staff, claims, creditor_id, errors, id, lines, status, total_cents, uploaded_by, valid)',
      'claim_imports SELECT (by_staff, claims, confirmed_at, created_at, created_count, creditor_id, errors, expires_at, id, lines, status, total_cents, uploaded_by, valid)',
      'claim_imports UPDATE (claims, confirmed_at, created_count, errors, status)',
      // Its statement in PDF, read once.
      'statement_pdfs DELETE (*)',
      'statement_pdfs INSERT (creditor_id, period_from, period_to, remittance_id, requested_by)',
      'statement_pdfs SELECT (created_at, creditor_id, failure, id, pdf, period_from, period_to, remittance_id, requested_by, status)',
      // The PDF of its own invoices and credit notes (lot S), written by the worker.
      'billing_pdfs DELETE (*)',
      'billing_pdfs INSERT (document_id, requested_by)',
      'billing_pdfs SELECT (created_at, document_id, failure, id, pdf, requested_by, status)',
    ],
    legarec_debtor: [
      'cases SELECT (closed_on, creditor_id, debtor_id, formal_notice_on, id, mandate_id, opened_on, reference, status)',
      // What they owe, with its interest, and how to pay it: never the fees of the mandate, nor any other setting.
      'creditors SELECT (id, name)',
      'interest_rates SELECT (id, kind, rate_bp, valid_from)',
      'mandates SELECT (contract_rate_bp, creditor_id, fixed_indemnity, id, interest_mode)',
      'settings SELECT (key, value)',
      'payment_plans SELECT (accepted_at, case_id, created_at, creditor_id, document_id, document_sha256, first_due_on, id, method, months, status, total_cents)',
      'debtors SELECT (id, kind, name, siren)',
      ...IDEMPOTENCY,
      'case_invoices SELECT (case_id, claimed_cents, creditor_id, due_on, external_ref, id, issued_on, number, principal_cents, principal_paid_cents, reference, state, waived_cents)',
      ...MONEY_OUTSIDE.filter((entry) => !entry.startsWith('payment_plans') && !entry.startsWith('documents')),
      'documents SELECT (case_id, category, created_at, creditor_id, id, kind, original_name, scan_status, size_bytes, source, title)',
      'portal_message_attachments SELECT (case_id, creditor_id, document_id, id, message_id)',
      'portal_messages SELECT (case_id, created_at, creditor_id, id, read_by_debtor_at, read_by_staff_at, request_kind, side, text)',
      'plan_signatures SELECT (case_id, code_channel, creditor_id, id, plan_id, signed_at, signed_document_id, signer_name)',
      'receipts SELECT (case_id, creditor_id, document_id, id, issued_at, number, payment_id)',
    ],
  };
  it.each(Object.entries(expected))('%s', async (role, rights) => {
    expect((await rightsOf(role)).sort()).toEqual([...rights].sort());
  });

  it('never let the team read a password, a token or an encrypted value', async () => {
    const readable = await rows(`
      SELECT c.relname, t.attname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_attribute t ON t.attrelid = c.oid
      WHERE n.nspname = 'public' AND t.attnum > 0 AND t.attname ~ '(_hash|_cipher|_hmac)$' AND c.relkind = 'r'
        AND has_column_privilege('legarec_staff', c.oid, t.attname, 'SELECT') AND c.relname <> 'idempotency_keys'`);
    expect(readable).toEqual([]);
  });
});

describe('rights of the roles inside', () => {
  // Any addition shows here too: the team reads, and writes by the functions; only the purge erases.
  const expected: Record<string, string[]> = {
    legarec_staff: [
      'audit_log SELECT (action, actor_id, actor_kind, actor_label, entity_id, entity_type, id, ip, occurred_at, on_behalf_of_id, params, request_id)',
      CASE_EVENTS,
      'cases UPDATE (closed_on, external_reference, status, version)',
      DEBTORS,
      'delegations SELECT (delegate_role, granted_at, granted_by, id, kind, withdrawn_at, withdrawn_by)',
      ...IDEMPOTENCY,
      'mailbox_requests SELECT (created_at, decided_at, decided_by, id, local, requested_by, status, user_id)',
      // OVH mailboxes (lot R): read in Paramètres techniques, never the password; written by their functions.
      'mailbox_auto_replies SELECT (mailbox_id, ovh_state, removing, text, until, updated_at)',
      'mailbox_redirections SELECT (created_at, id, mailbox_id, ovh_state, removing, target)',
      'mailboxes SELECT (address, created_at, created_by, holder_id, id, kind, last_synced_at, on_behalf_of_id, ovh_error, ovh_state, password_changed_at, protected, read_error, removed_at, removing, size_mb, skipped_message_at, used_mb)',
      'notification_preferences INSERT (email, in_app, kind, user_id)',
      'notification_preferences SELECT (email, in_app, kind, user_id)',
      'notification_preferences UPDATE (email, in_app)',
      'notifications UPDATE (read_at)',
      // Reminder scenarios (13/12/2026): read by the team, written by the Director or the administrative delegation (policies).
      'reminder_scenarios INSERT (audience, created_by, name, on_behalf_of_id, steps, updated_by)',
      'reminder_scenarios SELECT (audience, code, created_at, created_by, hidden, id, name, on_behalf_of_id, steps, updated_at, updated_by, version)',
      'reminder_scenarios UPDATE (audience, hidden, name, on_behalf_of_id, steps, updated_at, updated_by, version)',
      'retention_runs SELECT (id, kind, ran_at, removed)',
      // Scheduled reports (lot U): set by the Director and the manager, read by their recipients (policies).
      // Service accounts of n8n (lot X): read in Paramètres techniques, never the digest of the token; written by their functions.
      'service_accounts SELECT (created_at, created_by, id, last_used_at, name, renewed_at, revoked_at, revoked_by, scopes)',
      // API keys (26/12/2026): everything but the digest, for the Director and the Developer (policy).
      'api_keys SELECT (created_at, created_by, expires_at, id, last_used_at, name, revoked_at, revoked_by)',
      'scheduled_reports INSERT (active, frequency, recipients, template_id, title)',
      'scheduled_reports SELECT (active, created_at, created_by, frequency, id, last_run_on, recipients, template_id, title, updated_at)',
      'scheduled_reports UPDATE (active, frequency, recipients, template_id, title, updated_at)',
      // Templates of the reports (17/12/2026): read and added by whoever reads the reports, changed by their author, the
      // Director or the manager (policies); the sentence for the assistant, one's own, until the worker reads it.
      'report_templates DELETE (*)',
      'report_templates INSERT (name, period, sections, sheets)',
      'report_templates SELECT (created_at, created_by, id, name, period, sections, sheets, updated_at, updated_by)',
      'report_templates UPDATE (name, period, sections, sheets)',
      'report_template_asks DELETE (*)',
      'report_template_asks INSERT (request)',
      'report_template_asks SELECT (asked_by, created_at, id)',
      // What was noted for the draft of a request to the creditor (22/12/2026), one's own, until the worker reads it.
      'creditor_request_asks DELETE (*)',
      'creditor_request_asks INSERT (case_id, creditor_id, note, topic)',
      'creditor_request_asks SELECT (asked_by, case_id, created_at, id)',
      // The message whose subject was asked (22/12/2026), likewise.
      'email_subject_asks DELETE (*)',
      'email_subject_asks INSERT (case_id, creditor_id, text)',
      'email_subject_asks SELECT (asked_by, case_id, created_at, id)',
      // Who asked a summary of the conversation for a note (29/12/2026), likewise.
      'case_note_asks DELETE (*)',
      'case_note_asks INSERT (case_id, creditor_id)',
      'case_note_asks SELECT (asked_by, case_id, created_at, id)',
      'sealed_letters SELECT (case_id, created_at, creditor_id, document_id, id)',
      // The proof of a signature (question 449), never the digest of a code.
      'plan_signatures SELECT (case_id, code_channel, code_destination_masked, consent_text, consent_version, creditor_id, document_id, document_sha256, id, ip, plan_id, seal, signed_at, signed_document_id, signer_name, signer_phone, user_agent)',
      'support_tickets SELECT (created_at, id, message, number, status, subject, user_id)',
      'users SELECT (absent_from, absent_until, anonymized_at, auto_reply, created_at, creditor_id, daily_summary, density, disabled_at, email, extension, first_name, id, invited_at, last_name, last_seen_at, login, menu_closed_groups, menu_collapsed, password_changed_at, quiet_hours, role, status, substitute_id, theme, two_factor_required)',
      // One's own line: never the role, the address, the status nor the credentials.
      'users UPDATE (absent_from, absent_until, auto_reply, daily_summary, density, menu_closed_groups, menu_collapsed, quiet_hours, substitute_id, theme)',
      'vault_secrets SELECT (created_at, decided_by, id, kind, last_used_at, name, requested_by, rotated_at, rotation, status, test_asked_at, test_outcome)',
      'setting_versions SELECT (changed_at, changed_by, id, key, on_behalf_of_id)',
      'settings SELECT (key, on_behalf_of_id, updated_at, updated_by, value, version)',
      // Signed mandate agreement (question 198): put by the Director and the manager (policies), never changed.
      'creditor_agreements INSERT (creditor_id, scan_status, sha256, size_bytes, storage_key, uploaded_by)',
      'creditor_agreements SELECT (created_at, creditor_id, id, scan_status, scanned_at, sha256, size_bytes, storage_key, uploaded_by)',
      // The image of the signature of a Director (question 308): put and withdrawn by that Director (policies), never its key.
      'director_signatures INSERT (director_id, kind, scan_status, sha256, size_bytes, storage_key)',
      'director_signatures SELECT (created_at, director_id, id, kind, scan_status, scanned_at, size_bytes, withdrawn_at)',
      'director_signatures UPDATE (withdrawn_at)',
      // Campaigns of calls (question 242): read by whoever calls, created and archived by whoever calls (policies, question 427).
      'call_campaigns INSERT (creditor_id, min_amount_cents, min_days_late, name)',
      'call_campaigns SELECT (archived_at, created_at, created_by, creditor_id, id, min_amount_cents, min_days_late, name, on_behalf_of_id)',
      'call_campaigns UPDATE (archived_at)',
      'creditor_bank_accounts INSERT (bic, confirmed_at, confirmed_by, confirmed_with, created_by, creditor_id, holder, iban_cipher, iban_masked, id, on_behalf_of_id)',
      'creditor_bank_accounts SELECT (bic, confirmed_at, confirmed_by, confirmed_with, created_by, creditor_id, holder, iban_masked, id, on_behalf_of_id, valid_from, valid_until)',
      'creditor_bank_accounts UPDATE (confirmed_at, confirmed_by, confirmed_with, valid_until)',
      'creditor_contacts DELETE (*)',
      'creditor_contacts INSERT (created_at, creditor_id, email, id, is_main, name, phone, title)',
      'creditor_contacts SELECT (created_at, creditor_id, email, id, is_main, name, phone, title)',
      // « Demandes » (07/12/2026): read only; asked, withdrawn and answered by the functions of the definer.
      'creditor_request_attachments SELECT (case_id, creditor_id, document_id, id, request_id)',
      'creditor_requests SELECT (answer, answered_at, answered_by, author_id, cancelled_at, cancelled_by, case_id, channel, created_at, creditor_id, id, state, text, topic)',
      'creditors INSERT (address, city, created_at, id, legal_name, manager_id, name, portal_enabled, postal_code, sector, siren, siret, status, updated_at, updated_by, vat_number, version)',
      'creditors SELECT (address, city, created_at, id, legal_name, manager_id, name, portal_enabled, postal_code, sector, siren, siret, status, updated_at, updated_by, vat_number, version)',
      'creditors UPDATE (address, city, legal_name, manager_id, name, portal_enabled, postal_code, sector, siren, siret, updated_at, updated_by, vat_number, version)',
      'mandates INSERT (amends_id, amicable_rate_bp, contract_rate_bp, created_at, created_by, creditor_id, defer_small_remittances, discount_max_bp, ends_on, fixed_indemnity, id, interest_mode, litigation_needs_consent, litigation_rate_bp, opening_fee_cents, plan_months_without_consent, reporting_day, scenario, scenario_id, starts_on)',
      'mandates SELECT (amends_id, amicable_rate_bp, contract_rate_bp, created_at, created_by, creditor_id, defer_small_remittances, discount_max_bp, ends_on, fixed_indemnity, id, interest_mode, litigation_needs_consent, litigation_rate_bp, opening_fee_cents, plan_months_without_consent, reporting_day, scenario, scenario_id, starts_on)',
      'mandates UPDATE (ends_on)',
      // « Commentaires » (17/12/2026): written in one's own name, changed and deleted (marked) by their author (policies).
      'case_comments INSERT (case_id, creditor_id, invoice_id, text)',
      'case_comments SELECT (author_id, case_id, created_at, creditor_id, deleted_at, edited_at, id, invoice_id, on_behalf_of_id, text)',
      'case_comments UPDATE (deleted_at, edited_at, text)',
      // « Dossier remis au créancier » (question 485): asked with the comments chosen, never changed by the team.
      'creditor_files INSERT (case_id, comment_ids, comments_digest, creditor_id)',
      'creditor_files SELECT (case_id, comment_ids, comments_digest, created_at, creditor_id, document_id, failure, id, on_behalf_of_id, requested_by, status)',
      'case_contact_events SELECT (actor_id, actor_label, case_id, contact_id, creditor_id, id, occurred_at, what)',
      'case_contacts INSERT (case_id, created_at, created_by, creditor_id, id, is_primary, kind, label, source, status, value, value_normalized)',
      'case_contacts SELECT (case_id, created_at, created_by, creditor_id, email_check, email_check_score, email_checked_at, id, invalidated_at, is_primary, kind, label, replaced_by_id, source, status, value, value_normalized)',
      // What Hunter.io said of each month (13/12/2026): a number, read by the team.
      'email_check_months SELECT (exhausted_at, month, used)',
      // What MySendingBox asks for a letter (29/12/2026): two amounts, read by the team.
      'letter_prices SELECT (channel, price_cents, read_at)',
      'case_contacts UPDATE (invalidated_at, is_primary, replaced_by_id, status)',
      'case_invoices INSERT (case_id, claimed_cents, created_at, created_by, creditor_id, due_on, external_ref, id, issued_on, number, principal_cents, principal_paid_cents, state)',
      'case_invoices SELECT (case_id, claimed_cents, created_at, created_by, creditor_id, due_on, external_ref, id, issued_on, number, principal_cents, principal_paid_cents, reference, state, waived_cents)',
      'case_invoices UPDATE (state)',
      'cases INSERT (contact_name, contact_title, created_at, created_by, creditor_id, debtor_address, debtor_city, debtor_id, debtor_postal_code, debtor_siret, external_reference, id, mandate_id, officer_id, opened_on, reference, scenario, scenario_id, status, version)',
      'cases SELECT (address_check_sending, address_check_since, anonymized_at, closed_on, contact_name, contact_title, created_at, created_by, creditor_id, debtor_address, debtor_city, debtor_id, debtor_postal_code, debtor_siret, deposited_name, external_reference, first_letter_on, first_letter_reference, formal_notice_on, id, mandate_id, officer_id, opened_on, purge_after, reference, scenario, scenario_id, status, version)',
      'notifications SELECT (action, actor_id, case_count, case_id, created_at, creditor_id, id, kind, plan_decision, plan_id, read_at, sending_id, target_id, ticket_id, user_id)',
      // Documents: received in one's own name, never scanned nor filed by hand.
      'documents INSERT (author_id, case_id, category, contains_access_code, creditor_id, id, invoice_id, kind, original_name, scan_status, sha256, size_bytes, source, storage_key, title, visible_to_debtor)',
      'documents SELECT (author_id, case_id, category, contains_access_code, created_at, creditor_id, filed_at, filed_by, id, invoice_id, kind, original_name, purged_at, retention_class, scan_status, scanned_at, sha256, shared_by, shared_with_creditor_at, size_bytes, source, storage_key, title, trashed_at, trashed_by, uploaded_by_creditor, uploaded_by_debtor, visible_to_debtor)',
      'documents UPDATE (category, title)',
      // Letters sent through MySendingBox outside the application (13/12/2026): read by an import in one's own name, ignored or
      // taken back by hand; matched by app.match_letter_import only.
      'letter_imports INSERT (delivered_at, postage, provider_ref, recipient_city, recipient_company, recipient_line, recipient_name, recipient_postal_code, sent_at, simulated, tracking_number)',
      'letter_imports SELECT (automatic, case_id, created_at, creditor_id, delivered_at, expires_on, id, imported_by, matched_at, matched_by, postage, provider_ref, recipient_city, recipient_company, recipient_line, recipient_name, recipient_postal_code, sending_id, sent_at, simulated, status, tracking_number)',
      'letter_imports UPDATE (status)',
      'letter_import_runs INSERT (since)',
      'letter_import_runs SELECT (added_count, asked_at, asked_by, earlier_count, failure, finished_at, id, matched_count, read_count, since, status)',
      'letter_import_runs UPDATE (added_count, earlier_count, failure, finished_at, matched_count, read_count, status)',
      // The e-mails of the account of Resend (30/12/2026): read with their case, written by app.add_email_import only.
      'email_imports SELECT (case_id, id, imported_by, sent_at, simulated, state, subject)',
      'email_import_runs INSERT (since)',
      'email_import_runs SELECT (added_count, asked_at, asked_by, failure, finished_at, id, known_count, read_count, several_count, since, status)',
      'email_import_runs UPDATE (added_count, failure, finished_at, known_count, read_count, several_count, status)',
      'claim_deposits SELECT (address, by_staff, created_at, creditor_id, debtor_name, decided_at, decided_by, deposited_by, email, files, id, invoice_count, invoices, on_behalf_of_id, opened_case, other_emails, other_phones, phone, reason, siret, status, total_cents)',
      // The Director's own imports (30/11/2026): read, kept until confirmed, then emptied.
      'claim_imports INSERT (by_staff, claims, creditor_id, errors, headers, id, lines, pending_rows, status, total_cents, uploaded_by, valid)',
      'claim_imports SELECT (by_staff, claims, confirmed_at, created_at, created_count, creditor_id, errors, expires_at, headers, id, lines, pending_rows, status, total_cents, uploaded_by, valid)',
      'claim_imports UPDATE (claims, confirmed_at, created_count, errors, headers, lines, pending_rows, status, total_cents, valid)',
      // The journal of the assistant: read with the case; the decision said by whoever acts on it.
      'ai_import_columns SELECT (asked_by, created_at, decision, id, import_id, outcome, output)',
      'ai_import_columns UPDATE (decision)',
      'ai_suggestions SELECT (ask_id, call_id, case_id, created_at, creditor_id, decision, events, exchange_id, feature, id, model, outcome, output, prompt_version)',
      'ai_suggestions UPDATE (decision)',
      // The comments of the reports (06/12/2026): one's own, applied, ignored or undone.
      'ai_report_comments SELECT (ask_id, asked_by, created_at, creditor_id, decided_at, decided_by, decision, id, outcome, output, period, report_id)',
      'ai_report_comments UPDATE (decision)',
      // The written report to a creditor (question 313): written and sent by the Director (policies), set by PostgreSQL once sent.
      'creditor_reports INSERT (actions, attention, creditor_id, month, recommendations, synthesis)',
      'creditor_reports SELECT (actions, attention, created_at, creditor_id, id, month, recommendations, sent_at, sent_by, sent_for, status, synthesis, updated_at, updated_by, version)',
      'creditor_reports UPDATE (actions, attention, recommendations, status, synthesis)',
      // Reminders planned in the agenda: those of the cases one reads; planned and changed on those one acts on.
      'planned_reminders DELETE (*)',
      'planned_reminders INSERT (case_id, creditor_id, due_on, due_time, kind, title, warning)',
      'planned_reminders SELECT (case_id, created_at, created_by, creditor_id, done_at, due_on, due_time, id, kind, title, warning)',
      'planned_reminders UPDATE (done_at, due_on, due_time, kind, title, warning)',
      // The calls (lot T): read with the case, placed and qualified by whoever acts on it, their own only.
      'calls INSERT (case_id, creditor_id, direction, ended_at, recording_announced)',
      'calls SELECT (answered_at, case_id, created_at, creditor_id, direction, ended_at, extension, id, interlocutor, notes, on_behalf_of_id, outcome, phone, plan_months, promise_cents, promise_method, promise_on, qualified_at, recall, recall_reminder_id, recording_announced, seen_at, started_at, summary_asked_at, taken_by, tcx_code)',
      'calls UPDATE (ended_at, interlocutor, notes, outcome, plan_months, promise_cents, promise_method, promise_on, qualified_at, recall, recall_reminder_id, recording_announced, summary_asked_at, tcx_code)',
      // The recordings of the calls (question 245): read with the case, written by the worker alone.
      'call_recordings SELECT (archive_path, call_id, case_id, created_at, creditor_id, expires_on, id, seconds, size_bytes, storage_key)',
      'call_transcripts SELECT (call_id, case_id, created_at, creditor_id, expires_on, id)',
      // What leaves for a debtor (lot Q): started by whoever acts on the case; only the worker says what left. Neither the text typed nor the reference of the provider is read back.
      'sendings INSERT (cap_override_reason, case_id, channel, contact_id, creditor_id, document_id, level, template)',
      'sendings SELECT (acknowledgment_id, cap_override_reason, case_id, channel, complained_at, confirmed_at, contact_id, created_at, created_by, creditor_id, delivered_at, document_id, failure, filing_proof_id, id, level, on_behalf_of_id, presented_at, sent_at, simulated, status, template, tracking_number, undelivered_at, undelivered_reason)',
      // Litigation: read with the cases; opened and followed on those one acts on, the dates and the author set by PostgreSQL.
      'litigation_files INSERT (case_id, consent, creditor_id, stage, version)',
      'litigation_files SELECT (case_id, consent, consent_noted_at, consent_noted_by, court, created_at, created_by, creditor_id, id, on_behalf_of_id, partner_name, stage, stage_since, title_on, version)',
      'litigation_files UPDATE (consent, court, partner_name, stage, version)',
      // What each one marked done on their dashboard: their own lines only.
      'task_marks DELETE (*)',
      'task_marks INSERT (key, user_id)',
      'task_marks SELECT (done_at, key, user_id)',
      // Their own vault (24/12/2026): their own lines only, whatever the role.
      'personal_vault_entries DELETE (*)',
      'personal_vault_entries INSERT (details_cipher, id, secret_cipher, user_id)',
      'personal_vault_entries SELECT (id, updated_at, user_id)',
      'personal_vault_entries UPDATE (details_cipher, secret_cipher, updated_at)',
      // Its own PDF previews of a template, asked as pending, removed when asking again.
      'billing_pdfs DELETE (*)',
      'billing_pdfs INSERT (commercial_id, document_id, requested_by)',
      'billing_pdfs SELECT (commercial_id, created_at, document_id, failure, id, pdf, requested_by, status)',
      'statement_pdfs DELETE (*)',
      'statement_pdfs INSERT (creditor_id, period_from, period_to, remittance_id, requested_by)',
      'statement_pdfs SELECT (created_at, creditor_id, failure, id, pdf, period_from, period_to, remittance_id, requested_by, status)',
      // Its PDF of the reports (question 272), as pending; read once, removed when asking again.
      'report_pdfs DELETE (*)',
      'report_pdfs INSERT (creditor_id, period, requested_by, template_id)',
      'report_pdfs SELECT (created_at, creditor_id, failure, id, pdf, period, requested_by, status, template_id)',
      'template_previews DELETE (*)',
      'template_previews INSERT (requested_by, sample, template_code)',
      'template_previews SELECT (created_at, failure, id, pdf, requested_by, sample, status, template_code)',
      // Links of the letters and messages without a code: the manager reads the latter.
      'debtor_links SELECT (case_id, channel, created_at, creditor_id, debtor_id, expires_at, id, revoked_at, uses)',
      'limited_messages SELECT (claimed_reference, created_at, id, read_at, sender_email, sender_name, text)',
      'limited_messages UPDATE (read_at)',
      // Messages of the space of the debtor: read; written by their functions.
      'portal_message_attachments SELECT (case_id, creditor_id, document_id, id, message_id)',
      'portal_messages SELECT (author_id, case_id, created_at, creditor_id, id, read_by_debtor_at, read_by_staff_at, request_data, request_kind, side, text)',
      // Templates: every version read, and those added by the firm; written by their functions.
      'custom_templates SELECT (code, created_at, created_by, id, kind, name, on_behalf_of_id, removed_at, removed_by)',
      'hidden_templates SELECT (code, hidden_at, hidden_by, on_behalf_of_id)',
      'template_versions SELECT (accepted, checks, conversion, created_at, file_name, format, has_warnings, id, imported_by, legacy_source, number, on_behalf_of_id, published_at, review_reason, reviewed_by, source, state, submitted_by, template_code, updated_at)',
      // Money: read only; written by the functions of the money.
      'installments SELECT (amount_cents, case_id, creditor_id, due_on, id, number, plan_id)',
      'interest_rates SELECT (entered_by, id, kind, on_behalf_of_id, rate_bp, updated_at, valid_from)',
      'payment_allocations SELECT (amount_cents, case_id, component, created_at, creditor_id, id, invoice_id, payment_id, reverses_id)',
      'payment_plans SELECT (accepted_at, cancel_reason, cancelled_by, case_id, created_at, creditor_id, defaulted_at, document_id, ended_at, first_due_on, id, method, months, on_behalf_of_id, owned_by_director, proposed_at, replaces_id, requested_by, status, threshold_months, total_cents, version)',
      'payments SELECT (amount_cents, bank, bounce_reason, bounced_at, case_id, cheque_number, collected_by, created_at, creditor_id, deposited_on, id, label, method, on_behalf_of_id, received_on, recorded_by, settled_at, status, version)',
      'plan_approvals SELECT (case_id, creditor_id, decided_at, decided_by, decision, id, on_behalf_of_id, plan_id, reason, step)',
      'receipts SELECT (case_id, creditor_id, document_id, id, issued_at, number, payment_id)',
      'conversations SELECT (archived_at, case_id, category, counterpart, counterpart_name, created_at, creditor_id, id, kind, last_message_at, mailbox_id, read_at, recategorized, subject, unread)',
      'conversations UPDATE (archived_at, category, read_at, recategorized, unread)',
      'email_drafts DELETE (*)',
      'email_drafts INSERT (case_id, creditor_id, id, subject, text, to_address)',
      'email_drafts SELECT (author_id, case_id, creditor_id, id, subject, text, to_address, updated_at)',
      'email_drafts UPDATE (case_id, creditor_id, subject, text, to_address, updated_at)',
      'exchanges SELECT (attachment_name, author_id, cap_override_reason, case_id, channel, conversation_id, counterpart, creditor_id, delivered_at, direction, error_code, id, mailbox_id, occurred_at, on_behalf_of_id, state, subject, text)',
      'message_templates SELECT (audience, id, name, position, subject, text, use)',
      // Who answered STOP (lot R, SMS).
      'phone_opt_outs SELECT (lifted_at, phone, stopped_at)',
      // Watch of the BODACC: the notices of the debtors one reads, and what each case knows of them; lifted by its function.
      'case_insolvencies SELECT (case_id, created_at, creditor_id, lift_reason, lifted_at, lifted_by, notice_id)',
      'insolvency_notices SELECT (administrator, bodacc_id, court, family, id, judged_on, kind, nature, published_on, recorded_at, siren, url)',
      'installment_notices SELECT (case_id, created_at, creditor_id, id, installment_id, kind, plan_id, sending_id)',
      // The BODACC of each company debtor and its score (17/12/2026), read by whoever reads a case of the debtor.
      'debtor_announcements SELECT (accounts_closed_on, administrator, bodacc_id, changes, court, debtor_id, family, id, kind, nature, published_on, recorded_at, registered_on, seller, summary, url)',
      // What the register of companies says of the debtors and the creditors (19/12/2026).
      'company_records SELECT (active, activity, ceased_on, checked_at, city, created_on, found, legal_category, managers, name, postal_code, siren, siret, size, street, workforce)',
      // What Société Contacts publishes for a company (22/12/2026).
      'company_contacts SELECT (checked_at, emails, phones, siren)',
      // Its search by SIRET, asked by a click.
      'company_contact_searches SELECT (asked_at, emails, failure, outcome, phones, siret)',
      'debtor_bodacc SELECT (announcements, checked_at, debtor_id, factors, level, score, siren)',
    ],
    legarec_worker: [
      // The code of a signature, drawn when it leaves (question 449); the signed PDF, written once.
      'plan_signature_codes SELECT (case_id, channel, closed_at, code_hmac, contact_id, creditor_id, expires_at, id, plan_id, sent_at, used_at)',
      'plan_signature_codes UPDATE (code_hmac, sent_at)',
      'plan_signatures SELECT (case_id, code_channel, code_destination_masked, consent_text, consent_version, creditor_id, document_id, document_sha256, id, ip, plan_id, seal, signed_at, signed_document_id, signer_name, signer_phone, user_agent)',
      'plan_signatures UPDATE (signed_document_id)',
      // The links leave with the e-mails that it sends, and are kept nowhere.
      'auth_tokens INSERT (expires_at, purpose, token_hash, user_id)',
      'auth_tokens SELECT (id, purpose, used_at, user_id)',
      'auth_tokens UPDATE (used_at)',
      CASE_EVENTS,
      // The first letter opens the reminders and the portal of the debtor: only the worker that sent it records it.
      'cases UPDATE (address_check_sending, address_check_since, closed_on, external_reference, first_letter_on, first_letter_reference, formal_notice_on, status, version)',
      DEBTORS,
      'delegations SELECT (delegate_role, granted_at, granted_by, id, kind, withdrawn_at, withdrawn_by)',
      'outbox SELECT (acting_for, actor_id, actor_kind, claimed_at, created_at, done_at, failed_at, failure, id, name, payload, published_at, queue, run_at, started_at)',
      'outbox UPDATE (claimed_at, done_at, failed_at, failure, published_at, started_at)',
      // The mailboxes at OVH: what was asked, done there, and the password opened for SMTP and IMAP.
      'mailbox_auto_replies DELETE (*)',
      'mailbox_auto_replies SELECT (mailbox_id, ovh_state, removing, text, until)',
      'mailbox_auto_replies UPDATE (ovh_state)',
      'mailbox_redirections DELETE (*)',
      'mailbox_redirections SELECT (id, mailbox_id, ovh_id, ovh_state, removing, target)',
      'mailbox_redirections UPDATE (ovh_id, ovh_state)',
      'sealed_letters INSERT (case_id, creditor_id, document_id, id, pdf_cipher)',
      'second_factors SELECT (confirmed_at, id, kind, user_id)',
      'support_tickets SELECT (created_at, id, message, number, subject, user_id)',
      'user_sessions SELECT (created_at, device_label, id, ip, user_id)',
      'webhook_events SELECT (id, kind, occurred_at, processed_at, provider, provider_event_id, provider_ref, received_at, sending_id, status)',
      'webhook_events UPDATE (processed_at, status)',
      'settings SELECT (key, value)',
      // The answers posted by SMS Partner, filed then removed by the worker (07/12/2026).
      // The messages of the form of the public site, removed once sent (26/12/2026).
      'contact_messages DELETE (*)',
      'contact_messages SELECT (amount_cents, claim_age, company, debtor_kind, email, id, message, name, phone, profile, reason, received_at, reference)',
      'sms_inbox DELETE (*)',
      'sms_inbox SELECT (body, id, received_at, sender, stop)',
      'creditor_agreements SELECT (creditor_id, id, scan_status, scanned_at, storage_key)',
      'creditor_agreements UPDATE (scan_status, scanned_at)',
      'director_signatures SELECT (created_at, director_id, id, kind, scan_status, scanned_at, storage_key, withdrawn_at)',
      'director_signatures UPDATE (scan_status, scanned_at, withdrawn_at)',
      'creditor_contacts SELECT (creditor_id, email, id, is_main, name, phone, title)',
      'creditors SELECT (address, city, created_at, id, legal_name, name, portal_enabled, postal_code, siren, status)',
      'mandates SELECT (amends_id, amicable_rate_bp, contract_rate_bp, created_at, created_by, creditor_id, defer_small_remittances, discount_max_bp, ends_on, fixed_indemnity, id, interest_mode, litigation_needs_consent, litigation_rate_bp, opening_fee_cents, plan_months_without_consent, reporting_day, scenario, scenario_id, starts_on)',
      'case_invoices SELECT (case_id, claimed_cents, created_at, creditor_id, due_on, external_ref, id, issued_on, number, principal_cents, principal_paid_cents, reference, state, waived_cents)',
      'cases SELECT (address_check_sending, address_check_since, address_checked_at, anonymized_at, closed_on, contact_name, contact_title, created_at, created_by, creditor_id, debtor_address, debtor_city, debtor_id, debtor_postal_code, debtor_siret, deposited_name, external_reference, first_letter_on, first_letter_reference, formal_notice_on, id, mandate_id, officer_id, opened_on, purge_after, reference, scenario, scenario_id, status, version)',
      'debtor_access_codes SELECT (code_cipher, debtor_id)',
      'debtor_access_codes UPDATE (code_cipher)',
      'interest_rates SELECT (kind, rate_bp, valid_from)',
      'installments SELECT (amount_cents, case_id, creditor_id, due_on, id, number, plan_id)',
      'payment_allocations SELECT (amount_cents, case_id, component, creditor_id, id, invoice_id, payment_id, reverses_id)',
      'payment_plans SELECT (accepted_at, case_id, created_at, creditor_id, defaulted_at, document_id, ended_at, first_due_on, id, method, months, proposed_at, replaces_id, status, total_cents, version)',
      'payment_plans UPDATE (document_id, document_sha256)',
      'payments SELECT (amount_cents, bounced_at, case_id, collected_by, creditor_id, deposited_on, id, method, received_on, settled_at, status)',
      'plan_approvals SELECT (case_id, creditor_id, decided_at, decision, id, plan_id, step)',
      // The verdict of ClamAV, and the documents it generates.
      'documents INSERT (case_id, category, contains_access_code, creditor_id, id, kind, original_name, scan_status, scanned_at, sha256, size_bytes, source, storage_key, title, visible_to_debtor)',
      'documents SELECT (author_id, case_id, category, contains_access_code, created_at, creditor_id, id, kind, original_name, purged_at, retention_class, scan_status, scanned_at, sha256, shared_with_creditor_at, size_bytes, source, storage_key, title, uploaded_by_creditor, uploaded_by_debtor, visible_to_debtor)',
      'documents UPDATE (scan_status, scanned_at)',
      'portal_message_attachments SELECT (case_id, creditor_id, document_id, id, message_id)',
      'portal_messages SELECT (author_id, case_id, created_at, creditor_id, id, read_by_debtor_at, read_by_staff_at, request_data, request_kind, side, text)',
      // The templates in force, for the letters.
      // Writes the PDF preview of a template, or why there is none.
      'billing_pdfs SELECT (commercial_id, document_id, id, requested_by, status)',
      'billing_pdfs UPDATE (failure, pdf, status)',
      'creditor_files SELECT (case_id, id, status)',
      'creditor_files UPDATE (document_id, failure, status)',
      'statement_pdfs SELECT (creditor_id, id, period_from, period_to, remittance_id, requested_by, status)',
      'statement_pdfs UPDATE (failure, pdf, status)',
      // The RIB of the payment space, written again when its values change (question 273).
      'firm_ribs DELETE (*)',
      'firm_ribs INSERT (pdf, values_sha256)',
      'firm_ribs SELECT (values_sha256)',
      'frozen_billing_pdfs SELECT (billing_document_id, commercial_document_id, id, sha256, size, storage_key)',
      'report_pdfs SELECT (creditor_id, id, period, requested_by, status, template_id)',
      'report_template_asks DELETE (*)',
      'report_template_asks SELECT (asked_by, created_at, id, request)',
      'creditor_request_asks DELETE (*)',
      'creditor_request_asks SELECT (asked_by, case_id, created_at, id, note, topic)',
      'email_subject_asks DELETE (*)',
      'email_subject_asks SELECT (asked_by, case_id, created_at, id, text)',
      'case_note_asks DELETE (*)',
      'case_note_asks SELECT (asked_by, case_id, created_at, id)',
      'report_pdfs UPDATE (failure, pdf, status)',
      'template_previews SELECT (id, requested_by, sample, status, template_code)',
      'template_previews UPDATE (failure, pdf, status)',
      'template_versions SELECT (conversion, format, id, legacy_source, number, source, state, template_code)',
      // The suggestions of the assistant it writes, and what the month has cost.
      'ai_import_columns INSERT (asked_by, cost_micro, decision, import_id, input_summary, input_tokens, model, outcome, output, output_tokens, prompt_version)',
      'ai_import_columns SELECT (created_at, decision, id, import_id, outcome)',
      'ai_suggestions INSERT (ask_id, asked_by, call_id, case_id, cost_micro, creditor_id, decision, events, exchange_id, feature, input_summary, input_tokens, model, outcome, output, output_tokens, prompt_version)',
      'ai_suggestions SELECT (ask_id, call_id, case_id, cost_micro, created_at, creditor_id, decision, events, exchange_id, feature, id, outcome)',
      'ai_report_comments INSERT (ask_id, asked_by, cost_micro, creditor_id, decision, input_summary, input_tokens, model, outcome, output, output_tokens, period, prompt_version, report_id)',
      'ai_report_comments SELECT (ask_id, created_at, creditor_id, decision, id, outcome, period, report_id)',
      // A written report once sent (question 313), for the monthly report of the creditor.
      'creditor_reports SELECT (actions, attention, creditor_id, id, month, recommendations, sent_at, status, synthesis)',
      // The reminders it will send (lot Q).
      'planned_reminders SELECT (case_id, creditor_id, done_at, due_on, due_time, id, kind, title)',
      // What 3CX is told of a call: never its sheet.
      'calls SELECT (case_id, creditor_id, direction, ended_at, id, outcome, promise_on, qualified_at, taken_by, tcx_call_id, tcx_code)',
      // The recording of a call copied from 3CX, once (question 245).
      'call_recordings INSERT (archive_path, call_id, case_id, creditor_id, id, seconds, size_bytes, storage_key)',
      'call_recordings SELECT (call_id, id, size_bytes)',
      'call_transcripts INSERT (call_id, case_id, creditor_id, id, text_cipher)',
      'call_transcripts SELECT (call_id, id)',
      // What it sends, and what happened to it.
      'sendings SELECT (acknowledgment_id, case_id, channel, complained_at, confirmed_at, contact_id, created_at, created_by, creditor_id, delivered_at, document_id, failure, filing_proof_id, id, level, presented_at, provider_ref, sent_at, simulated, status, template, tracking_number, undelivered_at, undelivered_reason)',
      'sendings UPDATE (acknowledgment_id, complained_at, confirmed_at, delivered_at, document_id, failure, filing_proof_id, presented_at, provider_ref, sent_at, simulated, status, tracking_number, undelivered_at, undelivered_reason)',
      // The links of the letters it sends (lot Q).
      'debtor_links INSERT (case_id, channel, creditor_id, debtor_id, expires_at, token_hash)',
      'debtor_links SELECT (case_id, channel, creditor_id, debtor_id, expires_at, id, revoked_at, uses)',
      // The PDF of a receipt (lot N).
      'receipts SELECT (case_id, creditor_id, document_id, id, issued_at, number, payment_id)',
      'receipts UPDATE (document_id)',
      'case_contacts SELECT (case_id, created_at, creditor_id, email_check, email_check_score, email_checked_at, id, invalidated_at, is_primary, kind, label, status, value, value_normalized)',
      // What Hunter.io said of an address (13/12/2026): written by the worker alone, with the verifications of the month.
      'case_contacts UPDATE (email_check, email_check_score, email_checked_at)',
      'email_check_months INSERT (exhausted_at, month, used)',
      'email_check_months SELECT (exhausted_at, month, used)',
      'email_check_months UPDATE (exhausted_at, used)',
      // What MySendingBox asks for a letter (29/12/2026).
      'letter_prices INSERT (channel, price_cents, read_at)',
      'letter_prices SELECT (channel, price_cents, read_at)',
      'letter_prices UPDATE (price_cents, read_at)',
      'conversations INSERT (case_id, category, counterpart, counterpart_name, creditor_id, id, kind, last_message_at, mailbox_id, subject, unread)',
      'conversations SELECT (archived_at, case_id, category, counterpart, counterpart_name, creditor_id, id, kind, last_message_at, mailbox_id, read_at, subject, unread)',
      'conversations UPDATE (archived_at, last_message_at, unread)',
      'exchanges INSERT (attachment_name, case_id, channel, conversation_id, counterpart, creditor_id, direction, id, imap_uid, in_reply_to, mailbox_id, message_id, occurred_at, state, subject, text)',
      'exchanges SELECT (attachment_name, author_id, billing_document_id, case_id, channel, conversation_id, counterpart, creditor_id, delivered_at, direction, id, in_reply_to, mailbox_id, message_id, occurred_at, state, subject, text, with_statement)',
      'exchanges UPDATE (delivered_at, error_code, message_id, state)',
      'phone_opt_outs INSERT (phone, stopped_at)',
      'phone_opt_outs SELECT (lifted_at, phone, stopped_at)',
      'phone_opt_outs UPDATE (lifted_at, lifted_by, stopped_at)',
      'mailboxes SELECT (address, holder_id, id, imap_last_uid, imap_uidvalidity, kind, ovh_error, ovh_state, password_changed_at, password_cipher, protected, read_error, removed_at, removing, size_mb, skipped_message_at)',
      'mailboxes UPDATE (imap_last_uid, imap_uidvalidity, last_synced_at, ovh_error, ovh_state, password_cipher, read_error, skipped_message_at, used_mb)',
      'users SELECT (creditor_id, email, extension, first_name, id, invited_by, last_name, role, status, two_factor_required)',
      // Watch of the BODACC: the notices kept and the days read; what a case knows of them, told by its function.
      'case_insolvencies SELECT (case_id, creditor_id, lifted_at, notice_id)',
      // The notice of a request the application asked when a letter came back (question 340).
      'creditor_requests SELECT (author_id, case_id, creditor_id, id, state)',
      'insolvency_notices INSERT (administrator, bodacc_id, court, family, judged_on, kind, nature, published_on, siren, url)',
      'insolvency_notices SELECT (administrator, bodacc_id, court, family, id, judged_on, kind, nature, published_on, recorded_at, siren, url)',
      'installment_notices SELECT (case_id, created_at, creditor_id, id, installment_id, kind, plan_id, sending_id)',
      'insolvency_reads INSERT (day, matched, notices)',
      // The BODACC of each company debtor (17/12/2026): its announcements replaced at each reading, its score.
      'debtor_announcements DELETE (*)',
      'debtor_announcements INSERT (accounts_closed_on, administrator, bodacc_id, changes, court, debtor_id, family, kind, nature, published_on, registered_on, seller, summary, url)',
      'debtor_announcements SELECT (accounts_closed_on, administrator, bodacc_id, changes, court, debtor_id, family, id, kind, nature, published_on, recorded_at, registered_on, seller, summary, url)',
      // The register of companies, kept by the worker (19/12/2026).
      'company_contact_searches DELETE (*)',
      'company_contact_searches INSERT (asked_at, emails, failure, outcome, phones, request, siret)',
      'company_contact_searches SELECT (asked_at, emails, failure, outcome, phones, request, siret)',
      'company_contact_searches UPDATE (asked_at, emails, failure, outcome, phones, request)',
      'company_contacts DELETE (*)',
      'company_contacts INSERT (checked_at, emails, phones, siren)',
      'company_contacts SELECT (checked_at, emails, phones, siren)',
      'company_contacts UPDATE (checked_at, emails, phones)',
      'company_records DELETE (*)',
      'company_records INSERT (active, activity, ceased_on, checked_at, city, created_on, found, legal_category, managers, name, postal_code, siren, siret, size, street, workforce)',
      'company_records SELECT (active, activity, ceased_on, checked_at, city, created_on, found, legal_category, managers, name, postal_code, siren, siret, size, street, workforce)',
      'company_records UPDATE (active, activity, ceased_on, checked_at, city, created_on, found, legal_category, managers, name, postal_code, siret, size, street, workforce)',
      'debtor_bodacc INSERT (announcements, checked_at, debtor_id, factors, level, score, siren)',
      'debtor_bodacc SELECT (announcements, checked_at, debtor_id, factors, level, score, siren)',
      'debtor_bodacc UPDATE (announcements, checked_at, factors, level, score, siren)',
      'insolvency_reads SELECT (day, matched, notices, read_at)',
      'insolvency_reads UPDATE (matched, notices, read_at)',
    ],
    legarec_retention: [
      // The messages of the public site that never left, after 30 days (26/12/2026).
      'contact_messages DELETE (*)',
      'contact_messages SELECT (id, received_at)',
      // Comptabilité (17/12/2026): the lines of the account and of the commissions, ten years after their day.
      'bank_transactions DELETE (*)',
      'bank_transactions SELECT (booked_on, id)',
      'commission_drafts DELETE (*)',
      'commission_drafts SELECT (covers_until, id)',
      'commission_lines DELETE (*)',
      'commission_lines SELECT (draft_id, id, paid_on)',
      // The journal of the assistant, after a year.
      'ai_import_columns DELETE (*)',
      'ai_import_columns SELECT (created_at, id)',
      'ai_suggestions DELETE (*)',
      'ai_suggestions SELECT (created_at, id)',
      'ai_report_comments DELETE (*)',
      'ai_report_comments SELECT (created_at, id)',
      'report_template_asks DELETE (*)',
      'report_template_asks SELECT (created_at, id)',
      'creditor_request_asks DELETE (*)',
      'creditor_request_asks SELECT (created_at, id)',
      'email_subject_asks DELETE (*)',
      'email_subject_asks SELECT (created_at, id)',
      'case_note_asks DELETE (*)',
      'case_note_asks SELECT (created_at, id)',
      // Imports never confirmed, after 30 days; messages without a code, after 6 months.
      'limited_messages DELETE (*)',
      'limited_messages SELECT (created_at, id)',
      // The registry of the RGPD, after 10 years.
      'gdpr_requests DELETE (*)',
      'gdpr_requests SELECT (answered_at, id, received_on)',
      // Marks of the dashboard, after 2 years.
      'task_marks DELETE (*)',
      'task_marks SELECT (done_at)',
      'claim_deposits DELETE (*)',
      'claim_deposits SELECT (decided_at, id, status)',
      'claim_imports DELETE (*)',
      'claim_imports SELECT (expires_at, id, status)',
      // Letters read from MySendingBox that nobody matched, after 6 months (13/12/2026).
      'letter_imports DELETE (*)',
      'letter_imports SELECT (expires_on, status)',
      'letter_import_runs DELETE (*)',
      'letter_import_runs SELECT (asked_at)',
      'email_import_runs DELETE (*)',
      'email_import_runs SELECT (asked_at)',
      // Drafts of credit notes left aside, after 30 days.
      'credit_note_drafts DELETE (*)',
      'credit_note_drafts SELECT (id, updated_at)',
      'idempotency_keys DELETE (*)',
      'invoice_drafts DELETE (*)',
      'invoice_drafts SELECT (id, updated_at)',
      // Quotes and contracts: drafts after 30 days, a quote not accepted after 3 years, the others after 10 (question 299).
      'commercial_documents DELETE (*)',
      'commercial_documents SELECT (decision, id, issued_on, kind, number, updated_at)',
      // With them, their requests of PDF (question 300).
      'billing_pdfs DELETE (*)',
      'billing_pdfs SELECT (commercial_id)',
      'idempotency_keys SELECT (created_at)',
      'notifications DELETE (*)',
      'notifications SELECT (created_at)',
      'outbox DELETE (*)',
      'outbox SELECT (done_at, failed_at, id)',
      'retention_runs INSERT (kind, removed)',
      // Its own journal: whether the sweep of the files without a row is held since a restoration.
      'retention_runs SELECT (id, kind, ran_at)',
      'support_tickets DELETE (*)',
      'support_tickets SELECT (created_at)',
      'task_keys DELETE (*)',
      'task_keys SELECT (created_at, task_id)',
      'webhook_events DELETE (*)',
      'webhook_events SELECT (id, received_at, status)',
      // The files of the documents erased with their case, removed from the disk.
      'documents SELECT (id, purged_at, storage_key)',
      // The recordings of the calls after 6 months, their files first (question 245).
      'call_recordings DELETE (*)',
      'call_recordings SELECT (expires_on, id, storage_key)',
      'call_transcripts DELETE (*)',
      'call_transcripts SELECT (expires_on)',
      // The days read at the BODACC, after a year.
      'insolvency_reads DELETE (*)',
      'insolvency_reads SELECT (day, read_at)',
    ],
    legarec_definer: [
      // Comptabilité (17/12/2026): the switch-over, the commissions and the bank, written by their functions alone.
      'bank_connections INSERT (*)',
      'bank_connections SELECT (*)',
      'bank_connections UPDATE (account_ref, consent_until, ended_at, ended_by, failure, last_synced_at, link, renewal_told_at, requisition_ref, status)',
      'bank_imports INSERT (*)',
      'bank_imports SELECT (*)',
      'bank_imports UPDATE (duplicates, transactions)',
      'bank_transactions INSERT (*)',
      'bank_transactions SELECT (*)',
      'bank_transactions UPDATE (apply_after, auto_tried_at, case_id, creditor_id, decided_at, decided_by, failure, invoice_ids, match_kind, match_mode, match_rule, on_behalf_of_id, payment_id, rules_tried_at, status, version)',
      // Pointage sur les factures (18/12/2026): the journal of each pointing, and the payers learned.
      'bank_match_events DELETE (*)',
      'bank_match_events INSERT (*)',
      'bank_match_events SELECT (*)',
      'bank_payers DELETE (*)',
      'bank_payers INSERT (*)',
      'bank_payers SELECT (*)',
      'commission_drafts DELETE (*)',
      'commission_drafts INSERT (*)',
      'commission_drafts SELECT (*)',
      'commission_drafts UPDATE (covers_until, invoice_id, issued_at, issued_by, on_behalf_of_id)',
      'commission_lines DELETE (*)',
      'commission_lines INSERT (*)',
      'commission_lines SELECT (*)',
      'commission_lines UPDATE (billing_line_id)',
      'commission_switches INSERT (*)',
      'commission_switches SELECT (*)',
      'installments SELECT (amount_cents, case_id, due_on, id, number, plan_id)',
      // The presence of the colleagues read at 3CX (question 243), replaced at each reading.
      'extension_presence DELETE (*)',
      'extension_presence INSERT (extension, state)',
      'extension_presence SELECT (extension, read_at, state)',
      // The clock of the scheduled reports: the day each one was last queued.
      'scheduled_reports SELECT (*)',
      'scheduled_reports UPDATE (last_run_on)',
      'audit_log DELETE (*)',
      'audit_log INSERT (*)',
      'audit_log SELECT (action, actor_id, entity_id, id, occurred_at)',
      'auth_tokens DELETE (*)',
      'auth_tokens INSERT (expires_at, purpose, token_hash, user_id)',
      'auth_tokens SELECT (expires_at, id, opened_at, purpose, session_id, token_hash, used_at, user_id)',
      'auth_tokens UPDATE (used_at)',
      'backup_codes DELETE (*)',
      'backup_codes SELECT (user_id)',
      'case_events INSERT (*)',
      'case_events SELECT (actor_id, case_id, creditor_id, kind, occurred_at, title)',
      'cases UPDATE (address_check_sending, address_check_since, address_checked_at, closed_on, contact_name, contact_title, debtor_address, debtor_city, debtor_postal_code, debtor_siret, officer_id, status, status_before_hold, version)',
      'claim_deposits INSERT (*)',
      'claim_deposits SELECT (*)',
      'claim_deposits UPDATE (*)',
      'call_transcripts SELECT (call_id, case_id, id, text_cipher)',
      'creditor_reports SELECT (creditor_id, id, month, sent_at, sent_by, status)',
      // complete_from_register (23/12/2026): blank fields only, from the readings of the register.
      'company_records SELECT (active, city, found, name, postal_code, siren, siret, street)',
      'creditors SELECT (address, city, id, legal_name, name, portal_enabled, postal_code, report_notice_month, siren, siret, status, vat_number, version)',
      'creditors UPDATE (address, city, postal_code, report_notice_month, siret, updated_at, version)',
      // ask_creditor, cancel_creditor_request and answer_creditor_request (07/12/2026).
      'creditor_request_attachments INSERT (*)',
      'creditor_request_attachments SELECT (*)',
      'creditor_requests INSERT (*)',
      'creditor_requests SELECT (*)',
      'creditor_requests UPDATE (answer, answered_at, answered_by, cancelled_at, cancelled_by, state)',
      'delegations INSERT (delegate_role, granted_by, kind)',
      'delegations SELECT (*)',
      'delegations UPDATE (withdrawn_at, withdrawn_by)',
      'lockouts DELETE (*)',
      'lockouts INSERT (*)',
      'lockouts SELECT (*)',
      'lockouts UPDATE (*)',
      'mailbox_requests DELETE (*)',
      'mailbox_requests INSERT (local, requested_by, user_id)',
      'mailbox_requests SELECT (id, local, status, user_id)',
      'mailbox_requests UPDATE (decided_at, decided_by, status)',
      'mailbox_auto_replies INSERT (mailbox_id, text, until)',
      'mailbox_auto_replies SELECT (mailbox_id, removing, text, until)',
      'mailbox_auto_replies UPDATE (ovh_state, removing, text, until, updated_at)',
      'mailbox_redirections INSERT (id, mailbox_id, target)',
      'mailbox_redirections SELECT (id, mailbox_id, ovh_id, removing, target)',
      'mailbox_redirections UPDATE (ovh_state, removing, target)',
      'mailboxes INSERT (address, created_by, holder_id, id, kind, on_behalf_of_id, ovh_state, password_changed_at, password_cipher, size_mb, used_mb)',
      'mailboxes UPDATE (holder_id, kind, ovh_error, ovh_state, password_changed_at, password_cipher, removed_at, removing, size_mb, used_mb)',
      'notification_preferences DELETE (*)',
      'notification_preferences SELECT (user_id)',
      'notifications DELETE (*)',
      'notifications SELECT (action, actor_id, case_id, created_at, emailed_at, id, kind, plan_id, read_at, sending_id, target_id, user_id)',
      'notifications UPDATE (emailed_at)',
      'number_sequences INSERT (*)',
      'number_sequences SELECT (*)',
      'number_sequences UPDATE (*)',
      'outbox INSERT (*)',
      // « État des services » (13/12/2026): when the tasks were settled and how they failed, never their payload nor author.
      'outbox SELECT (created_at, done_at, failed_at, failure, name, published_at, queue, run_at)',
      // Closes, never gives: no secret, no key of a security key, no code is read by a function.
      'sealed_letters SELECT (document_id, id, pdf_cipher)',
      'second_factors DELETE (*)',
      'second_factors SELECT (confirmed_at, user_id)',
      'setting_versions INSERT (changed_by, id, key, on_behalf_of_id, previous_cipher)',
      'settings INSERT (key, on_behalf_of_id, updated_by, value)',
      'settings SELECT (key, on_behalf_of_id, updated_by, value, version)',
      'settings UPDATE (on_behalf_of_id, updated_at, updated_by, value, version)',
      // An answer posted by SMS Partner, written once by app.receive_sms (07/12/2026).
      'contact_messages INSERT (amount_cents, claim_age, company, debtor_kind, email, id, message, name, phone, profile, reason, reference)',
      'sms_inbox INSERT (body, digest, sender, stop)',
      'sms_inbox SELECT (digest)',
      'support_tickets INSERT (id, message, number, subject, user_id)',
      'support_tickets SELECT (id, user_id)',
      'task_keys INSERT (*)',
      'task_keys SELECT (key, name, owner)',
      'user_devices DELETE (*)',
      'user_devices SELECT (expires_at, user_id)',
      'user_sessions DELETE (*)',
      'user_sessions SELECT (expires_at, id, last_seen_at, locked_at, portal, proved_at, revoked_at, second_factor_at, second_factor_needed, token_hash, user_id)',
      'user_sessions UPDATE (last_seen_at, revoked_at)',
      'staff_unlock_codes DELETE (*)',
      'staff_unlock_codes SELECT (user_id)',
      // Handed to their owner alone (app.my_vault), gone with the account.
      'personal_vault_entries DELETE (*)',
      'personal_vault_entries SELECT (details_cipher, id, secret_cipher, updated_at, user_id)',
      'users DELETE (*)',
      'users INSERT (creditor_id, email, first_name, invited_at, invited_by, last_name, role)',
      'users UPDATE (anonymized_at, disabled_at, disabled_by, disabled_reason, display, email, extension, first_name, invited_at, last_name, last_seen_at, login, password_hash, personal_mobile, recent_case_ids, role, status, substitute_id, theme, two_factor_required)',
      // Written, never read.
      'vault_secrets DELETE (*)',
      'vault_secrets INSERT (id, name, rotation, value_cipher)',
      'vault_secrets UPDATE (decided_by, requested_by, rotated_at, status, test_asked_at, test_outcome, value_cipher)',
      'creditor_agreements SELECT (created_at, creditor_id, id, scan_status, size_bytes, storage_key)',
      'director_signatures SELECT (created_at, director_id, id, kind, scan_status, storage_key, withdrawn_at)',
      'creditor_bank_accounts SELECT (confirmed_at, creditor_id, iban_cipher, iban_masked, id, valid_until)',
      'case_contact_events INSERT (actor_id, actor_label, case_id, contact_id, creditor_id, what)',
      'case_contact_events SELECT (actor_id, contact_id, occurred_at, what)',
      'case_contacts UPDATE (invalidated_at, is_primary, status)',
      'debtors INSERT (id, kind, legal_form_checked_at, legal_form_code, legal_form_source, name, name_confirmed, siren)',
      'cases SELECT (address_check_sending, address_check_since, anonymized_at, closed_on, contact_name, creditor_id, debtor_address, debtor_city, debtor_id, debtor_postal_code, debtor_siret, deposited_name, external_reference, first_letter_on, id, mandate_id, officer_id, opened_on, reference, status, status_before_hold, version)',
      'debtor_access_codes INSERT (code_cipher, debtor_id, generated_by)',
      'debtor_retired_codes INSERT (code_hmac, debtor_id)',
      'debtor_retired_codes SELECT (code_hmac, debtor_id)',
      'vault_secrets SELECT (created_at, id, kind, name, rotated_at, status, test_asked_at, test_outcome, value_cipher)',
      'notifications INSERT (action, actor_id, case_count, case_id, creditor_id, kind, plan_decision, plan_id, sending_id, target_id, ticket_id, user_id)',
      'users SELECT (absent_from, absent_until, anonymized_at, created_at, creditor_id, disabled_at, display, email, extension, first_name, id, invited_at, invited_by, last_name, last_seen_at, login, password_hash, personal_mobile, recent_case_ids, role, status, substitute_id, theme, two_factor_required)',
      'debtor_access_codes SELECT (code_cipher, code_hmac, debtor_id, version)',
      'debtor_access_codes UPDATE (code_cipher, code_hmac, generated_at, generated_by, version)',
      'debtors SELECT (anonymized_at, id, kind, name, name_confirmed, siren)',
      'debtors UPDATE (kind, name, name_confirmed)',
      // Access of the debtors: their sessions and the attempts counted on their identifiers.
      'debtor_sessions DELETE (*)',
      'debtor_sessions INSERT (*)',
      'debtor_sessions SELECT (*)',
      'debtor_sessions SELECT (expires_at, id, last_seen_at, revoked_at)',
      'debtor_sessions UPDATE (last_seen_at, revoked_at)',
      'lockouts INSERT (failures, key_hash, scope)',
      'lockouts SELECT (blocked_at, debtor_id, failures, key_hash, last_failure_at, locked_until, scope)',
      'lockouts UPDATE (blocked_at, debtor_id, failures, last_failure_at, locked_until)',
      // Templates: their steps, by their functions.
      'custom_templates INSERT (code, created_by, id, kind, name, on_behalf_of_id)',
      'custom_templates SELECT (*)',
      'custom_templates UPDATE (removed_at, removed_by)',
      'hidden_templates DELETE (*)',
      'hidden_templates INSERT (code, hidden_by, on_behalf_of_id)',
      'hidden_templates SELECT (*)',
      'template_versions INSERT (accepted, checks, file_name, format, has_warnings, id, imported_by, on_behalf_of_id, source, state, template_code)',
      'template_versions SELECT (*)',
      'template_versions UPDATE (conversion, format, legacy_source, number, on_behalf_of_id, published_at, review_reason, reviewed_by, source, state, submitted_by, updated_at)',
      // Documents: shared by its function.
      'documents INSERT (category, id, kind, original_name, sha256, size_bytes, source, storage_key, title, uploaded_by_creditor, uploaded_by_debtor)',
      'documents SELECT (author_id, case_id, category, contains_access_code, created_at, creditor_id, id, invoice_id, kind, original_name, purged_at, retention_class, scan_status, shared_with_creditor_at, size_bytes, source, storage_key, title, trashed_at, trashed_by, uploaded_by_creditor, uploaded_by_debtor, visible_to_debtor)',
      'documents UPDATE (case_id, creditor_id, filed_at, filed_by, shared_by, shared_with_creditor_at, trashed_at, trashed_by)',
      // « Corbeille » (17/12/2026): whether a document is a proof (app.trash_refusal).
      'creditor_request_attachments SELECT (document_id)',
      'plan_signatures SELECT (document_id, signed_document_id)',
      'portal_message_attachments SELECT (document_id)',
      'debtor_links INSERT (case_id, channel, creditor_id, debtor_id, expires_at, token_hash)',
      'debtor_links SELECT (case_id, debtor_id, expires_at, id, revoked_at, token_hash, uses)',
      'ai_import_columns SELECT (asked_by, cost_micro, created_at, decided_by, decision, id, input_summary, input_tokens, model, outcome, output_tokens, prompt_version)',
      'ai_suggestions SELECT (asked_by, case_id, cost_micro, created_at, decided_by, decision, feature, id, input_summary, input_tokens, model, outcome, output, output_tokens, prompt_version)',
      // The lines quoted from a call, forgotten after 6 months (app.forget_call_lines, question 361).
      'ai_suggestions UPDATE (output)',
      'ai_report_comments SELECT (ask_id, asked_by, cost_micro, created_at, decided_by, decision, id, input_summary, input_tokens, model, outcome, output_tokens, prompt_version, report_id)',
      'planned_reminders SELECT (case_id, done_at, due_on, id, kind)',
      // The caps of the calls, and the incoming calls of 3CX (app.calls_over_cap, app.record_incoming_call, app.take_incoming_call,
      // which takes the call answered by the delegated Developer for the Director, question 410); a dispute said on the phone,
      // taken back with its sheet (app.dispute_by_call, app.undo_call_dispute).
      'calls INSERT (case_id, creditor_id, direction, extension, phone, taken_by, tcx_call_id)',
      'calls SELECT (answered_at, case_id, creditor_id, direction, extension, id, outcome, promise_on, qualified_at, seen_at, started_at, status_before_dispute, taken_by, tcx_call_id)',
      'calls UPDATE (answered_at, on_behalf_of_id, seen_at, status_before_dispute, taken_by)',
      // The keys of the recordings, for the sweep of the files without a row.
      'call_recordings SELECT (storage_key)',
      // Counted for the caps of a debtor, whatever the creditor (app.sent_contacts); who asked, to be told of a failure;
      // an uncertain e-mail decided by a person (app.settle_sending).
      'sendings SELECT (acknowledgment_id, case_id, channel, complained_at, confirmed_at, contact_id, created_at, created_by, creditor_id, delivered_at, document_id, filing_proof_id, id, level, provider_ref, sent_at, simulated, status, template, undelivered_at, undelivered_reason)',
      'sendings UPDATE (failure, sent_at, status)',
      // A letter sent through MySendingBox outside the application, matched with a case (app.match_letter_import, 13/12/2026).
      'sendings INSERT (case_id, channel, confirmed_at, contact_id, created_at, creditor_id, delivered_at, provider_ref, sent_at, simulated, status, template, tracking_number)',
      'letter_imports SELECT (case_id, delivered_at, id, postage, provider_ref, recipient_city, recipient_company, recipient_line, recipient_name, recipient_postal_code, sending_id, sent_at, simulated, status, tracking_number)',
      'letter_imports UPDATE (automatic, case_id, creditor_id, matched_at, matched_by, sending_id, status)',
      'email_imports INSERT (case_id, creditor_id, imported_by, provider_ref, sent_at, simulated, state, subject)',
      'email_imports SELECT (id, provider_ref, state)',
      'email_imports UPDATE (state)',
      'service_accounts INSERT (created_by, id, name, scopes, token_hash)',
      'service_accounts SELECT (id, last_used_at, name, revoked_at, scopes, token_hash)',
      'service_accounts UPDATE (last_used_at, renewed_at, revoked_at, revoked_by, token_hash)',
      'api_keys INSERT (created_by, expires_at, id, name, token_hash)',
      'api_keys SELECT (created_by, expires_at, id, last_used_at, name, revoked_at, token_hash)',
      'api_keys UPDATE (last_used_at, revoked_at, revoked_by, token_hash)',
      // Remittances and invoices of the firm: their functions only.
      'billing_documents INSERT (*)',
      'billing_documents SELECT (*)',
      'billing_lines INSERT (*)',
      // The RIB of the payment space, served by `app.firm_rib` (question 273).
      'firm_ribs SELECT (pdf, values_sha256)',
      'frozen_billing_pdfs INSERT (billing_document_id, commercial_document_id)',
      'frozen_billing_pdfs SELECT (*)',
      'frozen_billing_pdfs UPDATE (frozen_at, sha256, size, storage_key)',
      'billing_lines SELECT (*)',
      'remittance_batches INSERT (*)',
      'remittance_batches SELECT (*)',
      'remittance_batches UPDATE (paid_by, paid_on, status)',
      // Reprises (question 297): written by app.change_payment, taken back by the validation.
      'remittance_clawbacks INSERT (*)',
      'remittance_clawbacks SELECT (*)',
      'remittance_clawbacks UPDATE (remittance_id)',
      'remittance_lines INSERT (*)',
      'remittance_lines SELECT (*)',
      'remittances INSERT (*)',
      'remittances SELECT (*)',
      'remittances UPDATE (state)',
      // Credit notes: their drafts and what the next remittance gives back, by their functions.
      'credit_note_drafts DELETE (*)',
      'credit_note_drafts INSERT (*)',
      'credit_note_drafts SELECT (*)',
      'credit_note_drafts UPDATE (follow_up, lines, reason, scope, template_id, updated_at)',
      'credit_note_refunds INSERT (*)',
      'credit_note_refunds SELECT (*)',
      'credit_note_refunds UPDATE (remittance_id)',
      // Invoices typed by hand (question 298): the drafts of their author, the settlement noted once.
      'invoice_drafts DELETE (*)',
      'invoice_drafts INSERT (*)',
      'invoice_drafts SELECT (*)',
      'invoice_drafts UPDATE (creditor_id, lines, template_id, updated_at)',
      'invoice_settlements INSERT (*)',
      'invoice_settlements SELECT (*)',
      // Quotes and contracts (question 299): the drafts of their author, the answer of the client noted once.
      'commercial_documents DELETE (*)',
      'commercial_documents INSERT (*)',
      'commercial_documents SELECT (*)',
      'commercial_documents UPDATE (creditor_id, decided_by, decided_for_id, decided_on, decision, lines, prospect, template_id, terms, updated_at)',
      // The registry of the RGPD: its functions only.
      'gdpr_requests INSERT (*)',
      'gdpr_requests SELECT (*)',
      'gdpr_requests UPDATE (answered_at, answered_by, reason, status)',
      'debtor_links UPDATE (expires_at, uses)',
      'limited_messages INSERT (claimed_reference, sender_email, sender_name, text)',
      // Deposits of the creditors: a case held by nobody, its invoices and the coordinates it gives.
      'case_contacts INSERT (case_id, creditor_id, is_primary, kind, label, source, status, value, value_normalized)',
      'case_invoices INSERT (case_id, claimed_cents, creditor_id, due_on, issued_on, number, principal_cents)',
      'cases INSERT (creditor_id, debtor_address, debtor_id, debtor_siret, deposited_name, id, mandate_id, reference, scenario, status)',
      'portal_message_attachments INSERT (*)',
      'portal_message_attachments SELECT (*)',
      'portal_messages INSERT (*)',
      'portal_messages SELECT (*)',
      'portal_messages UPDATE (read_by_debtor_at, read_by_staff_at)',
      // Money: written by its functions, which check again who acts and what it adds up to.
      'case_invoices SELECT (case_id, creditor_id, due_on, id, issued_on, number, principal_cents, principal_paid_cents, reference, state, waived_cents)',
      'case_invoices UPDATE (principal_cents, principal_paid_cents, state, waived_cents)',
      // The notices of the installments, once each (17/12/2026): written by their function alone.
      // « Supprimer » a plan never signed (19/12/2026): by `app.discard_plan` alone, which checks its state.
      'installment_notices DELETE (*)',
      'installments DELETE (*)',
      'payment_plans DELETE (*)',
      'plan_approvals DELETE (*)',
      'plan_signature_codes DELETE (*)',
      'installment_notices INSERT (case_id, creditor_id, installment_id, kind, plan_id)',
      'installment_notices SELECT (case_id, creditor_id, id, installment_id, kind, plan_id, sending_id)',
      'installment_notices UPDATE (sending_id)',
      'installments INSERT (amount_cents, case_id, creditor_id, due_on, number, plan_id)',
      'interest_rates DELETE (*)',
      'interest_rates INSERT (entered_by, kind, on_behalf_of_id, rate_bp, valid_from)',
      'interest_rates SELECT (entered_by, kind, on_behalf_of_id, rate_bp, valid_from)',
      'interest_rates UPDATE (entered_by, on_behalf_of_id, rate_bp, updated_at)',
      'mandates SELECT (amicable_rate_bp, creditor_id, defer_small_remittances, ends_on, fixed_indemnity, id, litigation_rate_bp, opening_fee_cents, plan_months_without_consent, reporting_day, scenario, starts_on)',
      'payment_allocations INSERT (amount_cents, case_id, component, creditor_id, invoice_id, payment_id, reverses_id)',
      'payment_allocations SELECT (amount_cents, case_id, component, creditor_id, id, invoice_id, payment_id, reverses_id)',
      'payment_plans INSERT (case_id, creditor_id, first_due_on, id, method, months, on_behalf_of_id, owned_by_director, requested_by, status, threshold_months, total_cents)',
      'payment_plans SELECT (accepted_at, case_id, created_at, creditor_id, defaulted_at, document_id, document_sha256, ended_at, id, months, proposed_at, replaces_id, requested_by, status, total_cents, version)',
      'payment_plans UPDATE (accepted_at, accepted_ip, cancel_reason, cancelled_by, defaulted_at, ended_at, replaces_id, status, version)',
      'payments INSERT (amount_cents, bank, case_id, cheque_number, collected_by, creditor_id, deposited_on, id, label, method, on_behalf_of_id, received_on, recorded_by, settled_at, status)',
      'payments SELECT (amount_cents, bounced_at, case_id, cheque_number, collected_by, creditor_id, id, method, received_on, settled_at, settled_in_litigation, status, version)',
      'payments UPDATE (bounce_reason, bounced_at, settled_at, status, version)',
      'plan_approvals INSERT (case_id, creditor_id, plan_id, step)',
      'plan_approvals SELECT (decision, id, plan_id, step)',
      'plan_approvals UPDATE (decided_at, decided_by, decision, on_behalf_of_id, reason)',
      'receipts INSERT (case_id, creditor_id, id, number, payment_id)',
      'receipts SELECT (document_id, id, payment_id)',
      'case_contacts SELECT (case_id, created_at, creditor_id, email_check, id, invalidated_at, is_primary, kind, label, status, value, value_normalized)',
      // The signature of a plan (question 449): its codes and its proof, written by the functions of the debtor alone.
      'plan_signature_codes INSERT (case_id, channel, contact_id, creditor_id, destination_masked, expires_at, plan_id)',
      'plan_signature_codes SELECT (*)',
      'plan_signature_codes UPDATE (attempts, closed_at, used_at, verified_at)',
      'plan_signatures INSERT (case_id, code_channel, code_destination_masked, consent_text, consent_version, creditor_id, document_id, document_sha256, ip, plan_id, signer_name, signer_phone, user_agent)',
      'plan_signatures SELECT (*)',
      'plan_signatures UPDATE (seal)',
      'conversations INSERT (case_id, counterpart, counterpart_name, creditor_id, id, kind, mailbox_id, subject, unread)',
      'conversations SELECT (case_id, counterpart, creditor_id, id, kind, mailbox_id, subject)',
      'conversations UPDATE (case_id, creditor_id, last_message_at, read_at, subject, unread)',
      'exchanges INSERT (author_id, case_id, channel, conversation_id, counterpart, creditor_id, direction, id, in_reply_to, mailbox_id, on_behalf_of_id, state, subject, text)',
      'exchanges SELECT (author_id, cap_override_reason, case_id, channel, conversation_id, counterpart, direction, id, mailbox_id, message_id, occurred_at, state)',
      'exchanges UPDATE (attachment_name, billing_document_id, cap_override_reason, case_id, creditor_id, subject, text, with_statement)',
      // The contacts of a creditor, for an invoice or a credit note sent to them (lot S, V3).
      'creditor_contacts SELECT (creditor_id, email, id, is_main, name, title)',
      'phone_opt_outs SELECT (lifted_at, phone)',
      'phone_opt_outs UPDATE (lifted_at, lifted_by)',
      'mailbox_auto_replies DELETE (*)',
      'mailbox_redirections DELETE (*)',
      'mailboxes SELECT (address, holder_id, id, kind, last_synced_at, ovh_error, ovh_state, password_cipher, protected, removed_at, removing)',
      // Watch of the BODACC: a notice told to a case, a suspension lifted (app.tell_insolvency, app.lift_insolvency), the
      // notices nobody needs any more (app.purge_insolvency_notices).
      'case_insolvencies INSERT (case_id, creditor_id, lift_reason, lifted_at, lifted_by, notice_id)',
      // « Annuler » after the lifting (app.restore_insolvency, 17/12/2026) reads who lifted.
      'case_insolvencies SELECT (case_id, lifted_at, lifted_by, notice_id)',
      'case_insolvencies UPDATE (lift_reason, lifted_at, lifted_by)',
      'insolvency_notices DELETE (*)',
      'insolvency_notices SELECT (id, published_on, recorded_at, siren)',
      // The BODACC of a debtor, forgotten with its SIREN or its anonymization (app.forget_debtor_bodacc, 17/12/2026).
      'debtor_announcements DELETE (*)',
      'debtor_announcements SELECT (debtor_id)',
      'debtor_bodacc DELETE (*)',
      'debtor_bodacc SELECT (debtor_id)',
    ],
    // What a case and its debtor hold, and the pieces of accounting ten years old: erased by the forget_* functions only.
    legarec_forgetter: [
      'plan_signature_codes DELETE (*)',
      'plan_signature_codes SELECT (case_id)',
      'plan_signatures DELETE (*)',
      'plan_signatures SELECT (case_id)',
      'billing_pdfs DELETE (*)',
      'billing_pdfs SELECT (document_id)',
      'ai_suggestions DELETE (*)',
      'ai_suggestions SELECT (case_id)',
      'billing_documents DELETE (*)',
      'billing_documents SELECT (corrected_id, id, issued_on, kind)',
      'billing_lines DELETE (*)',
      'billing_lines SELECT (document_id)',
      'case_contact_events DELETE (*)',
      'case_contact_events SELECT (case_id)',
      'case_contacts DELETE (*)',
      'case_contacts SELECT (case_id)',
      'case_events DELETE (*)',
      'case_events SELECT (case_id, id, kind, occurred_at, title)',
      'case_events UPDATE (detail, title)',
      'cases SELECT (anonymized_at, contact_name, debtor_id, deposited_name, id)',
      'cases UPDATE (anonymized_at, contact_name, contact_title, debtor_address, debtor_city, debtor_postal_code, debtor_siret, deposited_name, external_reference)',
      'claim_deposits SELECT (files, status)',
      // The requests to the creditor and their attachments, with the case (07/12/2026).
      'creditor_request_attachments DELETE (*)',
      'creditor_request_attachments SELECT (case_id)',
      'case_comments DELETE (*)',
      'case_comments SELECT (case_id)',
      'creditor_files DELETE (*)',
      'creditor_files SELECT (case_id)',
      'creditor_requests DELETE (*)',
      'creditor_requests SELECT (case_id)',
      'credit_note_drafts DELETE (*)',
      'credit_note_drafts SELECT (invoice_id, updated_at)',
      'credit_note_refunds DELETE (*)',
      'credit_note_refunds SELECT (credit_note_id, remittance_id)',
      'invoice_settlements DELETE (*)',
      'invoice_settlements SELECT (invoice_id)',
      'debtor_access_codes DELETE (*)',
      'debtor_access_codes SELECT (debtor_id)',
      'debtor_links DELETE (*)',
      'debtor_links SELECT (case_id, debtor_id)',
      'debtor_retired_codes DELETE (*)',
      'debtor_retired_codes SELECT (debtor_id)',
      'debtor_sessions DELETE (*)',
      'debtor_sessions SELECT (debtor_id)',
      'debtors SELECT (anonymized_at, id, name)',
      'debtors UPDATE (anonymized_at, legal_form_checked_at, legal_form_code, legal_form_source, name, siren)',
      'documents SELECT (case_id, created_at, id, purged_at, retention_class, source, trashed_at, uploaded_by_creditor, uploaded_by_debtor)',
      'documents UPDATE (original_name, purged_at, shared_by, shared_with_creditor_at, title, visible_to_debtor)',
      'gdpr_requests SELECT (debtor_id)',
      'gdpr_requests UPDATE (origin)',
      'litigation_files DELETE (*)',
      'litigation_files SELECT (case_id)',
      'payment_allocations DELETE (*)',
      'payment_allocations SELECT (payment_id)',
      'payment_plans SELECT (accepted_ip, cancel_reason, case_id, document_id)',
      'payment_plans UPDATE (accepted_ip, cancel_reason)',
      'payments DELETE (*)',
      'payments SELECT (bounce_reason, bounced_at, case_id, deposited_on, id, received_on, settled_at, status)',
      'payments UPDATE (bounce_reason)',
      'plan_approvals SELECT (case_id, reason)',
      'plan_approvals UPDATE (reason)',
      'planned_reminders DELETE (*)',
      'planned_reminders SELECT (case_id)',
      'calls DELETE (*)',
      'calls SELECT (case_id)',
      // The recordings of a forgotten case: no longer tied to its calls, due at once.
      'call_recordings SELECT (case_id, expires_on)',
      'call_recordings UPDATE (call_id, expires_on)',
      'call_transcripts DELETE (*)',
      'call_transcripts SELECT (case_id)',
      'sealed_letters DELETE (*)',
      'sealed_letters SELECT (case_id)',
      'sendings DELETE (*)',
      // An imported letter dissociated: its line and its files (app.forget_imported_letter, 13/12/2026).
      'sendings SELECT (acknowledgment_id, case_id, document_id, filing_proof_id, id, template)',
      'letter_imports DELETE (*)',
      'letter_imports SELECT (case_id)',
      'email_imports DELETE (*)',
      'email_imports SELECT (case_id)',
      'portal_message_attachments DELETE (*)',
      'portal_message_attachments SELECT (case_id)',
      'portal_messages DELETE (*)',
      'portal_messages SELECT (case_id)',
      'receipts DELETE (*)',
      'receipts SELECT (document_id, issued_at, payment_id)',
      'remittance_batches DELETE (*)',
      'remittance_batches SELECT (id, paid_on, status, validated_at)',
      'remittance_clawbacks DELETE (*)',
      'remittance_clawbacks SELECT (payment_id, remittance_id, remitted_id)',
      'remittance_lines DELETE (*)',
      'remittance_lines SELECT (case_id, payment_id, remittance_id)',
      'remittances DELETE (*)',
      'remittances SELECT (batch_id, id, invoice_id, state)',
      'conversations DELETE (*)',
      'conversations SELECT (case_id)',
      'email_drafts DELETE (*)',
      'email_drafts SELECT (case_id)',
      'exchanges DELETE (*)',
      'exchanges SELECT (case_id)',
      'frozen_billing_pdfs DELETE (*)',
      'frozen_billing_pdfs SELECT (billing_document_id)',
      'case_insolvencies DELETE (*)',
      'case_insolvencies SELECT (case_id)',
    ],
  };
  it.each(Object.entries(expected))('%s', async (role, rights) => {
    expect((await rightsOf(role)).sort()).toEqual([...rights].sort());
  });

  it('close every table attached to a case once the case is anonymized, whenever the table was added', async () => {
    const open = await rows<{ table_name: string }>(
      `SELECT c.table_name FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name)
       WHERE c.table_schema = 'public' AND c.column_name = 'case_id' AND t.table_type = 'BASE TABLE' AND c.table_name <> 'notifications'
         AND (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.table_name
           AND p.policyname IN ('case_not_forgotten_add', 'case_not_forgotten_change') AND p.permissive = 'RESTRICTIVE') <> 2
       ORDER BY 1`,
    );
    expect(open).toEqual([]);
  });

  it('let nobody create anything, not even for the time of a session', async () => {
    const creators = await rows(`
      SELECT r.rolname FROM pg_roles r
      WHERE r.rolname LIKE 'legarec\\_%' AND r.rolname NOT IN ('legarec_admin', 'legarec_owner')
        AND (has_database_privilege(r.oid, current_database(), 'TEMP') OR has_database_privilege(r.oid, current_database(), 'CREATE')
          OR has_schema_privilege(r.oid, 'public', 'CREATE') OR has_schema_privilege(r.oid, 'app', 'CREATE'))`);
    expect(creators).toEqual([]);
  });

  it('can be taken by one connection each, without inheriting anything', async () => {
    const members = await rows<{ entry: string }>(`
      SELECT m.rolname || ' > ' || r.rolname || CASE WHEN am.inherit_option OR am.admin_option OR NOT am.set_option THEN ' !' ELSE '' END AS entry
      FROM pg_auth_members am JOIN pg_roles r ON r.oid = am.roleid JOIN pg_roles m ON m.oid = am.member WHERE m.rolname LIKE 'legarec\\_%' ORDER BY 1`);
    expect(members.map((row) => row.entry)).toEqual([
      'legarec_app > legarec_auth',
      'legarec_app > legarec_debtor',
      'legarec_app > legarec_hook',
      'legarec_app > legarec_partner',
      'legarec_app > legarec_public',
      'legarec_app > legarec_service',
      'legarec_app > legarec_staff',
      // A task runs with the rights of its author.
      'legarec_jobs > legarec_debtor',
      'legarec_jobs > legarec_partner',
      'legarec_jobs > legarec_retention',
      'legarec_jobs > legarec_service',
      'legarec_jobs > legarec_staff',
      'legarec_jobs > legarec_worker',
      'legarec_owner > legarec_definer',
      'legarec_owner > legarec_forgetter',
    ]);
  });
});

describe('rights on the functions', () => {
  const callers = async (name: string) =>
    (
      await rows<{ role: string }>(
        `SELECT replace(r.rolname, 'legarec_', '') AS role FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
         CROSS JOIN LATERAL aclexplode(p.proacl) a JOIN pg_roles r ON r.oid = a.grantee
         WHERE n.nspname = 'app' AND p.proname = $1 AND a.privilege_type = 'EXECUTE' AND r.rolname NOT IN ('legarec_owner', 'legarec_definer') ORDER BY 1`,
        [name],
      )
    ).map((row) => row.role);
  // Those that act, or that tell something about someone else.
  it.each([
    ['add_case_event', ['debtor', 'partner', 'staff', 'worker']],
    ['note_consultation', ['staff']],
    ['import_case_note', ['staff']],
    // One's own list of the last cases opened (DECISIONS.md, 28/11/2026).
    ['recent_cases', ['staff']],
    ['note_recent_case', ['staff']],
    // One's own display settings, in the espace and the creditors' portal (DECISIONS.md, 28/11/2026).
    ['my_display', ['partner', 'staff']],
    ['save_display', ['partner', 'staff']],
    ['assign_cases', ['staff']],
    ['next_number', ['staff', 'worker']],
    ['purge_audit', ['retention']],
    ['purge_sign_ins', ['retention']],
    ['anonymize_accounts', ['retention']],
    ['anonymize_case', ['retention']],
    ...[
      'purge_remittances',
      'purge_invoices',
      'purge_payments',
      'purge_accounting_documents',
      'purge_accounting_lines',
      'purge_trash',
      'purge_waiting_files',
      'purge_old_history',
    ].map((name) => [name, ['retention']] as [string, string[]]),
    // Owned by the forgetter, called by the functions of the definer only, or by its own.
    ...[
      'forget_case',
      'forget_debtor',
      'forget_remittances',
      'forget_lone_invoices',
      'forget_bounced_payments',
      'forget_accounting_documents',
      'forget_trash',
      'forget_waiting_files',
      'forget_case_story',
      'forget_old_history',
    ].map((name) => [name, ['forgetter']] as [string, string[]]),
    ...['forget_payments', 'forget_invoices', 'invoice_batches', 'accounting_cutoff'].map((name) => [name, ['forgetter']] as [string, string[]]),
    ...['erasure_blockers', 'erasure_digest'].map((name) => [name, []] as [string, string[]]),
    ['case_writable', ['debtor', 'partner', 'staff', 'worker']],
    // « Demandes » (07/12/2026): the team asks and withdraws, the creditor answers; the trigger of the anonymization, nobody.
    ['ask_creditor', ['staff']],
    ['cancel_creditor_request', ['staff']],
    // A request « Adresse à vérifier » after a letter came back, and its withdrawal once the address is settled (question 340).
    ['ask_creditor_address', ['worker']],
    ['withdraw_address_request', []],
    ['answer_creditor_request', ['partner']],
    ['forget_creditor_requests', []],
    // Letters sent through MySendingBox outside the application (13/12/2026): matched and dissociated by the team, each function
    // checking who acts; their files erased by the forgetter, its owner, for the definer; the trigger of the anonymization, nobody.
    ['match_letter_import', ['staff']],
    ['unmatch_letter_import', ['staff']],
    ['forget_imported_letter', ['forgetter']],
    ['forget_letter_imports', []],
    // The e-mails of the account of Resend (30/12/2026).
    ['add_email_import', ['staff']],
    ['forget_email_imports', []],
    // « Commentaires » (17/12/2026): the trigger of the anonymization, nobody.
    ['forget_case_comments', []],
    // « Dossier remis au créancier » (question 485): the same.
    ['forget_creditor_files', []],
    // The names and streets compared by app.match_letter_import (14/12/2026): called by it only.
    ['name_words', []],
    ['street_key', []],
    // The sign-in.
    ...[
      'account_of',
      'account_of_link',
      // « Identifiant » of the espace (19/12/2026).
      'staff_account_of',
      'dead_link',
      'inviter_name',
      'resume_session',
      'take_attempt',
      'clear_attempts',
      'subject',
      'proved_subject',
      'tell_reset',
    ].map((name) => [name, ['auth']] as [string, string[]]),
    // The accounts of the others: each function checks who is acting.
    ...[
      ...[
        'invite_member',
        'cancel_invitation',
        'hand_over_invitation',
        'disable_member',
        'enable_member',
        'set_member_role',
        'change_member',
        'set_member_login',
        'set_extension',
        'support',
      ],
      ...['account_states', 'locked', 'set_delegation', 'open_ticket', 'acts_as_director', 'administers_office'],
    ].map((name) => [name, ['staff']] as [string, string[]]),
    ...['save_secret', 'renew_secret', 'revoke_secret', 'keep_secret', 'save_setting', 'creditor_iban', 'open_debtor', 'note_contact'].map(
      (name) => [name, ['staff']] as [string, string[]],
    ),
    ...['renew_internal_key', 'access_code', 'first_access_code', 'renew_access_code'].map((name) => [name, ['staff']] as [string, string[]]),
    // What they read is encrypted with a key that is not in the database.
    // PLAN_SEAL_KEY for the debtor who signs (question 449): the functions refuse it any other key.
    ...['internal_key', 'first_internal_key'].map((name) => [name, ['debtor', 'staff', 'worker']] as [string, string[]]),
    // The two keys of the bucket of the documents, for whoever handles a file.
    ['storage_keys', ['debtor', 'partner', 'staff', 'worker']],
    // The settings of the services (07/12/2026), for whoever handles a file or the AI: those keys alone, never a secret.
    ['service_settings', ['debtor', 'partner', 'staff', 'worker']],
    // The two keys of the bucket of the recordings of the calls (question 383): to listen and to copy, never a creditor nor a debtor.
    // Mode maintenance (12/12/2026): a yes or a no, read before anyone is known.
    ['maintenance', ['public']],
    // « Retour prévu » (13/12/2026): the text typed, read before anyone is known.
    ['maintenance_end', ['public']],
    // Scheduled maintenance (17/12/2026): the keys of the section alone, read before anyone is known.
    ['maintenance_state', ['public']],
    // « Séparateur des centimes » (14/12/2026): 'point' or 'comma', read before anyone is known and by each task.
    ['cents_separator', ['public', 'worker']],
    // The legal notice of the portals (26/12/2026): what the law makes public of the firm, read before anyone is known.
    ['legal_notice', ['auth']],
    // The public site (26/12/2026): what it shows of the settings, and a message of its form.
    ['website', ['public']],
    ['receive_contact', ['public']],
    // Which keys of the storage a row holds: asked by the sweep of the files without a row.
    ['referenced_files', ['retention']],
    // Which of them the worker copies into the bucket, and back to the disk (13/12/2026): documents and agreements only.
    ['copied_files', ['retention']],
    ['portal_officer', ['partner']],
    ['create_director', ['worker']],
    ['ticket_reader', ['worker']],
    // Read by the forgetter to find a name in the titles of the history (question 169).
    ['plain_name', ['forgetter']],
    // Called by the functions above only.
    ...['close_account', 'release_cases', 'digests', 'refuse', 'tell_director', 'end_technical_delegation', 'take_with_substituted'].map(
      (name) => [name, []] as [string, string[]],
    ),
    // Triggers.
    ['open_delegations', []],
    // What is told to the Directors, copied to the Developers (19/12/2026, « sans limite »).
    ['copy_to_developers', []],
    // « prénom.nom » drawn when an account of the team is created, forgotten when it is anonymized (19/12/2026).
    ['login_part', []],
    ['free_login', []],
    ['keep_login', []],
    ['tell_substitute', []],
    ['keep_account_history', []],
    ['keep_catalogue_scenarios', []],
    ['require_for_developer', []],
    ['can_read_case', ['staff']],
    ['can_act_on_case', ['staff']],
    ['accept_deposit', ['staff']],
    ['refuse_deposit', ['staff']],
    ['case_exists', ['staff']],
    // The case an address by SIRET names, for an « Accès refusé » (20/12/2026): its identifier alone.
    ['case_by_siret', ['staff']],
    // The original of a letter with the access code (question 118): the Director alone, checked inside.
    ['sealed_letter', ['staff']],
    ['correct_debtor', ['staff']],
    // « Confirmer l'adresse » after a letter came back (lot 7): the function asks who again; its trigger, nobody.
    ['confirm_debtor_address', ['staff']],
    ['firm_signer', ['staff', 'worker']],
    // The one image in use, for a letter and for its preview (30/12/2026).
    ['firm_signature_file', ['staff', 'worker']],
    ['address_changed', []],
    ['address_parts', []],
    ['separate_address', []],
    ['is_claims_officer', ['staff']],
    ['is_director', ['staff']],
    // The Developer reads for the Director with the administrative delegation (question 275).
    ['reads_as_delegate', ['staff']],
    ['real_role', ['staff']],
    ...['save_interest_rate', 'remove_interest_rate', 'decide_plan', 'change_payment', 'ask_plan'].map((name) => [name, ['staff']] as [string, string[]]),
    // Twice (30/12/2026): with who collected the payment, and as the version in service calls it during a deployment.
    ['record_payment', ['staff', 'staff']],
    ['payment_label', []],
    // Called by the functions of the money, and its triggers.
    ['share_document', ['staff']],
    ['file_document', ['staff']],
    // « Corbeille » (17/12/2026): who may, why not, put in and taken out; emptied every night by the retention.
    ...['may_trash', 'trash_reader', 'trash_refusal', 'trash_document', 'restore_document', 'trashed_documents'].map(
      (name) => [name, ['staff']] as [string, string[]],
    ),
    // « Changer mon rôle » (17/12/2026): the Director alone, as the function checks.
    ['change_own_role', ['staff']],
    ...['import_template', 'cancel_template', 'submit_template', 'review_template', 'add_template', 'remove_template', 'hide_template'].map(
      (name) => [name, ['staff']] as [string, string[]],
    ),
    ['template_editor', []],
    ...['debtor_sign_in', 'resume_debtor_session', 'close_debtor_session', 'debtor_access_alert'].map((name) => [name, ['auth']] as [string, string[]]),
    ...['forget_debtor_access', 'set_code_hmac'].map((name) => [name, ['staff']] as [string, string[]]),
    ...['own_access_code', 'debtor_upload', 'debtor_message'].map((name) => [name, ['debtor']] as [string, string[]]),
    // « Espace consulté le … » in the history of the cases (question 349): by the debtor just signed in.
    ['note_debtor_visit', ['debtor']],
    ['read_portal_messages', ['debtor', 'staff']],
    ['staff_message', ['staff']],
    ...['debtor_link', 'ask_code_by_sms', 'firm_payment_settings', 'limited_message', 'firm_rib'].map((name) => [name, ['auth']] as [string, string[]]),
    ...['gdpr_request', 'gdpr_keeper', 'gdpr_registry', 'gdpr_answer', 'gdpr_export', 'gdpr_erasure', 'gdpr_erase'].map(
      (name) => [name, ['staff']] as [string, string[]],
    ),
    ...['remittance_draft', 'validate_remittances', 'mark_remittances_paid', 'remittance_batches', 'remittance_batch'].map(
      (name) => [name, ['staff']] as [string, string[]],
    ),
    ['creditor_payouts', ['partner']],
    ['creditor_reporting', ['partner']],
    ['partner_file', ['partner']],
    ['partner_agreement', ['partner']],
    ['creditor_statement', ['partner', 'staff']],
    ['remittance_statement', ['partner', 'staff']],
    ['batch_remittance', ['staff']],
    // Lot S: the lines of a creditor in the next batch; its own invoices and credit notes in its space.
    ['remittance_draft_lines', ['staff']],
    // « Reversement et facture » once a batch is paid: whom to tell, and what to tell them.
    ['remittance_recipients', ['staff']],
    ['remittance_mail', ['staff']],
    ['remittance_clawback_list', ['staff']],
    ['partner_document', ['partner']],
    ['partner_billing', ['partner']],
    // Read also by the worker freezing the PDF of a document issued before the end of Handlebars (15/12/2026).
    ['billing_print', ['partner', 'staff', 'worker']],
    ['report_fees', ['staff']],
    ...['billing_overview', 'billing_statistics', 'credit_notes', 'save_credit_note_draft', 'delete_credit_note_draft', 'issue_credit_note'].map(
      (name) => [name, ['staff']] as [string, string[]],
    ),
    ...['save_invoice_draft', 'delete_invoice_draft', 'issue_invoice', 'settle_invoice'].map((name) => [name, ['staff']] as [string, string[]]),
    ...['save_commercial_draft', 'delete_billing_draft', 'issue_commercial', 'decide_commercial', 'commercial_overview'].map(
      (name) => [name, ['staff']] as [string, string[]],
    ),
    ...['check_commercial', 'keep_commercial_issued'].map((name) => [name, []] as [string, string[]]),
    ['commercial_print', ['staff', 'worker']],
    // The end of Handlebars (15/12/2026): the versions of before converted or archived, the PDFs of before frozen, by the worker.
    ...['legacy_template_versions', 'convert_template_version', 'archive_template_version', 'tell_templates_archived'].map(
      (name) => [name, ['worker']] as [string, string[]],
    ),
    ...['billing_to_freeze', 'frozen_billing_pdf', 'freeze_billing_pdf'].map((name) => [name, ['worker']] as [string, string[]]),
    ['archived_template_codes', ['staff']],
    ...['template_converter', 'text_template_source'].map((name) => [name, []] as [string, string[]]),
    // The version of its template a document keeps at its issuance (13/12/2026): by the triggers and the functions of the billing.
    ...['pin_billing_template', 'pin_commercial_template', 'template_in_service', 'kept_template', 'own_billing_template'].map(
      (name) => [name, []] as [string, string[]],
    ),
    ...['invoice_lines', 'invoice_lines_left', 'invoice_left', 'invoice_settled_on', 'check_credit_lines'].map((name) => [name, []] as [string, string[]]),
    ['planned_contacts', ['staff']],
    ['sent_contacts', ['staff']],
    ['service_ready', ['staff']],
    ...['calls_over_cap', 'take_incoming_call', 'note_incoming_call', 'telephony_ready'].map((name) => [name, ['staff']] as [string, string[]]),
    ...['record_incoming_call', 'telephony_key'].map((name) => [name, ['worker']] as [string, string[]]),
    // The presence of the colleagues (question 243): written by the worker from 3CX, read by the team on the page Appels.
    ['record_presence', ['worker']],
    ['colleague_presence', ['staff']],
    // Service accounts (lot X): managed by the team, resumed by the sign-in of /service alone.
    ...['create_service_account', 'renew_service_account', 'revoke_service_account'].map((name) => [name, ['staff']] as [string, string[]]),
    ['resume_service_account', ['auth']],
    // API keys (26/12/2026): made and revoked by the team, resumed by the sign-in of /open alone.
    ...['create_api_key', 'revoke_api_key'].map((name) => [name, ['staff']] as [string, string[]]),
    ['resume_api_key', ['auth']],
    // A dispute said on the phone (06/12/2026): the case in dispute, and back with the sheet while its toast lasts.
    ...['dispute_by_call', 'undo_call_dispute'].map((name) => [name, ['staff']] as [string, string[]]),
    // « Lever la contestation » (question 305, 07/12/2026): a case in dispute back to « En relance », by whoever acts on it.
    ['lift_dispute', ['staff']],
    ...['hold_case', 'resume_case'].map((name) => [name, ['staff']] as [string, string[]]),
    ['end_hold', []],
    ['service_key', ['worker']],
    // OVH mailboxes (lot R): changed by the team under the checks of each function; the keys of OVH to the worker alone.
    ...[
      'create_mailbox',
      'refuse_mailbox_request',
      'renew_mailbox_password',
      'add_mailbox_redirection',
      'change_mailbox_redirection',
      'remove_mailbox_redirection',
      'set_mailbox_auto_reply',
      'remove_mailbox_auto_reply',
    ].map((name) => [name, ['staff']] as [string, string[]]),
    ['ovh_mail_keys', ['worker']],
    // Removals of 10/12/2026: an account, a mailbox (then done at OVH by the worker); account_unused is theirs alone.
    ...['remove_member', 'unused_members', 'remove_mailbox'].map((name) => [name, ['staff']] as [string, string[]]),
    ['mailbox_removed', ['worker']],
    // The personal mobile of a collaborator (11/12/2026): read and written by the staff, forgotten by its trigger.
    ...['personal_mobiles', 'set_personal_mobile'].map((name) => [name, ['staff']] as [string, string[]]),
    ['forget_personal_mobile', []],
    // One's own vault, gone with the account (24/12/2026): a trigger alone.
    ['forget_personal_vault', []],
    ...['my_vault', 'my_vault_secret'].map((name) => [name, ['staff']] as [string, string[]]),
    // The mailboxes as OVH has them, read every night (question 239).
    ['record_ovh_mailbox', ['worker']],
    // Called only inside record_ovh_mailbox (11/12/2026): granted to nobody.
    ['close_found_requests', []],
    // Messages of the team (lot R).
    ...['queue_staff_email', 'my_mailbox', 'handles_mailbox', 'forward_recipients'].map((name) => [name, ['staff']] as [string, string[]]),
    ['collection_mailbox_password', ['worker']],
    ...['queue_staff_sms', 'link_sms', 'queue_case_sms'].map((name) => [name, ['staff']] as [string, string[]]),
    ['sms_partner_key', ['worker']],
    ['receive_sms', ['hook']],
    // The access code asked again by SMS: read by the worker alone, sealed.
    ['access_code_sms', ['worker']],
    // The personal link of a letter, and of the card « Espace paiement » (30/12/2026).
    ['keep_letter_link', ['staff', 'worker']],
    // An SMS linked to a case by hand: read again by the worker without the code of its debtor (07/12/2026).
    ['mask_received_text', ['worker']],
    // The same for an e-mail (30/12/2026).
    ...['email_linkable', 'link_email'].map((name) => [name, ['staff']] as [string, string[]]),
    ['mask_received_email', ['worker']],
    // The cap of contacts on the messages of the team (question 241): counted by the definer only, checked by the team.
    ['debtor_contacts', []],
    ['check_message_cap', ['staff']],
    ['attach_statement', ['staff']],
    ...['billing_creditor', 'attach_billing_document', 'link_email_creditor'].map((name) => [name, ['staff']] as [string, string[]]),
    // The alerts of the Director by e-mail (question 247): queued by the worker alone.
    ['queue_director_alerts', ['worker']],
    // The notice of a new message by SMS to an individual: read by the worker alone.
    ['portal_notice_sms', ['worker']],
    // Lifting a STOP: by the team, the function asks who again.
    ['lift_sms_stop', ['staff']],
    ['queue_scheduled_reports', ['worker']],
    ['queue_report_notices', ['worker']],
    // The blanks of the records, from the register (23/12/2026).
    ['complete_from_register', ['worker']],
    ['same_company', []],
    ['forget_case_messages', []],
    ['tell_sending_failed', ['worker']],
    ['tell_email_trouble', ['worker']],
    // Watch of the BODACC: told by the worker, lifted by the team (the function asks who again), purged by the retention.
    ['tell_insolvency', ['worker']],
    ['lift_insolvency', ['staff']],
    ['purge_insolvency_notices', ['retention']],
    // « Annuler » after the lifting (17/12/2026): by the team, the function asks who again; the BODACC of a debtor forgotten
    // by its trigger only.
    ['restore_insolvency', ['staff']],
    ['forget_debtor_bodacc', []],
    ['hook_secret', ['hook']],
    ['letter_named', ['hook']],
    ['hook_alert', ['hook']],
    ['invalidate_unreachable_contact', ['worker']],
    // Hunter.io, removed on 19/12/2026: called by nothing, kept for a way back to the release before.
    ...['hunter_key', 'invalidate_checked_contact', 'tell_email_check'].map((name) => [name, ['worker']] as [string, string[]]),
    ...['hunter_ready', 'unchecked_emails'].map((name) => [name, ['staff']] as [string, string[]]),
    // « État des services » of the help page (13/12/2026): booleans and closed codes, for the whole team.
    ['services_status', ['staff']],
    // The key of the enrichment service, encrypted (21/12/2026): the three portals check an address with it.
    ['enrichment_key', ['auth', 'debtor', 'partner', 'staff']],
    // The key of Société Contacts, for the worker; whether there is one, for the team (22/12/2026).
    ['societe_contacts_key', ['worker']],
    ['societe_contacts_ready', ['staff']],
    // « Tester » a key (30/12/2026).
    ['ask_secret_test', ['staff']],
    ['secret_to_test', ['worker']],
    ['keep_secret_test', ['worker']],
    ['settle_sending', ['staff']],
    ['note_ai_decision', []],
    ['note_ai_report_decision', []],
    // Templates of the reports (17/12/2026): who changed one last, from the session.
    ['note_report_template_change', []],
    // The written report to a creditor (question 313): who wrote and who sent it, from the session.
    ['note_creditor_report', []],
    ...['ai_key', 'ai_spent', 'ai_budget_alert'].map((name) => [name, ['worker']] as [string, string[]]),
    ['forget_call_lines', ['retention']],
    ['operations_alert', ['retention', 'worker']],
    ...['ai_journal', 'ai_journal_totals', 'ai_month_spent'].map((name) => [name, ['staff']] as [string, string[]]),
    // The journal of the assistant as a file (07/12/2026): the Director and the Developer, checked again inside.
    ['ai_journal_export', ['staff']],
    ['keep_done_reminder', []],
    ['keep_filing_proof', []],
    ['litigation_rules', []],
    ...['remittance_core', 'remittance_sources', 'remittance_summary', 'note_settlement'].map((name) => [name, []] as [string, string[]]),
    ...['creditor_decide_plan', 'creditor_upload', 'creditor_deposit'].map((name) => [name, ['partner']] as [string, string[]]),
    ['staff_deposit', ['staff']],
    ...['debtor_file', 'debtor_invoice_file'].map((name) => [name, ['debtor']] as [string, string[]]),
    // « Signer l'échéancier » (question 449): the acceptance without a code is closed.
    ['debtor_accept_plan', []],
    ...['debtor_plan_destinations', 'debtor_plan_code', 'debtor_check_plan_code', 'debtor_sign_plan', 'seal_plan_signature'].map(
      (name) => [name, ['debtor']] as [string, string[]],
    ),
    // The signed PDF shared with the creditor, by the worker alone (question 450).
    ['share_signed_plan', ['worker']],
    ...['debtor_proposed_plan', 'plan_code_contact', 'mask_contact', 'require_plan_seal', 'keep_plan_signature', 'forget_plan_signatures'].map(
      (name) => [name, []] as [string, string[]],
    ),
    ['queue_plan_pdf', []],
    // The reference of an invoice is drawn by whoever writes one (17/12/2026); the statuses follow plans and promises.
    ['new_invoice_reference', ['staff', 'worker']],
    ...['follow_plan', 'follow_promise', 'follow_sending', 'keep_invoice_reference', 'waive_invoice'].map((name) => [name, []] as [string, string[]]),
    // « Annuler le plan », « Modifier le plan » and the months of the mandate (17/12/2026); the follow-up by the worker alone.
    ...['plan_threshold', 'cancel_plan', 'revise_plan', 'discard_plan'].map((name) => [name, ['staff']] as [string, string[]]),
    ...['follow_plans', 'end_passed_promises', 'installment_notices_due', 'queue_installment_notice'].map((name) => [name, ['worker']] as [string, string[]]),
    ...['open_plan', 'plan_coverage', 'plan_days', 'plan_proposed', 'forget_plan_reasons'].map((name) => [name, []] as [string, string[]]),
    ...['money_case', 'issue_receipt', 'follow_allocation', 'check_allocations', 'keep_receipt', 'keep_sending', 'check_cap_override'].map(
      (name) => [name, []] as [string, string[]],
    ),
    // Tools of the migrations.
    ['secure', []],
    ['secure_case_table', []],
    ['append_only', []],
    ['refuse_change', []],
    // Everyone but the pages without any account.
    ...[
      'log',
      'enqueue',
      'staff_role',
      'has_delegation',
      'holds_delegation',
      'partner_creditor',
      'on_behalf_of',
      'actor_kind',
      'actor_label',
      'actor_id',
      'actor_key',
    ].map((name) => [name, ['auth', 'debtor', 'hook', 'partner', 'retention', 'service', 'staff', 'worker']] as [string, string[]]),
  ] as [string, string[]][])('%s: %j', async (name, expected) => {
    expect(await callers(name)).toEqual(expected);
  });

  it('are all listed above, but those that read the context of the caller only', async () => {
    const listed = [
      'add_case_event follow_sending end_passed_promises note_consultation import_case_note assign_cases next_number purge_audit can_read_case can_act_on_case is_claims_officer is_director reads_as_delegate real_role secure secure_case_table append_only refuse_change',
      'log enqueue staff_role has_delegation holds_delegation partner_creditor on_behalf_of actor_kind actor_label actor_id actor_key',
      'purge_sign_ins anonymize_accounts account_of account_of_link dead_link inviter_name resume_session take_attempt clear_attempts subject proved_subject tell_reset',
      'invite_member cancel_invitation hand_over_invitation disable_member enable_member set_member_role change_member set_extension support account_states locked set_delegation open_ticket acts_as_director administers_office',
      'save_secret renew_secret revoke_secret keep_secret save_setting creditor_iban open_debtor note_contact',
      'internal_key first_internal_key renew_internal_key access_code first_access_code renew_access_code storage_keys service_settings maintenance maintenance_end maintenance_state cents_separator legal_notice website receive_contact',
      'create_mailbox refuse_mailbox_request renew_mailbox_password add_mailbox_redirection change_mailbox_redirection remove_mailbox_redirection set_mailbox_auto_reply remove_mailbox_auto_reply ovh_mail_keys record_ovh_mailbox close_found_requests',
      'queue_staff_email my_mailbox handles_mailbox collection_mailbox_password forget_case_messages queue_staff_sms link_sms queue_case_sms sms_partner_key receive_sms access_code_sms keep_letter_link mask_received_text email_linkable link_email mask_received_email debtor_contacts check_message_cap attach_statement billing_creditor attach_billing_document link_email_creditor queue_director_alerts portal_notice_sms lift_sms_stop forward_recipients',
      'portal_officer create_director ticket_reader close_account release_cases digests refuse tell_director end_technical_delegation take_with_substituted open_delegations copy_to_developers require_for_developer plain_name keep_account_history keep_catalogue_scenarios',
      'uuid_v7 setting user_id creditor_id debtor_id only_identifiers audit_params',
      // Questions 396, 430 and 431 (11/12/2026).
      'call_transcript writes_creditor_reports queue_written_report_notices',
      'save_interest_rate remove_interest_rate decide_plan follow_allocation check_allocations record_payment record_payment payment_label change_payment change_debtor_details confirm_debtor_address address_changed taken_invoice_numbers ask_plan money_case issue_receipt keep_receipt share_document file_document sealed_letter may_trash trash_reader trash_refusal trash_document restore_document trashed_documents purge_trash forget_trash change_own_role',
      'import_template cancel_template submit_template review_template add_template remove_template hide_template template_editor',
      'debtor_sign_in resume_debtor_session close_debtor_session debtor_access_alert forget_debtor_access set_code_hmac',
      'own_access_code debtor_upload debtor_message note_debtor_visit read_portal_messages staff_message creditor_decide_plan creditor_upload creditor_deposit staff_deposit',
      'debtor_link ask_code_by_sms firm_payment_settings limited_message firm_rib',
      'gdpr_request gdpr_keeper gdpr_registry gdpr_answer gdpr_export gdpr_erasure gdpr_erase',
      'anonymize_case forget_case forget_debtor erasure_blockers erasure_digest case_writable',
      'note_ai_decision note_ai_report_decision note_report_template_change ai_key ai_spent ai_budget_alert forget_call_lines operations_alert ai_journal ai_journal_totals ai_month_spent planned_contacts sent_contacts service_ready service_key tell_sending_failed hook_secret letter_named hook_alert invalidate_unreachable_contact settle_sending keep_sending check_cap_override keep_done_reminder keep_filing_proof litigation_rules case_exists case_by_siret correct_debtor accept_deposit refuse_deposit remittance_core creditor_payouts creditor_reporting remittance_sources remittance_summary note_settlement remittance_draft validate_remittances mark_remittances_paid remittance_batches remittance_batch',
      'billing_overview billing_statistics billing_print creditor_statement remittance_statement batch_remittance credit_notes save_credit_note_draft delete_credit_note_draft issue_credit_note invoice_lines_left invoice_left invoice_settled_on check_credit_lines',
      // « Honoraires » of the reports (question 201): NULL for whoever does not read the billing.
      'report_fees',
      'queue_scheduled_reports',
      // « Votre rapport mensuel est disponible » (proposition 13): the clock notes the month told.
      'queue_report_notices',
      // The blanks of the records, from the register (23/12/2026).
      'complete_from_register same_company',
      'purge_remittances purge_invoices purge_payments purge_accounting_documents forget_remittances forget_lone_invoices forget_bounced_payments forget_accounting_documents',
      'purge_waiting_files forget_waiting_files purge_old_history forget_case_story forget_old_history',
      'forget_payments forget_invoices invoice_batches accounting_cutoff',
      'referenced_files copied_files',
      'recent_cases note_recent_case',
      // The news of the cases of a colleague away, told to their substitute (question 91).
      'tell_substitute',
      // An address marked as wrong after a bounce or a complaint, told to the colleague in charge of the case (question 226).
      'tell_email_trouble',
      'ai_journal_export',
      'debtor_accept_plan debtor_file debtor_invoice_file queue_plan_pdf',
      // The follow-up of the plans (17/12/2026).
      'plan_threshold cancel_plan revise_plan discard_plan follow_plans installment_notices_due queue_installment_notice open_plan plan_coverage plan_days plan_proposed forget_plan_reasons',
      // « Signer l'échéancier » (question 449).
      'mask_contact plan_code_contact debtor_proposed_plan debtor_plan_destinations debtor_plan_code debtor_check_plan_code debtor_sign_plan seal_plan_signature require_plan_seal keep_plan_signature forget_plan_signatures share_signed_plan',
      'calls_over_cap record_incoming_call take_incoming_call note_incoming_call telephony_ready telephony_key',
      'record_presence colleague_presence',
      'create_service_account renew_service_account revoke_service_account resume_service_account',
      'create_api_key revoke_api_key resume_api_key',
      'dispute_by_call undo_call_dispute lift_dispute hold_case resume_case end_hold',
      'partner_file partner_agreement',
      // « Directeur signataire » (question 378).
      'firm_signer firm_signature_file',
      'remittance_draft_lines partner_document partner_billing remittance_recipients remittance_mail remittance_clawback_list',
      'invoice_lines save_invoice_draft delete_invoice_draft issue_invoice settle_invoice',
      'check_commercial save_commercial_draft delete_billing_draft issue_commercial decide_commercial commercial_overview keep_commercial_issued commercial_print',
      'pin_billing_template pin_commercial_template template_in_service kept_template own_billing_template',
      // The end of Handlebars (15/12/2026).
      'text_template_source template_converter legacy_template_versions convert_template_version archive_template_version tell_templates_archived archived_template_codes',
      'billing_to_freeze frozen_billing_pdf freeze_billing_pdf',
      'my_display save_display',
      // Removals of 10/12/2026.
      'account_unused unused_members remove_member remove_mailbox mailbox_removed',
      'personal_mobiles set_personal_mobile forget_personal_mobile forget_personal_vault my_vault my_vault_secret',
      'tell_insolvency lift_insolvency purge_insolvency_notices restore_insolvency forget_debtor_bodacc',
      'ask_creditor cancel_creditor_request answer_creditor_request forget_creditor_requests',
      'ask_creditor_address withdraw_address_request',
      // The street, the postal code and the city of an imported address (22/12/2026).
      'address_parts separate_address',
      // The written report to a creditor (question 313).
      'note_creditor_report',
      // Letters sent through MySendingBox outside the application (13/12/2026).
      'match_letter_import unmatch_letter_import forget_imported_letter forget_letter_imports name_words street_key',
      // The e-mails of the account of Resend (30/12/2026).
      'add_email_import forget_email_imports',
      // The e-mail addresses once checked by Hunter.io, removed on 19/12/2026.
      'hunter_key hunter_ready unchecked_emails invalidate_checked_contact tell_email_check',
      // « État des services » of the help page (13/12/2026).
      'services_status',
      // Comptabilité (17/12/2026): the commission invoiced apart from the switch-over, and the bank read.
      'settled_day commission_switch one_commission_regime commission_switch_state set_commission_switch prepare_commissions cents_text commission_label commission_draft_lines commission_overview issue_commission reconcile_transfer',
      'bank_overview bank_candidates bank_match bank_unmatch bank_set_scope bank_pending bank_applied bank_not_applied bank_auto_match bank_apply_auto bank_insert bank_import bank_connect bank_disconnect bank_connections_to_follow bank_connection_update tell_bank_consent dedicated_iban gocardless_keys purge_accounting_lines',
      // Pointage des virements sur les factures (18/12/2026).
      'norm_ref invoice_left_before_transfers bank_event bank_rule_inputs bank_rules_to_try bank_rule_match bank_match_invoices bank_reject bank_list bank_unpaid_invoices bank_reconciliation tell_bank_failure purge_bank_match_events',
      // « Commentaires » of a case (17/12/2026).
      'forget_case_comments',
      // « Dossier remis au créancier » (question 485).
      'forget_creditor_files',
      // Statuses and references of the invoices (17/12/2026).
      'new_invoice_reference follow_plan follow_promise keep_invoice_reference waive_invoice',
      // « Identifiant » of the espace (19/12/2026).
      'login_part free_login keep_login staff_account_of set_member_login',
      // The key of the enrichment service in Secrets et clés (19/12/2026).
      'enrichment_key',
      // Société Contacts (22/12/2026).
      'societe_contacts_key societe_contacts_ready ask_secret_test secret_to_test keep_secret_test',
    ].flatMap((names) => names.split(' '));
    const found = await rows<{ proname: string }>(
      "SELECT proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'app' ORDER BY 1",
    );
    expect(found.map((row) => row.proname)).toEqual(listed.sort());
  });

  it('let the definer change a debtor in two functions only (question 138): its policy for the correction trusts them', async () => {
    const found = await rows<{ proname: string }>(
      `SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'app' AND pg_get_userbyid(p.proowner) = 'legarec_definer' AND p.prosrc ~* 'update\\s+public\\.debtors' ORDER BY 1`,
    );
    expect(found.map((row) => row.proname)).toEqual(['correct_debtor', 'open_debtor']);
  });
});

describe('database', () => {
  it('lets nobody connect but the two programs, as the migrations leave it', async () => {
    const [row] = await rows<{ datacl: string }>('SELECT datacl::text FROM pg_database WHERE datname = $1', [inject('template')]);
    // `=Tc/` would be the right of everyone to connect and to create temporary objects.
    expect(row!.datacl).not.toMatch(/[{,]=/u);
    expect(row!.datacl.match(/legarec_(?:app|jobs)=\w+/gu)?.sort()).toEqual(['legarec_app=c', 'legarec_jobs=c']);
  });

  it('stops what runs, waits or stays open for too long', async () => {
    const settings = await rows<{ rolname: string; setting: string[] }>(
      "SELECT rolname, rolconfig AS setting FROM pg_roles WHERE rolname IN ('legarec_app', 'legarec_jobs') ORDER BY 1",
    );
    for (const { setting } of settings)
      for (const name of ['statement_timeout', 'lock_timeout', 'idle_in_transaction_session_timeout'])
        expect(setting.some((value) => value.startsWith(`${name}=`))).toBe(true);
    expect(settings).toHaveLength(2);
  });
});

describe('files of the storage', () => {
  // A column that holds a key of the storage: its files are erased by the sweep (src/platform/storage/sweep.ts) unless
  // `app.referenced_files` reads it. A new one is added to this list AND to the function, in a new migration.
  const HOLDING = [
    'call_recordings.storage_key',
    'creditor_agreements.storage_key',
    'director_signatures.storage_key',
    'documents.storage_key',
    'frozen_billing_pdfs.storage_key',
  ];
  // Columns named like a key that are something else. A new column whose name ends in `key` is put in one list or the other.
  const OTHER_KEYS = ['idempotency_keys.key', 'second_factors.public_key', 'setting_versions.key', 'settings.key', 'task_keys.key', 'task_marks.key'];
  // The whole value, and nothing around it.
  const KEY_CHECK = "'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'";

  it('are held by columns that are all known: named like a key, or checked like one', async () => {
    const found = await rows<{ entry: string; checked: boolean }>(
      `SELECT c.relname || '.' || a.attname AS entry,
         EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'c' AND a.attnum = ANY (k.conkey) AND strpos(pg_get_constraintdef(k.oid), $1) > 0) AS checked
       FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE ${TABLES} AND a.attnum > 0 AND NOT a.attisdropped ORDER BY 1`,
      [KEY_CHECK],
    );
    const named = found.filter(({ entry, checked }) => checked || /(^|_)key$/u.test(entry.split('.')[1]!)).map((row) => row.entry);
    expect(named).toEqual([...HOLDING, ...OTHER_KEYS].sort());
    // A key of the storage is checked as one by the database.
    expect(found.filter((row) => row.checked).map((row) => row.entry)).toEqual(HOLDING);
  });

  it('are all read by the function that tells the sweep which keys a row holds', async () => {
    const [{ source }] = (await rows<{ source: string }>(
      "SELECT p.prosrc AS source FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'app' AND p.proname = 'referenced_files'",
    )) as [{ source: string }];
    const read = [...source.matchAll(/SELECT \w+\.(\w+) FROM public\.(\w+) \w+ WHERE \w+\.(\w+) = ANY \(keys\)/gu)];
    expect(read.every(([, selected, , compared]) => selected === compared)).toBe(true);
    expect(read.map(([, column, table]) => `${table}.${column}`).sort()).toEqual(HOLDING);
    // And the function can read them, whatever the row: nothing narrows what it sees, which would answer « held by no row ».
    for (const entry of HOLDING) {
      const [table, column] = entry.split('.') as [string, string];
      expect(await rows('SELECT has_column_privilege($1, $2, $3, $4) AS granted', ['legarec_definer', table, column, 'SELECT']), entry).toEqual([
        { granted: true },
      ]);
      expect(
        await rows(
          "SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relname = $1 AND 'legarec_definer'::regrole = ANY (p.polroles) AND p.polcmd IN ('*', 'r') AND pg_get_expr(p.polqual, p.polrelid) = 'true'",
          [table],
        ),
        entry,
      ).not.toEqual([]);
      expect(
        await rows(
          "SELECT p.polname FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relname = $1 AND NOT p.polpermissive AND p.polcmd IN ('*', 'r') AND (p.polroles = '{0}' OR 'legarec_definer'::regrole = ANY (p.polroles))",
          [table],
        ),
        entry,
      ).toEqual([]);
    }
  });

  /** The programs of the API that call something, by their path from `src`. */
  const calling = (call: RegExp) =>
    readdirSync(fileURLToPath(new URL('../src', import.meta.url)), { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.startsWith('generated/'))
      .filter((name) => call.test(readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), 'utf8')))
      .sort();

  it('are written by callers that are all known, each one with a row in a column of the list above', () => {
    // A new caller of `Storage.put` keeps its key in a row of HOLDING, or adds its column to HOLDING and to the function.
    expect(calling(/\bstorage\.put\(/u)).toEqual([
      // documents.storage_key, the file prepared for the creditor of a case (question 485)
      'modules/cases/creditor-files.jobs.ts',
      // creditor_agreements.storage_key, the signed mandate agreement (question 198)
      'modules/creditors/agreements.ts',
      // documents.storage_key, by app.debtor_upload
      'modules/debtor-access/portal-messages.ts',
      // documents.storage_key
      'modules/documents/documents.service.ts',
      // documents.storage_key, by app.creditor_upload
      'modules/partners/portal.service.ts',
      // documents.storage_key
      'modules/payments/plans.jobs.ts',
      // documents.storage_key
      'modules/payments/receipts.jobs.ts',
      // documents.storage_key, the signed acknowledgment of a registered letter (question 316)
      'modules/reminders/letter-events.jobs.ts',
      // documents.storage_key, the letter imported from MySendingBox (13/12/2026)
      'modules/reminders/letter-imports.jobs.ts',
      // documents.storage_key, the registered letters (question 210)
      'modules/reminders/letters.jobs.ts',
      // documents.storage_key, the letter joined to an e-mail (Rédaction)
      'modules/reminders/sendings.jobs.ts',
      // frozen_billing_pdfs.storage_key, the PDF of a document of Facturation issued before 15/12/2026 (question 458)
      'modules/remittances/billing-freeze.ts',
      // director_signatures.storage_key, the image of the signature of a Director (question 308)
      'modules/settings/signature.ts',
    ]);
    // Nobody writes to the storage by another way.
    expect(calling(/\.put\(|\bnew (Storage|Folder|Bucket)\(|\.write\(key/u)).toEqual([
      'modules/cases/creditor-files.jobs.ts',
      'modules/creditors/agreements.ts',
      'modules/debtor-access/portal-messages.ts',
      'modules/documents/documents.service.ts',
      'modules/partners/portal.service.ts',
      'modules/payments/plans.jobs.ts',
      'modules/payments/receipts.jobs.ts',
      'modules/reminders/letter-events.jobs.ts',
      'modules/reminders/letter-imports.jobs.ts',
      'modules/reminders/letters.jobs.ts',
      'modules/reminders/sendings.jobs.ts',
      'modules/remittances/billing-freeze.ts',
      'modules/settings/signature.ts',
      'platform/storage/storage.ts',
    ]);
  });

  it('are kept after a restoration by a hold that the purge at once alone sets, and that the command of the sweep alone lifts', () => {
    const DEFINED = 'platform/queue/maintenance.ts';
    expect(calling(/\bholdSweep\(/u)).toEqual(['purge.ts']);
    expect(calling(/\bresumeSweep\(/u)).toEqual(['sweep-files.ts']);
    expect(calling(/orphan-files-(held|resumed)/u)).toEqual([DEFINED]);
    // Erased by the night alone, or by the command with the number that the person was shown.
    expect(calling(/\bsweepFiles\(/u)).toEqual([DEFINED, 'purge.ts', 'sweep-files.ts'].sort());
    expect(calling(/'erase'\)|: 'force'/u)).toEqual([DEFINED, 'sweep-files.ts'].sort());
  });
});

describe('schema', () => {
  const announced = readPrismaSchema(fileURLToPath(new URL('../prisma/schema', import.meta.url)));

  it('has the same tables and columns in Prisma and in the migrations', async () => {
    const columns = await rows<{ relname: string; attname: string; type: string; nullable: boolean }>(`
      SELECT c.relname, a.attname, format_type(a.atttypid, a.atttypmod) AS type, NOT a.attnotnull AS nullable
      FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE ${TABLES} AND a.attnum > 0 AND NOT a.attisdropped`);
    const found: Record<string, Record<string, unknown>> = {};
    for (const { relname, attname, type, nullable } of columns) (found[relname] ??= {})[attname] = { type, nullable };
    expect(announced.tables).toEqual(found);
  });

  it('has the same keys', async () => {
    const keys = await rows<{ relname: string; columns: string[] }>(`
      SELECT c.relname, array_agg(a.attname::text ORDER BY k.position) AS columns
      FROM pg_constraint p JOIN pg_class c ON c.oid = p.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
      CROSS JOIN LATERAL unnest(p.conkey) WITH ORDINALITY AS k(number, position) JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.number
      WHERE ${TABLES} AND p.contype = 'p' GROUP BY c.relname`);
    expect(announced.keys).toEqual(Object.fromEntries(keys.map((row) => [row.relname, row.columns])));
  });

  it('has the same lists of values', async () => {
    const enums = await rows<{ typname: string; labels: string[] }>(
      'SELECT t.typname, array_agg(e.enumlabel::text ORDER BY e.enumsortorder) AS labels FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid GROUP BY t.typname',
    );
    expect(announced.enums).toEqual(Object.fromEntries(enums.map((row) => [row.typname, row.labels])));
  });
});

describe('migrations', () => {
  const directory = fileURLToPath(new URL('../prisma/migrations', import.meta.url));

  it('refuse a database whose rights they cannot close, rather than leave it open', async () => {
    const name = `${inject('testPrefix')}foreign`;
    // As the official image creates it, for its superuser, with just enough rights for the migrations to run.
    await test.admin.query(`CREATE DATABASE ${name}`);
    await test.admin.query(`GRANT CREATE ON DATABASE ${name} TO legarec_owner`);
    const own = new pg.Client({ connectionString: Object.assign(new URL(test.adminUrl), { pathname: `/${name}` }).href });
    await own.connect();
    await own.query('GRANT ALL ON SCHEMA public TO legarec_owner');
    const url = Object.assign(new URL(test.url('owner')), { pathname: `/${name}` });
    await expect(migrate(url.href, directory)).rejects.toThrow(`database ${name} must belong to legarec_owner`);
    // The bootstrap, run in that database, gives it to its owner.
    await own.query(readFileSync(fileURLToPath(new URL('../prisma/bootstrap.sql', import.meta.url)), 'utf8'));
    await own.end();
    expect(await migrate(url.href, directory)).toEqual(readdirSync(directory).filter((entry) => entry !== 'migration_lock.toml'));
    const [row] = await rows<{ datacl: string }>('SELECT datacl::text FROM pg_database WHERE datname = $1', [name]);
    expect(row!.datacl).not.toMatch(/[{,]=/u);
  });

  it('turn the OFFICE delegation into the administrative one of the Developer while the manager holds hers', async () => {
    const name = `${inject('testPrefix')}delegations`;
    await test.admin.query(`CREATE DATABASE ${name} OWNER legarec_owner`);
    const own = new pg.Client({ connectionString: Object.assign(new URL(test.adminUrl), { pathname: `/${name}` }).href });
    await own.connect();
    try {
      await own.query(readFileSync(fileURLToPath(new URL('../prisma/bootstrap.sql', import.meta.url)), 'utf8'));
      // The migrations as production had them on 05/12/2026, before the two delegations.
      const before = mkdtempSync(join(tmpdir(), 'legarec-migrations-'));
      for (const entry of readdirSync(directory).filter((entry) => entry !== 'migration_lock.toml' && entry < '20261205205900')) {
        cpSync(join(directory, entry), join(before, entry), { recursive: true });
      }
      const url = Object.assign(new URL(test.url('owner')), { pathname: `/${name}` }).href;
      await migrate(url, before);
      rmSync(before, { recursive: true });
      const {
        rows: [director],
      } = await own.query<{ id: string }>(
        "INSERT INTO users (role, status, first_name, last_name, email) VALUES ('DIRECTOR', 'ACTIVE', 'Marie', 'Dupont', 'direction@example.test') RETURNING id",
      );
      await own.query('UPDATE delegations SET withdrawn_at = now(), withdrawn_by = $1 WHERE withdrawn_at IS NULL', [director!.id]);
      await own.query("INSERT INTO delegations (kind, granted_by) VALUES ('ADMINISTRATIVE', $1), ('OFFICE', $1), ('TECHNICAL', $1)", [director!.id]);

      expect(await migrate(url, directory)).toEqual(readdirSync(directory).filter((entry) => entry >= '20261205205900' && entry !== 'migration_lock.toml'));
      const { rows: open } = await own.query<{ kind: string; delegate_role: string }>(
        'SELECT kind::text, delegate_role::text FROM delegations WHERE withdrawn_at IS NULL ORDER BY 1, 2',
      );
      expect(open).toEqual([
        { kind: 'ADMINISTRATIVE', delegate_role: 'COLLECTION_MANAGER' },
        { kind: 'ADMINISTRATIVE', delegate_role: 'DEVELOPER' },
        { kind: 'TECHNICAL', delegate_role: 'DEVELOPER' },
      ]);
      const {
        rows: [index],
      } = await own.query<{ definition: string }>("SELECT pg_get_indexdef('delegations_open'::regclass) AS definition");
      expect(index!.definition).toContain('CREATE UNIQUE INDEX delegations_open ON public.delegations USING btree (kind, delegate_role)');
    } finally {
      await own.end();
    }
  });

  it('give a status and a reference to every invoice already there, whatever its case (production, 17/12/2026)', async () => {
    const name = `${inject('testPrefix')}invoices`;
    await test.admin.query(`CREATE DATABASE ${name} OWNER legarec_owner`);
    const own = new pg.Client({ connectionString: Object.assign(new URL(test.adminUrl), { pathname: `/${name}` }).href });
    await own.connect();
    try {
      await own.query(readFileSync(fileURLToPath(new URL('../prisma/bootstrap.sql', import.meta.url)), 'utf8'));
      // The migrations as production had them on 17/12/2026, before the statuses of the invoices.
      const before = mkdtempSync(join(tmpdir(), 'legarec-migrations-'));
      for (const entry of readdirSync(directory).filter((entry) => entry !== 'migration_lock.toml' && entry < '20261217195900')) {
        cpSync(join(directory, entry), join(before, entry), { recursive: true });
      }
      const url = Object.assign(new URL(test.url('owner')), { pathname: `/${name}` }).href;
      await migrate(url, before);
      rmSync(before, { recursive: true });
      // Written as the application wrote them: invoices of a case, paid or not, out of reach of the owner's policies.
      const one = async (sql: string, values: unknown[]) => (await own.query<{ id: string }>(sql, values)).rows[0]!.id;
      const creditor = await one("INSERT INTO creditors (name, siren) VALUES ('Créancier', '900000001') RETURNING id", []);
      const debtor = await one("INSERT INTO debtors (kind, name, siren) VALUES ('COMPANY', 'Débiteur', '800000001') RETURNING id", []);
      const kase = await one("INSERT INTO cases (reference, creditor_id, debtor_id) VALUES ('LGR-2026-00001', $1, $2) RETURNING id", [creditor, debtor]);
      await own.query(
        `INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents, principal_paid_cents)
         VALUES ($1, $2, 'F-1', '2026-09-01', '2026-10-01', 10000, 10000, 0), ($1, $2, 'F-2', '2026-09-01', '2026-10-01', 5000, 5000, 5000)`,
        [kase, creditor],
      );

      expect(await migrate(url, directory)).toContain('20261217200000_invoice_statuses');
      const { rows } = await own.query<{ number: string; state: string; reference: string }>(
        'SELECT number, state::text, reference FROM case_invoices ORDER BY number',
      );
      expect(rows.map(({ number, state }) => [number, state])).toEqual([
        ['F-1', 'TO_PROCESS'],
        ['F-2', 'SETTLED'],
      ]);
      expect(rows.every(({ reference }) => /^LGR-[A-HJKMNP-Z2-9]{8}$/u.test(reference))).toBe(true);
      const { rows: forced } = await own.query<{ relname: string; relforcerowsecurity: boolean }>(
        "SELECT relname, relforcerowsecurity FROM pg_class WHERE relname IN ('case_invoices', 'payment_plans') ORDER BY 1",
      );
      expect(forced).toEqual([
        { relname: 'case_invoices', relforcerowsecurity: true },
        { relname: 'payment_plans', relforcerowsecurity: true },
      ]);
    } finally {
      await own.end();
    }
  });

  it('give each collaborator already there their identifier, in the order they were created (19/12/2026)', async () => {
    const name = `${inject('testPrefix')}logins`;
    await test.admin.query(`CREATE DATABASE ${name} OWNER legarec_owner`);
    const own = new pg.Client({ connectionString: Object.assign(new URL(test.adminUrl), { pathname: `/${name}` }).href });
    await own.connect();
    try {
      await own.query(readFileSync(fileURLToPath(new URL('../prisma/bootstrap.sql', import.meta.url)), 'utf8'));
      // The migrations as production had them on 19/12/2026, before the identifiers.
      const before = mkdtempSync(join(tmpdir(), 'legarec-migrations-'));
      for (const entry of readdirSync(directory).filter((entry) => entry !== 'migration_lock.toml' && entry < '20261219100000')) {
        cpSync(join(directory, entry), join(before, entry), { recursive: true });
      }
      const url = Object.assign(new URL(test.url('owner')), { pathname: `/${name}` }).href;
      await migrate(url, before);
      rmSync(before, { recursive: true });
      const creditor = (await own.query<{ id: string }>("INSERT INTO creditors (name, siren) VALUES ('Créancier', '900000001') RETURNING id")).rows[0]!.id;
      // Created in this order: the second Jean Dupont, typed in capitals, comes after the first one.
      const accounts: [string, string, string, string, string | null, string | null][] = [
        ['DIRECTOR', 'Jean', 'Dupont', 'jd@legarec.fr', null, null],
        ['CLAIMS_OFFICER', 'Jérôme', "D'Arc-Lévêque", 'ja@legarec.fr', null, null],
        ['CLAIMS_OFFICER', 'JEAN', 'DUPONT', 'jd2@legarec.fr', null, null],
        ['CREDITOR', 'Jean', 'Dupont', 'jean@exemple.test', creditor, null],
        ['CLAIMS_OFFICER', 'Ancien', 'collaborateur', 'x@anonyme.invalid', null, 'now()'],
        ['COLLECTION_MANAGER', 'Marie Claire', 'Dupont', 'mc@legarec.fr', null, null],
      ];
      for (const [index, [role, first, last, email, creditorId, anonymized]] of accounts.entries()) {
        await own.query(
          `INSERT INTO users (role, status, first_name, last_name, email, creditor_id, created_at, anonymized_at)
           VALUES ($1, 'ACTIVE', $2, $3, $4, $5, now() - make_interval(mins => $6), ${anonymized ? 'now()' : 'NULL'})`,
          [role, first, last, email, creditorId, 60 - index],
        );
      }

      expect(await migrate(url, directory)).toContain('20261219100000_staff_logins');
      const { rows: logins } = await own.query<{ email: string; login: string | null }>('SELECT email::text, login::text FROM users ORDER BY created_at');
      expect(logins).toEqual([
        { email: 'jd@legarec.fr', login: 'jean.dupont' },
        { email: 'ja@legarec.fr', login: 'jerome.d-arc-leveque' },
        { email: 'jd2@legarec.fr', login: 'jean.dupont2' },
        { email: 'jean@exemple.test', login: null },
        { email: 'x@anonyme.invalid', login: null },
        { email: 'mc@legarec.fr', login: 'marie-claire.dupont' },
      ]);
      // And the next one, created after: the figure that follows.
      const {
        rows: [next],
      } = await own.query<{ login: string }>(
        "INSERT INTO users (role, status, first_name, last_name, email) VALUES ('CLAIMS_OFFICER', 'INVITED', 'Jean', 'Dupont', 'jd3@legarec.fr') RETURNING login::text",
      );
      expect(next).toEqual({ login: 'jean.dupont3' });
      const {
        rows: [forced],
      } = await own.query<{ relforcerowsecurity: boolean }>("SELECT relforcerowsecurity FROM pg_class WHERE relname = 'users'");
      expect(forced).toEqual({ relforcerowsecurity: true });
    } finally {
      await own.end();
    }
  });

  it('run once, and refuse one that changed after it was applied or that is missing', async () => {
    expect(await migrate(test.url('owner'), directory)).toEqual([]);
    await test.admin.query("UPDATE _prisma_migrations SET checksum = 'x'");
    await expect(migrate(test.url('owner'), directory)).rejects.toThrow('changed after it was applied');
    await test.admin.query("UPDATE _prisma_migrations SET migration_name = '20200101000000_gone'");
    await expect(migrate(test.url('owner'), directory)).rejects.toThrow('absent from the code');
  });
});
