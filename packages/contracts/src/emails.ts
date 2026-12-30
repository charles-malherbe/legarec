import { z } from 'zod';
import { accessCode } from './debtorAccess';
import { messageBlock } from './messageText';

/**
 * One schema per e-mail template, deduced from samples.json and from the header of each template.
 * Unknown keys are dropped: `case.access_code` is declared for the three reminders only, so no other template can carry it.
 */
const text = z.string().min(1);
const optional = z.string().optional();
/** The kit's reminders ask for a SIREN: they are for companies only, never for an individual. */
const siren = z.string().regex(/^\d{3} ?\d{3} ?\d{3}$/u);
const count = z.number().int().nonnegative();
/** HTTPS; the portals of a development machine too. */
const url = z.union([z.url({ protocol: /^https$/u }), z.url({ protocol: /^http$/u, hostname: /^localhost$/u })]);
const flag = z.boolean();
/**
 * The case of a reminder: its total, and since the firm's templates (17/12/2026) what it is made of for their « Récapitulatif »:
 * the principal left, the indemnities and the interest when the level claims them (`reminderAmount`).
 */
const reminderCase = z.object({
  access_code: accessCode.optional(),
  deadline: optional,
  reference: text,
  total_due: text,
  principal: optional,
  fees: optional,
  interest: optional,
});
/**
 * The invoices of a reminder, each with what the level claims of it (30/12/2026): the amount billed, what was already paid,
 * the penalties, the indemnity, and its total. Their totals add up to `case.total_due`.
 */
const reminderInvoices = z
  .array(
    z.object({
      due_date: text,
      indemnity: optional,
      interest: optional,
      issue_date: text,
      late_fees: optional,
      number: text,
      paid: optional,
      principal: text,
      total: text,
    }),
  )
  .min(1);

export const emailSchemas = {
  'case-closed': z.object({
    case: z.object({ closed_date: optional, reference: text, total_paid: optional }),
    certificate_url: url.optional(),
    creditor: z.object({ name: text }),
  }),
  'cheque-bounced': z.object({
    action_url: url.optional(),
    case: z.object({ balance: text, deadline: optional, reference: text }),
    cheque: z.object({ amount: text, number: text, received_date: optional, rejection_reason: optional }),
  }),
  'creditor-invitation': z.object({
    creditor: z.object({ name: text }),
    expires_in: optional,
    invitation_url: url,
    inviter: z.object({ name: text }),
    recipient: z.object({ first_name: optional }).optional(),
  }),
  'creditor-new-activity': z.object({
    action_url: url,
    activity: z.object({ author: optional, date: optional, document_name: optional, is_document: flag, subject: optional }),
    case: z.object({ reference: text }),
    debtor: z.object({ company_name: text }),
    recipient: z.object({ first_name: optional }).optional(),
  }),
  'creditor-password-reset': z.object({
    expires_in: optional,
    recipient: z.object({ first_name: optional }).optional(),
    requested_at: optional,
    reset_url: url,
  }),
  'debtor-new-message': z.object({
    action_url: url,
    case: z.object({ reference: text }),
    creditor: z.object({ name: text }),
    message: z.object({ sent_at: optional, subject: optional }).optional(),
  }),
  'debtor-request-received': z.object({
    action_url: url.optional(),
    case: z.object({ reference: text }),
    request: z.object({ reference: optional, response_delay: optional, submitted_at: optional, type_label: text }),
  }),
  'delegation-changed': z.object({
    action_url: url,
    delegation: z.object({
      changed_at: optional,
      changed_by: optional,
      end_date: optional,
      from_name: text,
      scope_label: text,
      start_date: optional,
      status_label: text,
      to_name: text,
    }),
    recipient: z.object({ first_name: optional }).optional(),
  }),
  'email-verification': z.object({
    expires_in: optional,
    recipient: z.object({ email: z.email(), first_name: optional }),
    verification_code: optional,
    verification_url: url,
  }),
  'import-report': z.object({
    creditor: z.object({ name: text }),
    import: z.object({
      created: count,
      date: optional,
      errors: z.array(z.object({ line: count, message: text })).optional(),
      errors_more: count.optional(),
      file_name: text,
      has_errors: flag,
      rejected: count,
      total_rows: count,
      updated: count,
    }),
    recipient: z.object({ first_name: optional }).optional(),
    report_url: url,
  }),
  'installment-missed': z.object({
    action_url: url.optional(),
    case: z.object({ balance: text, reference: text }),
    installment: z.object({ amount: text, due_date: text, grace_deadline: optional, number: count }),
    plan: z.object({ installment_count: count }),
  }),
  'installment-reminder': z.object({
    action_url: url.optional(),
    case: z.object({ reference: text }),
    installment: z.object({ amount: text, balance_after: optional, due_date: text, number: count }),
    plan: z.object({ installment_count: count }),
  }),
  'notifications-digest': z.object({
    action_url: url,
    digest: z.object({
      count_label: optional,
      items: z.array(z.object({ case_reference: optional, date: optional, description: optional, title: text, url: url.optional() })).min(1),
      more_count: count.optional(),
      period_label: optional,
    }),
    recipient: z.object({ first_name: optional }).optional(),
    settings_url: url.optional(),
  }),
  'ops-alert': z.object({
    alert: z.object({
      dashboard_url: url.optional(),
      description: text,
      details: optional,
      environment: optional,
      is_critical: flag,
      metrics: z.array(z.object({ label: text, value: text })).optional(),
      resolved_at: optional,
      runbook_url: url.optional(),
      service: text,
      severity_label: text,
      started_at: text,
      title: text,
    }),
  }),
  'payment-plan-approval-request': z.object({
    approval_url: url,
    case: z.object({ balance: text, reference: text }),
    debtor: z.object({ company_name: text }),
    plan: z.object({
      debtor_comment: optional,
      duration_label: text,
      firm_opinion: optional,
      first_due_date: text,
      installment_amount: text,
      installment_count: count,
      last_due_date: text,
    }),
    recipient: z.object({ first_name: optional }).optional(),
    response_deadline: optional,
  }),
  'payment-plan-decision': z.object({
    action_url: url.optional(),
    case: z.object({ balance: text, deadline: optional, reference: text }),
    plan: z.object({
      approved: flag,
      installments: z.array(z.object({ amount: text, due_date: text, number: count })).min(1),
      refusal_reason: optional,
      total: optional,
    }),
  }),
  receipt: z.object({
    case: z.object({ balance: text, fully_paid: flag, reference: text }),
    creditor: z.object({ name: text }),
    payment: z.object({ amount: text, date: text, method_label: text, reference: optional, subject_to_collection: flag }),
    receipt_url: url.optional(),
  }),
  'reminder-1': z.object({
    case: reminderCase,
    creditor: z.object({ establishment: optional, name: text }),
    debtor: z.object({ company_name: text, contact_name: optional, siren }),
    invoices: reminderInvoices,
  }),
  'reminder-2': z.object({
    case: reminderCase,
    creditor: z.object({ establishment: optional, name: text }),
    debtor: z.object({ company_name: text, contact_name: optional, siren }),
    invoices: reminderInvoices,
  }),
  'reminder-3': z.object({
    case: reminderCase,
    creditor: z.object({ establishment: optional, name: text }),
    debtor: z.object({ company_name: text, contact_name: optional, siren }),
    invoices: reminderInvoices,
  }),
  'remittance-invoice': z.object({
    creditor: z.object({ name: text }),
    invoice: z.object({ amount_excl_tax: text, amount_incl_tax: text, number: text, settled_by_offset: flag, vat: text }),
    invoice_url: url,
    lines: z.array(z.object({ case_reference: text, collected: text, debtor_name: text, net: text })).optional(),
    lines_more: count.optional(),
    recipient: z.object({ first_name: optional }).optional(),
    remittance: z.object({ bank_account: optional, collected: text, date: text, fees: text, net_amount: text, period: optional, reference: text }),
    statement_url: url.optional(),
  }),
  'staff-2fa-enabled': z.object({
    event: z.object({ date: text, ip: optional, method_label: optional }),
    recipient: z.object({ first_name: optional }).optional(),
  }),
  'staff-invitation': z.object({
    expires_in: optional,
    invitation_url: url,
    inviter: z.object({ name: text }),
    recipient: z.object({ first_name: optional }).optional(),
    requires_2fa: flag,
    role_label: optional,
  }),
  'staff-new-device': z.object({
    device: z.object({ browser: optional, ip: optional, location: optional, login_at: text, name: optional }),
    recipient: z.object({ first_name: optional }).optional(),
    secure_url: url.optional(),
  }),
  'staff-password-reset': z.object({ expires_in: optional, recipient: z.object({ first_name: optional }).optional(), requested_at: optional, reset_url: url }),
} as const;

export type AutomaticEmail = keyof typeof emailSchemas;
export const AUTOMATIC_EMAILS = Object.keys(emailSchemas) as AutomaticEmail[];
/** The data of an automatic e-mail once read by its schema: what its template receives. */
export type AutomaticEmailData<Name extends AutomaticEmail> = z.infer<(typeof emailSchemas)[Name]>;
/** Only these e-mails accept replies, sent to the shared mailbox. */
export const REPLY_ACCEPTED: readonly AutomaticEmail[] = ['reminder-1', 'reminder-2', 'reminder-3'];

/** Message written by an employee, sent from their own OVH mailbox. */
export const staffMessage = z.object({
  message: z.object({ subject: text, preview: optional, blocks: z.array(messageBlock).min(1).max(100), closing: optional }),
  case: z.object({ reference: text }).optional(),
  creditor: z.object({ name: text }).optional(),
  debtor_recipient: z.boolean(),
  sender: z.object({
    full_name: text,
    job_title: optional,
    email: z.email(),
    phone: optional,
    phone_href: optional,
    extension: z
      .string()
      .regex(/^\d{1,6}$/u)
      .optional(),
  }),
});
export type StaffMessageData = z.infer<typeof staffMessage>;

/** Configuration of the firm, read by the API from its environment or its settings. */
export const emailConfig = z.object({
  firm_name: text,
  firm_tagline: optional,
  logo_url: url.optional(),
  logo_width: z.number().int().optional(),
  logo_dark_url: url.optional(),
  firm_siren: text,
  phone: text,
  phone_href: text,
  collection_email: z.email(),
  support_email: z.email(),
  portal_url: url,
  portal_label: text,
  account_holder: text,
  bank_name: optional,
  iban: text,
  bic: text,
  cheque_payee: text,
  cheque_address: text,
  plan_approval_threshold: text,
  firm_address: text,
  website_url: url,
  website_label: text,
});
export type EmailConfig = z.infer<typeof emailConfig>;
/** The values of the firm every e-mail may name: `{{config.firm_name}}`… (offered by the editor of the espace, 14/12/2026). */
export const EMAIL_CONFIG_FIELDS = Object.keys(emailConfig.shape).map((key) => `config.${key}`);

/**
 * Scheduled report of « Rapports », to a member of the team (lot U): an addition outside the kit, on its layout, by Resend.
 * The figures of the period, as the recipient's rights read them; the PDF of the charte and the CSV are attached
 * (question 253, 07/12/2026). Nothing of a debtor.
 */
export const scheduledReportEmail = z.object({
  action_url: url,
  recipient: z.object({ first_name: optional }).optional(),
  report: z.object({
    title: text,
    period_label: text,
    attachment_name: text,
    pdf_name: text,
    items: z
      .array(z.object({ label: text, value: text, sub: optional }))
      .min(1)
      .max(12),
  }),
});
export type ScheduledReportEmailData = z.infer<typeof scheduledReportEmail>;

/**
 * « Votre rapport mensuel est disponible » (proposition 13, question 259), to an account of a creditor on the reporting day
 * of its mandate: an addition outside the kit, on its layout, by Resend. The month and its dates only: no attachment, no
 * figure, nothing of a debtor; the report waits in « Relevés et rapports » of the creditors' space.
 */
export const reportNoticeEmail = z.object({
  action_url: url,
  recipient: z.object({ first_name: optional }).optional(),
  report: z.object({ month_label: text, period_label: text }),
});
export type ReportNoticeEmailData = z.infer<typeof reportNoticeEmail>;

/**
 * « Une demande du cabinet vous attend » (07/12/2026): to each account of the creditor's space when the firm asks it
 * something from a case. An addition outside the kit, on its layout, by Resend. Neither the case, nor the debtor, nor what
 * is asked: the request is read in the tab « Demandes » only.
 */
export const creditorRequestEmail = z.object({
  action_url: url,
  recipient: z.object({ first_name: optional }).optional(),
});
export type CreditorRequestEmailData = z.infer<typeof creditorRequestEmail>;

/**
 * A request of the firm sent by e-mail to the main contact of a creditor whose space has no active account (question 351):
 * an addition outside the kit, on its layout, by Resend. The request itself (its topic and its text), the reference of the
 * case and the creditor's own reference; nothing else of the debtor, and no link: the creditor answers to the firm by
 * e-mail or by telephone.
 */
export const creditorRequestContactEmail = z.object({
  recipient: z.object({ name: optional }).optional(),
  request: z.object({
    topic: text,
    text: z.string().trim().min(1).max(5000),
    reference: text,
    client_reference: optional,
  }),
});
export type CreditorRequestContactEmailData = z.infer<typeof creditorRequestContactEmail>;

/**
 * A message of the contact form of www.legarec.fr (request of the user, 26/12/2026), to the firm itself: an addition outside
 * the kit, on its layout, by Resend. The answer goes to the visitor (reply-to), whose address is in the body, never in the
 * subject.
 */
export const contactMessageEmail = z.object({
  contact: z.object({
    title: text,
    name: text,
    company: optional,
    email: z.email(),
    phone: optional,
    amount: optional,
    claim_age: optional,
    debtor: optional,
    reason: optional,
    reference: optional,
    received_at: text,
    message: z.string().trim().min(1).max(5000),
  }),
});
export type ContactMessageEmailData = z.infer<typeof contactMessageEmail>;

/**
 * The code of signature of a plan, asked by its debtor (question 449): an addition outside the kit, on its layout, by
 * Resend. The code and how long it holds; the reference of the case; no link.
 */
export const planSignatureCodeEmail = z.object({
  code: z.string().regex(/^\d{6}$/u),
  minutes: count,
  case: z.object({ reference: text }),
});
export type PlanSignatureCodeEmailData = z.infer<typeof planSignatureCodeEmail>;

/**
 * « Échéancier signé » (question 449): the confirmation of a signature, to the debtor, with the signed PDF joined. An
 * addition outside the kit, on its layout, by Resend. No code, no personal link: the button opens the debtor space.
 */
export const planSignedEmail = z.object({
  action_url: url,
  case: z.object({ reference: text }),
  creditor: z.object({ name: text }),
  plan: z.object({ total: text, count, first_due: text }),
  signature: z.object({ signer: text, signed_at: text, channel_label: text }),
  attachment_name: text,
});
export type PlanSignedEmailData = z.infer<typeof planSignedEmail>;

/**
 * « Rappel avant échéance » (reminder-0, the firm's templates of 17/12/2026): the invoices of a case before their due date.
 * A template only: no rule sends it yet (question 466). Neither the access code nor the debtor space: the case is not yet
 * in recovery.
 */
export const reminderBeforeDueEmail = z.object({
  case: z.object({ deadline: optional, reference: text, total_due: text }),
  creditor: z.object({ name: text }),
  debtor: z.object({ company_name: text, contact_name: optional }),
  invoices: z.array(z.object({ due_date: text, issue_date: text, number: text, principal: optional, total: text })).min(1),
});
export type ReminderBeforeDueEmailData = z.infer<typeof reminderBeforeDueEmail>;
