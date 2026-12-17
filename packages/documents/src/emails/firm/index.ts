import { createElement, type ReactElement } from 'react';
import type { RecoveryData } from './components/recovery-email';
import { renderToEmail } from './render';

import * as caseClosed from './emails/case-closed';
import * as chequeBounced from './emails/cheque-bounced';
import * as creditorInvitation from './emails/creditor-invitation';
import * as creditorNewActivity from './emails/creditor-new-activity';
import * as creditorPasswordReset from './emails/creditor-password-reset';
import * as debtorNewMessage from './emails/debtor-new-message';
import * as debtorRequestReceived from './emails/debtor-request-received';
import * as delegationChanged from './emails/delegation-changed';
import * as emailVerification from './emails/email-verification';
import * as importReport from './emails/import-report';
import * as installmentMissed from './emails/installment-missed';
import * as installmentReminder from './emails/installment-reminder';
import * as notificationsDigest from './emails/notifications-digest';
import * as opsAlert from './emails/ops-alert';
import * as paymentPlanApprovalRequest from './emails/payment-plan-approval-request';
import * as paymentPlanDecision from './emails/payment-plan-decision';
import * as receipt from './emails/receipt';
import * as reminder0 from './emails/reminder-0';
import * as reminder1 from './emails/reminder-1';
import * as reminder2 from './emails/reminder-2';
import * as reminder3 from './emails/reminder-3';
import * as remittanceInvoice from './emails/remittance-invoice';
import * as staff2faEnabled from './emails/staff-2fa-enabled';
import * as staffInvitation from './emails/staff-invitation';
import * as staffNewDevice from './emails/staff-new-device';
import * as staffPasswordReset from './emails/staff-password-reset';

/** Les 26 e-mails, sous les noms des anciens fichiers .hbs. */
const templates = {
  'case-closed': caseClosed,
  'cheque-bounced': chequeBounced,
  'creditor-invitation': creditorInvitation,
  'creditor-new-activity': creditorNewActivity,
  'creditor-password-reset': creditorPasswordReset,
  'debtor-new-message': debtorNewMessage,
  'debtor-request-received': debtorRequestReceived,
  'delegation-changed': delegationChanged,
  'email-verification': emailVerification,
  'import-report': importReport,
  'installment-missed': installmentMissed,
  'installment-reminder': installmentReminder,
  'notifications-digest': notificationsDigest,
  'ops-alert': opsAlert,
  'payment-plan-approval-request': paymentPlanApprovalRequest,
  'payment-plan-decision': paymentPlanDecision,
  receipt,
  'reminder-0': reminder0,
  'reminder-1': reminder1,
  'reminder-2': reminder2,
  'reminder-3': reminder3,
  'remittance-invoice': remittanceInvoice,
  'staff-2fa-enabled': staff2faEnabled,
  'staff-invitation': staffInvitation,
  'staff-new-device': staffNewDevice,
  'staff-password-reset': staffPasswordReset,
} as const;

export type EmailName = keyof typeof templates;

/** Données attendues par un e-mail. Les e-mails de l'application incluent `config`. */
export type EmailProps<N extends EmailName> = Parameters<(typeof templates)[N]['default']>[0];

/** Rappel avant échéance et relances : ils invitent à répondre, à l'adresse du cabinet. */
const RECOVERY_EMAILS: ReadonlySet<EmailName> = new Set(['reminder-0', 'reminder-1', 'reminder-2', 'reminder-3']);

export const emailNames = Object.keys(templates) as EmailName[];

export interface RenderedEmail {
  subject: string;
  html: string;
  /** Version texte, à envoyer avec le HTML (meilleure délivrabilité). */
  text: string;
  /** Adresse de réponse : définie pour les relances (cabinet.email), absente sinon. */
  replyTo?: string;
}

/**
 * Rend un e-mail : objet, HTML et texte, prêts pour `resend.emails.send()`.
 *
 * @example
 * const email = await renderEmail('receipt', { ...data, config });
 * await resend.emails.send({ from, to, ...email });
 */
export async function renderEmail<N extends EmailName>(name: N, props: EmailProps<N>): Promise<RenderedEmail> {
  const template = templates[name] as unknown as {
    default: (p: EmailProps<N>) => ReactElement;
    subject: (p: EmailProps<N>) => string;
  };
  const { html, text } = await renderToEmail(createElement(template.default, props));
  const rendered: RenderedEmail = { subject: template.subject(props), html, text };
  if (RECOVERY_EMAILS.has(name)) rendered.replyTo = (props as RecoveryData).cabinet.email;
  return rendered;
}

export { exampleConfig, type FirmConfig } from './config';
export type { RecoveryData } from './components/recovery-email';
export { MentionsRecouvrement } from './components/signoffs';
export { renderToEmail } from './render';

export type { CaseClosedProps } from './emails/case-closed';
export type { ChequeBouncedProps } from './emails/cheque-bounced';
export type { CreditorInvitationProps } from './emails/creditor-invitation';
export type { CreditorNewActivityProps } from './emails/creditor-new-activity';
export type { CreditorPasswordResetProps } from './emails/creditor-password-reset';
export type { DebtorNewMessageProps } from './emails/debtor-new-message';
export type { DebtorRequestReceivedProps } from './emails/debtor-request-received';
export type { DelegationChangedProps } from './emails/delegation-changed';
export type { EmailVerificationProps } from './emails/email-verification';
export type { ImportReportProps } from './emails/import-report';
export type { InstallmentMissedProps } from './emails/installment-missed';
export type { InstallmentReminderProps } from './emails/installment-reminder';
export type { NotificationsDigestProps } from './emails/notifications-digest';
export type { OpsAlertProps } from './emails/ops-alert';
export type { PaymentPlanApprovalRequestProps } from './emails/payment-plan-approval-request';
export type { PaymentPlanDecisionProps } from './emails/payment-plan-decision';
export type { ReceiptProps } from './emails/receipt';
export type { Reminder0Props } from './emails/reminder-0';
export type { Reminder1Props } from './emails/reminder-1';
export type { Reminder2Props } from './emails/reminder-2';
export type { Reminder3Props } from './emails/reminder-3';
export type { RemittanceInvoiceProps } from './emails/remittance-invoice';
export type { Staff2faEnabledProps } from './emails/staff-2fa-enabled';
export type { StaffInvitationProps } from './emails/staff-invitation';
export type { StaffNewDeviceProps } from './emails/staff-new-device';
export type { StaffPasswordResetProps } from './emails/staff-password-reset';
