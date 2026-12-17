import { emailSchemas, type EmailConfig } from '@legarec/contracts';
import { createElement, type FunctionComponent, type ReactElement } from 'react';
import { oneLine, type EmailBuilder } from './define';
import * as caseClosed from './firm/emails/case-closed';
import * as chequeBounced from './firm/emails/cheque-bounced';
import * as creditorInvitation from './firm/emails/creditor-invitation';
import * as creditorNewActivity from './firm/emails/creditor-new-activity';
import * as creditorPasswordReset from './firm/emails/creditor-password-reset';
import * as debtorNewMessage from './firm/emails/debtor-new-message';
import * as debtorRequestReceived from './firm/emails/debtor-request-received';
import * as delegationChanged from './firm/emails/delegation-changed';
import * as emailVerification from './firm/emails/email-verification';
import * as importReport from './firm/emails/import-report';
import * as installmentMissed from './firm/emails/installment-missed';
import * as installmentReminder from './firm/emails/installment-reminder';
import * as notificationsDigest from './firm/emails/notifications-digest';
import * as opsAlert from './firm/emails/ops-alert';
import * as paymentPlanApprovalRequest from './firm/emails/payment-plan-approval-request';
import * as paymentPlanDecision from './firm/emails/payment-plan-decision';
import * as receipt from './firm/emails/receipt';
import * as remittanceInvoice from './firm/emails/remittance-invoice';
import * as staff2faEnabled from './firm/emails/staff-2fa-enabled';
import * as staffInvitation from './firm/emails/staff-invitation';
import * as staffNewDevice from './firm/emails/staff-new-device';
import * as staffPasswordReset from './firm/emails/staff-password-reset';

/** A template of the firm (`firm/emails/*.tsx`): its component, its subject, both reading the same props. */
export interface FirmTemplate<Props> {
  default: (props: Props) => ReactElement;
  subject: (props: Props) => string;
}

/**
 * An e-mail written by the firm: its data read by its schema (unknown keys dropped), turned into the props of the firm's
 * component, its subject on one line (a header, never HTML).
 */
export function firmEmail<Data, Props extends object>(
  schema: { parse(value: unknown): Data },
  template: FirmTemplate<Props>,
  props: (data: Data, config: EmailConfig) => Props,
): EmailBuilder {
  return (input, config) => {
    const given = props(schema.parse(input), config);
    return { subject: oneLine(template.subject(given)), element: createElement(template.default as FunctionComponent<Props>, given) };
  };
}

/** The 22 e-mails of the application: the firm kept the names and the shape of the kit's data, `config` beside them. */
const withConfig = <Data extends object>(data: Data, config: EmailConfig) => ({ ...data, config });

export const KIT_EMAILS = {
  'case-closed': firmEmail(emailSchemas['case-closed'], caseClosed, withConfig),
  'cheque-bounced': firmEmail(emailSchemas['cheque-bounced'], chequeBounced, withConfig),
  'creditor-invitation': firmEmail(emailSchemas['creditor-invitation'], creditorInvitation, withConfig),
  'creditor-new-activity': firmEmail(emailSchemas['creditor-new-activity'], creditorNewActivity, withConfig),
  'creditor-password-reset': firmEmail(emailSchemas['creditor-password-reset'], creditorPasswordReset, withConfig),
  'debtor-new-message': firmEmail(emailSchemas['debtor-new-message'], debtorNewMessage, withConfig),
  'debtor-request-received': firmEmail(emailSchemas['debtor-request-received'], debtorRequestReceived, withConfig),
  'delegation-changed': firmEmail(emailSchemas['delegation-changed'], delegationChanged, withConfig),
  'email-verification': firmEmail(emailSchemas['email-verification'], emailVerification, withConfig),
  'import-report': firmEmail(emailSchemas['import-report'], importReport, withConfig),
  'installment-missed': firmEmail(emailSchemas['installment-missed'], installmentMissed, withConfig),
  'installment-reminder': firmEmail(emailSchemas['installment-reminder'], installmentReminder, withConfig),
  'notifications-digest': firmEmail(emailSchemas['notifications-digest'], notificationsDigest, withConfig),
  'ops-alert': firmEmail(emailSchemas['ops-alert'], opsAlert, withConfig),
  'payment-plan-approval-request': firmEmail(emailSchemas['payment-plan-approval-request'], paymentPlanApprovalRequest, withConfig),
  'payment-plan-decision': firmEmail(emailSchemas['payment-plan-decision'], paymentPlanDecision, withConfig),
  receipt: firmEmail(emailSchemas['receipt'], receipt, withConfig),
  'remittance-invoice': firmEmail(emailSchemas['remittance-invoice'], remittanceInvoice, withConfig),
  'staff-2fa-enabled': firmEmail(emailSchemas['staff-2fa-enabled'], staff2faEnabled, withConfig),
  'staff-invitation': firmEmail(emailSchemas['staff-invitation'], staffInvitation, withConfig),
  'staff-new-device': firmEmail(emailSchemas['staff-new-device'], staffNewDevice, withConfig),
  'staff-password-reset': firmEmail(emailSchemas['staff-password-reset'], staffPasswordReset, withConfig),
};
