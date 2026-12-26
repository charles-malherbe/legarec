import {
  AUTOMATIC_SENDER,
  REPLY_ACCEPTED,
  ROLE_LABELS,
  type AutomaticEmail,
  type ContactMessageEmailData,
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
import type { EmailRenderer, EmailVersions } from './renderer';

/** Of the contracts, which Paramètres › Modèles shows too (« E-mails transactionnels »). */
export { AUTOMATIC_SENDER };
export interface AutomaticMessage {
  from: string;
  to: string;
  subject: string;
  html: string;
  /** The text part of the same message, for the clients that do not read HTML. */
  text: string;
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
    /** The versions the firm published (lot H3), read again for each message too; none, the files of the kit. */
    private readonly versions: () => Promise<EmailVersions> = () => Promise.resolve({}),
  ) {}

  /** The kit with the versions in service now. */
  private async current(): Promise<EmailRenderer> {
    return this.renderer.using(await this.versions());
  }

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
    const { subject, html, text } = await (await this.current()).renderAutomatic(name, data, config);
    return { from: AUTOMATIC_SENDER, to, subject, html, text, ...(REPLY_ACCEPTED.includes(name) ? { replyTo: config.collection_email } : {}) };
  }

  /** A scheduled report to a member of the team, as it would leave (lot U). */
  async composeScheduledReport(to: string, data: ScheduledReportEmailData): Promise<AutomaticMessage> {
    z.email().parse(to);
    const { subject, html, text } = await (await this.current()).renderScheduledReport(data, await this.settings());
    return { from: AUTOMATIC_SENDER, to, subject, html, text };
  }

  /** « Votre rapport mensuel est disponible » to an account of a creditor, as it would leave (proposition 13). */
  async composeReportNotice(to: string, data: ReportNoticeEmailData): Promise<AutomaticMessage> {
    z.email().parse(to);
    const { subject, html, text } = await (await this.current()).renderReportNotice(data, await this.settings());
    return { from: AUTOMATIC_SENDER, to, subject, html, text };
  }

  /** The notice of a request of the firm to an account of a creditor, as it would leave (07/12/2026). */
  async composeCreditorRequest(to: string, data: CreditorRequestEmailData): Promise<AutomaticMessage> {
    z.email().parse(to);
    const { subject, html, text } = await (await this.current()).renderCreditorRequest(data, await this.settings());
    return { from: AUTOMATIC_SENDER, to, subject, html, text };
  }

  /** A request sent by e-mail to the main contact of a creditor without any active account (question 351), as it would leave. */
  async composeCreditorRequestContact(to: string, data: CreditorRequestContactEmailData): Promise<AutomaticMessage> {
    z.email().parse(to);
    const { subject, html, text } = await (await this.current()).renderCreditorRequestContact(data, await this.settings());
    return { from: AUTOMATIC_SENDER, to, subject, html, text };
  }

  /** A message of the form of the public site, to the firm: its answer goes to the visitor (26/12/2026). */
  async composeContactMessage(to: string, data: ContactMessageEmailData): Promise<AutomaticMessage> {
    z.email().parse(to);
    const replyTo = z.email().parse(data.contact.email);
    const { subject, html, text } = await (await this.current()).renderContactMessage(data, await this.settings());
    return { from: AUTOMATIC_SENDER, to, subject, html, text, replyTo };
  }

  /** The code of signature of a plan, asked by its debtor, as it would leave (question 449). */
  async composePlanSignatureCode(to: string, data: PlanSignatureCodeEmailData): Promise<AutomaticMessage> {
    z.email().parse(to);
    const { subject, html, text } = await (await this.current()).renderPlanSignatureCode(data, await this.settings());
    return { from: AUTOMATIC_SENDER, to, subject, html, text };
  }

  /** « Échéancier signé » to the debtor who signed, as it would leave; the signed PDF is joined by the worker (question 449). */
  async composePlanSigned(to: string, data: PlanSignedEmailData): Promise<AutomaticMessage> {
    z.email().parse(to);
    const { subject, html, text } = await (await this.current()).renderPlanSigned(data, await this.settings());
    return { from: AUTOMATIC_SENDER, to, subject, html, text };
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
