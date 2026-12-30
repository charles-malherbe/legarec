import {
  CONTACT_CLAIM_AGES,
  CONTACT_DEBTOR_KINDS,
  CREDITOR_REQUEST_TOPICS,
  DELEGATION_LABELS,
  exportFileName,
  formatCents,
  PLAN_CODE_MINUTES,
  ROLE_LABELS,
  type EmailConfig,
  type TransactionalEmailId,
} from '@legarec/contracts';
import { directorAlertDescription } from '../modules/auth/auth.jobs';
import { linkUrl } from '../modules/auth/link-tokens';
import { reportNoticeData } from '../modules/partners/report-notices.jobs';
import { remittanceMailData } from '../modules/remittances/remittance-mail.jobs';
import type { Config } from '../platform/config/config';
import { longMoment } from '../platform/format';
import type { EmailRenderer, RenderedEmail } from './renderer';
import { StaffMessagesService } from './staff-messages.service';

/** The portals the links of the demonstration lead to: those of this API, as in the e-mails it sends. */
export type DemonstrationPortals = Pick<Config, 'STAFF_PORTAL_URL' | 'PARTNER_PORTAL_URL' | 'DEBTOR_PORTAL_URL'>;

/**
 * The demonstration of « E-mails transactionnels » (Paramètres › Modèles, 13/12/2026): the fictional case of the previews
 * of the templates (Bâtiplus SAS, debtor of Matériaux Delta, `TEMPLATE_SAMPLES`), its people and its amounts, never a real
 * case, person or address; no access code, a token « exemple » in the links. Not the samples of the kit, which name real
 * companies. Shaped as the senders shape their data, with their helpers where they have one; the firm's values come with
 * `config`.
 */
const REFERENCE = 'LGR-2026-04812';
const CREDITOR = 'Matériaux Delta';
const DEBTOR = 'Bâtiplus SAS';
/** 7 décembre 2026 à 09:42, at Paris: the one moment of the demonstration. */
const MOMENT = new Date('2026-12-07T08:42:17Z');
const money = (cents: number) => formatCents(cents, { decimals: 'always' });
const whole = (cents: number) => formatCents(cents, { decimals: 'never' });
/** 4 monthly installments of 12 362.10 €, the first on 05/01/2027: 49 448.40 €, the total of the case. */
const INSTALLMENT = 1_236_210;
const TOTAL = 4 * INSTALLMENT;
const installments = (count: number, cents: number) =>
  Array.from({ length: count }, (_, index) => ({ number: index + 1, amount: money(cents), due_date: `05/${String(index + 1).padStart(2, '0')}/2027` }));
/** Never sent: the message is only built. */
const NO_MAILBOX = {
  send: () => Promise.reject(new Error('A demonstration never leaves')),
  appendToSent: () => Promise.reject(new Error('A demonstration never leaves')),
};

type Render = (renderer: EmailRenderer, config: EmailConfig, portals: DemonstrationPortals) => Promise<RenderedEmail>;
const automatic =
  (name: Parameters<EmailRenderer['renderAutomatic']>[0], data: (portals: DemonstrationPortals) => unknown): Render =>
  (renderer, config, portals) =>
    renderer.renderAutomatic(name, data(portals), config);

const DEMONSTRATIONS: Record<TransactionalEmailId, Render> = {
  'installment-reminder': automatic('installment-reminder', () => ({
    case: { reference: REFERENCE },
    installment: { amount: money(INSTALLMENT), due_date: '05/01/2027', number: 1 },
    plan: { installment_count: 4 },
  })),
  // The notice of an answer in the debtor space; the proposal of a plan adds its subject and leads to `/espace/echeancier`.
  'debtor-new-message': automatic('debtor-new-message', ({ DEBTOR_PORTAL_URL }) => ({
    action_url: `${DEBTOR_PORTAL_URL}/espace/messages`,
    case: { reference: REFERENCE },
    creditor: { name: CREDITOR },
  })),
  'case-closed': automatic('case-closed', () => ({ case: { reference: REFERENCE, closed_date: '07/12/2026' }, creditor: { name: CREDITOR } })),
  // A code of six digits that opens nothing.
  'plan-signature-code': (renderer, config) =>
    renderer.renderPlanSignatureCode({ code: '042917', minutes: PLAN_CODE_MINUTES, case: { reference: REFERENCE } }, config),
  'plan-signed': (renderer, config, { DEBTOR_PORTAL_URL }) =>
    renderer.renderPlanSigned(
      {
        action_url: DEBTOR_PORTAL_URL,
        case: { reference: REFERENCE },
        creditor: { name: CREDITOR },
        plan: { total: money(TOTAL), count: 4, first_due: '05/01/2027' },
        // `signedAtText` and `SIGNED_FILE_NAME` of the signatures (plan-signatures.jobs.ts).
        signature: { signer: 'Julien Garnier', signed_at: '07/12/2026 à 09:42:17', channel_label: 'par SMS' },
        attachment_name: 'echeancier-signe.pdf',
      },
      config,
    ),
  // Two invoices not yet due, the whole of the case: a template sent by no rule yet (question 466).
  'reminder-0': (renderer, config) =>
    renderer.renderReminderBeforeDue(
      {
        case: { reference: REFERENCE, total_due: money(TOTAL), deadline: '05/01/2027' },
        creditor: { name: CREDITOR },
        debtor: { company_name: DEBTOR, contact_name: 'Julien Garnier' },
        invoices: [
          { number: 'F-2026-0712', issue_date: '05/12/2026', due_date: '05/01/2027', principal: money(3_000_000), total: money(3_000_000) },
          { number: 'F-2026-0713', issue_date: '07/12/2026', due_date: '05/01/2027', principal: money(TOTAL - 3_000_000), total: money(TOTAL - 3_000_000) },
        ],
      },
      config,
    ),
  receipt: automatic('receipt', () => ({
    case: { balance: money(TOTAL - INSTALLMENT), fully_paid: false, reference: REFERENCE },
    creditor: { name: CREDITOR },
    payment: { amount: money(INSTALLMENT), date: '05/01/2027', method_label: 'Virement', reference: 'VIR-2027-0105', subject_to_collection: false },
  })),
  'cheque-bounced': automatic('cheque-bounced', ({ DEBTOR_PORTAL_URL }) => ({
    action_url: DEBTOR_PORTAL_URL,
    case: { balance: money(TOTAL), deadline: '21/12/2026', reference: REFERENCE },
    cheque: { amount: money(INSTALLMENT), number: '4821097', received_date: '02/12/2026', rejection_reason: 'Provision insuffisante' },
  })),
  'installment-missed': automatic('installment-missed', ({ DEBTOR_PORTAL_URL }) => ({
    action_url: DEBTOR_PORTAL_URL,
    case: { balance: money(TOTAL - INSTALLMENT), reference: REFERENCE },
    installment: { amount: money(INSTALLMENT), due_date: '05/02/2027', grace_deadline: '12/02/2027', number: 2 },
    plan: { installment_count: 4 },
  })),
  'payment-plan-decision': automatic('payment-plan-decision', ({ DEBTOR_PORTAL_URL }) => ({
    action_url: DEBTOR_PORTAL_URL,
    case: { balance: money(TOTAL), reference: REFERENCE },
    plan: { approved: true, installments: installments(4, INSTALLMENT), total: money(TOTAL) },
  })),
  'debtor-request-received': automatic('debtor-request-received', ({ DEBTOR_PORTAL_URL }) => ({
    action_url: DEBTOR_PORTAL_URL,
    case: { reference: REFERENCE },
    request: { type_label: 'Demande d’échéancier', submitted_at: longMoment(MOMENT), response_delay: '2 jours ouvrés' },
  })),
  'creditor-invitation': automatic('creditor-invitation', (portals) => ({
    creditor: { name: CREDITOR },
    expires_in: '72 heures',
    invitation_url: linkUrl(portals, 'CREDITOR', 'INVITATION', 'exemple'),
    inviter: { name: 'Camille Laurent' },
    recipient: { first_name: 'Sophie' },
  })),
  'creditor-password-reset': automatic('creditor-password-reset', (portals) => ({
    reset_url: linkUrl(portals, 'CREDITOR', 'RESET', 'exemple'),
    recipient: { first_name: 'Sophie' },
    requested_at: longMoment(MOMENT),
    expires_in: '1 heure',
  })),
  'creditor-request': (renderer, config, { PARTNER_PORTAL_URL }) =>
    renderer.renderCreditorRequest({ action_url: `${PARTNER_PORTAL_URL}/demandes`, recipient: { first_name: 'Sophie' } }, config),
  'creditor-request-contact': (renderer, config) =>
    renderer.renderCreditorRequestContact(
      {
        recipient: { name: 'Sophie Delattre' },
        request: {
          topic: CREDITOR_REQUEST_TOPICS.MISSING_ATTACHMENT,
          text: 'Pourriez-vous nous transmettre le bon de livraison signé de la facture F-2026-0712 ? Le débiteur dit ne pas avoir reçu la marchandise.',
          reference: REFERENCE,
          client_reference: 'MD-0458',
        },
      },
      config,
    ),
  'contact-message': (renderer, config) =>
    renderer.renderContactMessage(
      {
        contact: {
          title: 'nouveau dossier à confier',
          name: 'Sophie Delattre',
          company: CREDITOR,
          email: 'sophie.delattre@client.example',
          phone: '01 23 45 67 89',
          amount: '4 800.00 €',
          claim_age: CONTACT_CLAIM_AGES.FROM_3_TO_12_MONTHS,
          debtor: CONTACT_DEBTOR_KINDS.COMPANY,
          received_at: longMoment(MOMENT),
          message: 'Bonjour,\nTrois factures restent impayées malgré nos rappels. Comment se passe la prise en charge ?',
        },
      },
      config,
    ),
  'creditor-report-available': (renderer, config, { PARTNER_PORTAL_URL }) =>
    renderer.renderReportNotice(reportNoticeData('2026-11', 'Sophie', PARTNER_PORTAL_URL), config),
  // 8 % of commission on one installment collected, VAT at 20 %.
  'remittance-invoice': automatic('remittance-invoice', ({ PARTNER_PORTAL_URL }) =>
    remittanceMailData(
      {
        email: '',
        firstName: 'Sophie',
        creditor: CREDITOR,
        paidOn: '2026-12-05',
        until: '2026-11-30',
        since: '2026-11-01',
        collected: INSTALLMENT,
        fees: 118_676,
        net: INSTALLMENT - 118_676,
        account: 'FR76 •••• •••• 0412',
        invoice: 'FA-2026-0142',
        invoiceNet: 98_897,
        invoiceVat: 19_779,
        invoiceGross: 118_676,
      },
      PARTNER_PORTAL_URL,
    ),
  ),
  'creditor-new-activity': automatic('creditor-new-activity', ({ PARTNER_PORTAL_URL }) => ({
    action_url: `${PARTNER_PORTAL_URL}/dossiers`,
    activity: { author: 'Camille Laurent', date: '07/12/2026', document_name: 'Bon de livraison signé.pdf', is_document: true },
    case: { reference: REFERENCE },
    debtor: { company_name: DEBTOR },
    recipient: { first_name: 'Sophie' },
  })),
  'import-report': automatic('import-report', ({ PARTNER_PORTAL_URL }) => ({
    creditor: { name: CREDITOR },
    import: {
      created: 12,
      date: '07/12/2026',
      errors: [{ line: 14, message: 'Date d’échéance absente' }],
      file_name: 'factures-decembre.csv',
      has_errors: true,
      rejected: 1,
      total_rows: 15,
      updated: 2,
    },
    recipient: { first_name: 'Sophie' },
    report_url: `${PARTNER_PORTAL_URL}/depot`,
  })),
  // 8 monthly installments: beyond the 6 months the firm grants without the creditor.
  'payment-plan-approval-request': automatic('payment-plan-approval-request', ({ PARTNER_PORTAL_URL }) => ({
    approval_url: `${PARTNER_PORTAL_URL}/demandes`,
    case: { balance: money(TOTAL), reference: REFERENCE },
    debtor: { company_name: DEBTOR },
    plan: {
      duration_label: '8 mois',
      first_due_date: '05/01/2027',
      installment_amount: money(TOTAL / 8),
      installment_count: 8,
      last_due_date: '05/08/2027',
    },
    recipient: { first_name: 'Sophie' },
    response_deadline: '14/12/2026',
  })),
  'staff-invitation': automatic('staff-invitation', (portals) => ({
    expires_in: '72 heures',
    invitation_url: linkUrl(portals, 'CLAIMS_OFFICER', 'INVITATION', 'exemple'),
    inviter: { name: 'Marie Dubreuil' },
    recipient: { first_name: 'Hugo' },
    requires_2fa: false,
    role_label: ROLE_LABELS.CLAIMS_OFFICER,
  })),
  'staff-password-reset': automatic('staff-password-reset', (portals) => ({
    reset_url: linkUrl(portals, 'CLAIMS_OFFICER', 'RESET', 'exemple'),
    recipient: { first_name: 'Hugo' },
    requested_at: longMoment(MOMENT),
    expires_in: '1 heure',
  })),
  // An address of the range kept for documentation (RFC 5737).
  'staff-new-device': automatic('staff-new-device', ({ STAFF_PORTAL_URL }) => ({
    device: { name: 'Firefox · Windows', login_at: longMoment(MOMENT), ip: '203.0.113.24' },
    recipient: { first_name: 'Hugo' },
    secure_url: `${STAFF_PORTAL_URL}/compte?onglet=securite`,
  })),
  'staff-2fa-enabled': automatic('staff-2fa-enabled', () => ({
    event: { date: longMoment(MOMENT), method_label: 'Application d’authentification' },
    recipient: { first_name: 'Hugo' },
  })),
  'delegation-changed': automatic('delegation-changed', ({ STAFF_PORTAL_URL }) => ({
    action_url: `${STAFF_PORTAL_URL}/compte`,
    delegation: {
      from_name: 'Marie Dubreuil',
      to_name: 'Camille Laurent',
      scope_label: DELEGATION_LABELS.ADMINISTRATIVE,
      status_label: 'accordée',
      changed_by: 'Marie Dubreuil',
      changed_at: longMoment(MOMENT),
    },
    recipient: { first_name: 'Camille' },
  })),
  'scheduled-report': (renderer, config, { STAFF_PORTAL_URL }) =>
    renderer.renderScheduledReport(
      {
        action_url: `${STAFF_PORTAL_URL}/rapports`,
        recipient: { first_name: 'Marie' },
        report: {
          title: 'Synthèse du mois',
          period_label: 'Novembre 2026 (au 30/11)',
          attachment_name: exportFileName('rapports', '2026-11-30'),
          pdf_name: 'rapport-2026-11-30.pdf',
          items: [
            { label: 'Recouvré', value: whole(4_820_000), sub: '12 paiements' },
            { label: 'Nouvelles créances confiées', value: whole(8_640_000), sub: '31 factures' },
            { label: 'Taux de recouvrement', value: '62 %', sub: '18 factures soldées sur 31' },
            { label: 'Honoraires', value: whole(385_600), sub: '4 factures' },
          ],
        },
      },
      config,
    ),
  // The alert of the Director; a request to the support says « Demande … » and quotes it.
  'ops-alert': automatic('ops-alert', ({ STAFF_PORTAL_URL }) => ({
    alert: {
      title: 'Alerte de sécurité',
      description: directorAlertDescription(1, false),
      service: 'Comptes de l’équipe',
      severity_label: 'Sécurité',
      is_critical: false,
      started_at: longMoment(MOMENT),
      dashboard_url: `${STAFF_PORTAL_URL}/notifications`,
    },
  })),
  'staff-message': (renderer, config) =>
    new StaffMessagesService(renderer, config, NO_MAILBOX).build(
      { firstName: 'Camille', lastName: 'Laurent', role: 'COLLECTION_MANAGER', email: 'cl@legarec.fr', phone: config.phone_href, extension: '101' },
      {
        to: 'j.garnier@batiplus.example',
        subject: `Votre dossier ${REFERENCE}`,
        text: `Bonjour Monsieur Garnier,\n\nNous avons bien reçu votre virement de **${money(INSTALLMENT)}** du 05/01/2027, merci.\n\nLa prochaine échéance, de ${money(INSTALLMENT)}, est due le 05/02/2027.\n\nBien cordialement,`,
        recipientIsDebtor: true,
        caseReference: REFERENCE,
        creditorName: CREDITOR,
      },
    ),
  'notifications-digest': automatic('notifications-digest', ({ STAFF_PORTAL_URL }) => ({
    action_url: `${STAFF_PORTAL_URL}/notifications`,
    digest: {
      count_label: '3 notifications',
      period_label: 'depuis hier',
      items: [
        { title: 'Paiement reçu', description: `Virement de ${money(INSTALLMENT)} de ${DEBTOR}`, case_reference: REFERENCE, date: '07/12/2026' },
        { title: 'Échéancier signé', description: `${DEBTOR} a signé l’échéancier proposé`, case_reference: REFERENCE, date: '07/12/2026' },
        { title: 'Nouvelle pièce', description: 'Bon de livraison signé, déposé par Matériaux Delta', case_reference: REFERENCE, date: '06/12/2026' },
      ],
    },
    recipient: { first_name: 'Camille' },
  })),
  'email-verification': automatic('email-verification', ({ STAFF_PORTAL_URL }) => ({
    expires_in: '24 heures',
    recipient: { email: 'h.benali@exemple.test', first_name: 'Hugo' },
    verification_url: `${STAFF_PORTAL_URL}/verification/exemple`,
  })),
};

/** An e-mail of « E-mails transactionnels », as it leaves with the demonstration and the values of the firm. */
export async function renderDemonstration(
  renderer: EmailRenderer,
  id: TransactionalEmailId,
  config: EmailConfig,
  portals: DemonstrationPortals,
): Promise<RenderedEmail> {
  const { subject, html, text } = await DEMONSTRATIONS[id](renderer, config, portals);
  return { subject, html, text };
}
