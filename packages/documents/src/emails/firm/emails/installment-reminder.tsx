import { exampleConfig, type FirmConfig } from '../config';
import {
  AppEmail,
  Block,
  Button,
  DebtorContactLine,
  DebtorSignature,
  DetailsTable,
  FirmPaymentMethods,
  H1,
  has,
  P,
} from '../components';
import { colors } from '../theme';

/** Rappel d'échéance. Destinataire : débiteur. */
export interface InstallmentReminderProps {
  config: FirmConfig;
  case: { reference: string };
  installment: {
    number: number | string;
    amount: string;
    due_date: string;
    /** Solde restant après ce règlement. */
    balance_after?: string | null;
  };
  plan: { installment_count?: number | string | null };
  /** Lien du bouton ; à défaut, l'espace débiteur. */
  action_url?: string | null;
}

export const subject = (p: InstallmentReminderProps) =>
  `Rappel : échéance de ${p.installment.amount} le ${p.installment.due_date}`;

export default function InstallmentReminder(props: InstallmentReminderProps) {
  const { config, case: dossier, installment, plan, action_url } = props;
  return (
    <AppEmail
      config={config}
      subject={subject(props)}
      preview={`Votre échéance de ${installment.amount} est attendue le ${installment.due_date}.`}
      barColor={colors.navy}
    >
      <Block top={28} bottom={8}>
        <H1>Prochaine échéance le {installment.due_date}</H1>
        <P>Madame, Monsieur,</P>
        <P>
          Nous vous rappelons que l'échéance n° {installment.number}
          {has(plan.installment_count) ? ` sur ${plan.installment_count}` : null} de votre échéancier (dossier n°{' '}
          <strong>{dossier.reference}</strong>) arrive à échéance le <strong>{installment.due_date}</strong>.
        </P>
        <DetailsTable
          rows={[
            { label: 'Montant à régler', value: installment.amount },
            { label: 'Date limite', value: installment.due_date },
            { label: 'Solde restant après ce règlement', value: installment.balance_after, show: has(installment.balance_after) },
          ]}
        />
        <P>Si votre règlement est déjà parti, merci de ne pas tenir compte de ce rappel.</P>
      </Block>
      <Block top={24} bottom={8}>
        <FirmPaymentMethods config={config} reference={dossier.reference} />
      </Block>
      <Block top={28} bottom={8}>
        <Button href={action_url || config.portal_url}>Accéder à mon dossier</Button>
      </Block>
      <Block top={24} bottom={36}>
        <DebtorContactLine config={config} />
        <DebtorSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}

InstallmentReminder.PreviewProps = {
  config: exampleConfig,
  case: { reference: '533 591 210 00026' },
  installment: { number: 2, amount: '3 815,16 €', due_date: '05/01/2027', balance_after: '3 815,16 €' },
  plan: { installment_count: 3 },
} satisfies InstallmentReminderProps;
