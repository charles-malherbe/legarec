import {
  emailSchemas,
  reminderBeforeDueEmail,
  sirenText,
  type AutomaticEmailData,
  type EmailConfig,
  type ReminderBeforeDueEmailData,
} from '@legarec/contracts';
import { firmEmail } from './kit';
import { FirmPaymentMethods } from './firm/components/app-email';
import { Button, DetailsTable } from './firm/components/blocks';
import { FirmHeader, RecoveryLogo } from './firm/components/header';
import type { RecoveryData } from './firm/components/recovery-email';
import { A, Eyebrow, P } from './firm/components/text';
import * as reminder0 from './firm/emails/reminder-0';
import * as reminder1 from './firm/emails/reminder-1';
import * as reminder2 from './firm/emails/reminder-2';
import * as reminder3 from './firm/emails/reminder-3';
import { colors } from './firm/theme';
import { Mentions } from './mentions';

/**
 * The reminders, as the firm wrote them (17/12/2026, then its archive of 30/12/2026: each invoice with its own amounts), fed from what the sendings give (`sendings.jobs.ts`): the firm's
 * merge fields (`cabinet.*`, `debiteur.*`…) read from the case and from the settings. Legarec adds the block of the debtor
 * space with the access code (reminders 1 to 3 only), and gives no payment link: no « Payer » button, payment by cheque and
 * transfer only.
 */
type Reminder = AutomaticEmailData<'reminder-1'>;

/**
 * « VOTRE ESPACE DE PAIEMENT » (30/12/2026): the button to the debtor space, in the colour of the level, and how to sign in. The
 * code is written beside it, never in the address: a message forwarded or a history would open the case.
 */
function Portal({ data, config, color }: { data: Reminder; config: EmailConfig; color: string }) {
  const code = data.case.access_code;
  const portal = (
    <A href={config.portal_url} variant="bold">
      {config.portal_label}
    </A>
  );
  return (
    <>
      <Eyebrow mt={0}>VOTRE ESPACE DE PAIEMENT</Eyebrow>
      {code ? (
        <P>Consultez votre dossier et réglez-le par virement ou par chèque sur {portal}, en vous identifiant avec votre SIREN et votre code de paiement :</P>
      ) : (
        <P>
          Consultez votre dossier et réglez-le par virement ou par chèque sur {portal}, en vous identifiant avec votre SIREN. Votre code de paiement vous est
          communiqué sur simple demande au{' '}
          <A href={`tel:${config.phone_href}`} variant="phone">
            {config.phone}
          </A>{' '}
          ou à <A href={`mailto:${config.collection_email}`}>{config.collection_email}</A>.
        </P>
      )}
      <DetailsTable
        rows={[
          { label: 'SIREN', value: sirenText(data.debtor.siren) },
          { label: 'Code de paiement', value: code, show: Boolean(code) },
        ]}
      />
      <Button href={config.portal_url} color={color}>
        Accéder à mon dossier et régler
      </Button>
    </>
  );
}

/** What every reminder says of the firm and of the case, from the data of the sendings and the settings. */
function recovery(data: Reminder | ReminderBeforeDueEmailData, config: EmailConfig, factures: RecoveryData['creance']['factures']): RecoveryData {
  return {
    cabinet: {
      nom: config.firm_name,
      adresse: config.firm_address,
      telephone: config.phone,
      telephone_lien: config.phone_href,
      email: config.collection_email,
      siren: config.firm_siren,
    },
    debiteur: { raison_sociale: data.debtor.company_name, contact: data.debtor.contact_name },
    creancier: { nom: data.creditor.name, etablissement: 'establishment' in data.creditor ? data.creditor.establishment : null },
    dossier: { reference: data.case.reference },
    date: { limite: data.case.deadline },
    creance: { total: data.case.total_due, factures },
    // Never a payment link: the firm's template shows « Payer » only with one (CLAUDE.md: cheque and transfer only).
    paiement: { iban: config.iban },
    mentions: <Mentions />,
    header: config.logo_url ? <RecoveryLogo alt={config.firm_name} src={config.logo_url} /> : <FirmHeader config={config} />,
    paymentMethods: <FirmPaymentMethods config={config} reference={data.case.reference} />,
  };
}

/** The colour of each level's button: that of the firm's accent of the level. */
const LEVELS = {
  'reminder-1': { template: reminder1, color: colors.navy },
  'reminder-2': { template: reminder2, color: colors.orange },
  'reminder-3': { template: reminder3, color: colors.red },
} as const;
const level = (name: keyof typeof LEVELS) =>
  firmEmail(emailSchemas[name], LEVELS[name].template, (data, config) => ({
    ...recovery(
      data,
      config,
      data.invoices.map((invoice) => ({
        facture: {
          numero: invoice.number,
          date: invoice.issue_date,
          echeance: invoice.due_date,
          initial: invoice.principal,
          deja_regle: invoice.paid,
          penalites: invoice.late_fees,
          indemnite: invoice.indemnity,
          interets: invoice.interest,
          total: invoice.total,
        },
      })),
    ),
    portal: <Portal data={data} config={config} color={LEVELS[name].color} />,
  }));

export const REMINDER_EMAILS = {
  'reminder-1': level('reminder-1'),
  'reminder-2': level('reminder-2'),
  'reminder-3': level('reminder-3'),
  // « Rappel avant échéance »: a template only, sent by no rule yet (question 466); no debtor space, no access code.
  // Nor the legal reminder of L111-8: nothing is recovered yet (the firm's archive of 30/12/2026).
  'reminder-0': firmEmail(reminderBeforeDueEmail, reminder0, (data, config) => ({
    ...recovery(
      data,
      config,
      data.invoices.map((invoice) => ({
        facture: { numero: invoice.number, date: invoice.issue_date, echeance: invoice.due_date, initial: invoice.principal, total: invoice.total },
      })),
    ),
    mentions: <></>,
  })),
};
