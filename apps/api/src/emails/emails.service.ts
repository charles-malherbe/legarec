import {
  AUTOMATIC_SENDER,
  REPLY_ACCEPTED,
  ROLE_LABELS,
  type AutomaticEmail,
  type CreditorRequestContactEmailData,
  type CreditorRequestEmailData,
  type EmailConfig,
  type PlanSignatureCodeEmailData,
  type PlanSignedEmailData,
  type ReportNoticeEmailData,
  type Role,
  type ScheduledReportEmailData,
} from '@legarec/contracts';
import { z } from 'zod';
import { firmIncomplete } from './config';
import type { EmailRenderer } from './renderer';

/** Of the contracts, which Paramètres › Modèles shows too (« E-mails transactionnels »). */
export { AUTOMATIC_SENDER };
export interface AutomaticMessage {
  from: string;
  to: string;
  subject: string;
  html: string;
  replyTo?: string;
}
/** Implemented with Resend by the API; simulated in the tests. */
export interface AutomaticTransport {
  send(message: AutomaticMessage): Promise<void>;
}

/** Automatic e-mails of the kit, sent by Resend from an address that accepts no reply. */
export class EmailsService {
  constructor(
    private readonly renderer: EmailRenderer,
    private readonly transport: AutomaticTransport,
    /** Read again for each message: what the firm changes holds at once. */
    private readonly settings: () => Promise<EmailConfig>,
  ) {}

  async send(name: AutomaticEmail, to: string, data: unknown): Promise<void> {
    await this.transport.send(await this.compose(name, to, data));
  }

  /** Whether a value of the firm is still between brackets: asked of its settings, never of what a message says of a debtor. */
  async firmIncomplete(): Promise<boolean> {
    return firmIncomplete(await this.settings());
  }

  /** The message as it would leave, for whoever sends it another way (a reminder, whose outcome is recorded). */
  async compose(name: AutomaticEmail, to: string, data: unknown): Promise<AutomaticMessage> {
    // One valid address only: no list nor header injection.
    z.email().parse(to);
    const config = await this.settings();
    const { subject, html } = this.renderer.renderAutomatic(name, data, config);
    return { from: AUTOMATIC_SENDER, to, subject, html, ...(REPLY_ACCEPTED.includes(name) ? { replyTo: config.collection_email } : {}) };
  }

  /** A scheduled report to a member of the team, as it would leave (lot U). */
  async composeScheduledReport(to: string, data: ScheduledReportEmailData): Promise<AutomaticMessage> {
    z.email().parse(to);
    const { subject, html } = this.renderer.renderScheduledReport(data, await this.settings());
    return { from: AUTOMATIC_SENDER, to, subject, html };
  }

  /** « Votre rapport mensuel est disponible » to an account of a creditor, as it would leave (proposition 13). */
  async composeReportNotice(to: string, data: ReportNoticeEmailData): Promise<AutomaticMessage> {
    z.email().parse(to);
    const { subject, html } = this.renderer.renderReportNotice(data, await this.settings());
    return { from: AUTOMATIC_SENDER, to, subject, html };
  }

  /** The notice of a request of the firm to an account of a creditor, as it would leave (07/12/2026). */
  async composeCreditorRequest(to: string, data: CreditorRequestEmailData): Promise<AutomaticMessage> {
    z.email().parse(to);
    const { subject, html } = this.renderer.renderCreditorRequest(data, await this.settings());
    return { from: AUTOMATIC_SENDER, to, subject, html };
  }

  /** A request sent by e-mail to the main contact of a creditor without any active account (question 351), as it would leave. */
  async composeCreditorRequestContact(to: string, data: CreditorRequestContactEmailData): Promise<AutomaticMessage> {
    z.email().parse(to);
    const { subject, html } = this.renderer.renderCreditorRequestContact(data, await this.settings());
    return { from: AUTOMATIC_SENDER, to, subject, html };
  }

  /** The code of signature of a plan, asked by its debtor, as it would leave (question 449). */
  async composePlanSignatureCode(to: string, data: PlanSignatureCodeEmailData): Promise<AutomaticMessage> {
    z.email().parse(to);
    const { subject, html } = this.renderer.renderPlanSignatureCode(data, await this.settings());
    return { from: AUTOMATIC_SENDER, to, subject, html };
  }

  /** « Échéancier signé » to the debtor who signed, as it would leave; the signed PDF is joined by the worker (question 449). */
  async composePlanSigned(to: string, data: PlanSignedEmailData): Promise<AutomaticMessage> {
    z.email().parse(to);
    const { subject, html } = this.renderer.renderPlanSigned(data, await this.settings());
    return { from: AUTOMATIC_SENDER, to, subject, html };
  }

  /** The role shown in an invitation always comes from the labels of the application. */
  async inviteStaff(to: string, role: Role, data: { first_name?: string; inviter: string; invitation_url: string; expires_in?: string }): Promise<void> {
    await this.send('staff-invitation', to, {
      recipient: { first_name: data.first_name },
      inviter: { name: data.inviter },
      role_label: ROLE_LABELS[role],
      requires_2fa: role === 'DEVELOPER',
      invitation_url: data.invitation_url,
      expires_in: data.expires_in,
    });
  }
}
