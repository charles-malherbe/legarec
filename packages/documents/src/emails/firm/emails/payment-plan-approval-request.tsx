import { exampleConfig, type FirmConfig } from '../config';
import {
  AppEmail,
  Badge,
  Block,
  Button,
  Callout,
  DetailsTable,
  Eyebrow,
  greeting,
  H1,
  has,
  P,
  Quote,
  Spacer,
  TeamSignature,
} from '../components';
import { colors } from '../theme';

/** Accord sur un échéancier au-delà du seuil. Destinataire : créancier. */
export interface PaymentPlanApprovalRequestProps {
  config: FirmConfig;
  recipient?: { first_name?: string | null } | null;
  debtor: { company_name: string };
  case: {
    reference: string;
    /** Solde restant dû, formaté. */
    balance: string;
  };
  plan: {
    /** Durée de l'échéancier (ex. 10 mois). */
    duration_label: string;
    installment_count: number | string;
    installment_amount: string;
    first_due_date: string;
    last_due_date: string;
    debtor_comment?: string | null;
    firm_opinion?: string | null;
  };
  /** Date limite de réponse ; à défaut, « dès que possible ». */
  response_deadline?: string | null;
  approval_url: string;
}

export const subject = (p: PaymentPlanApprovalRequestProps) =>
  `Accord requis : échéancier sur ${p.plan.duration_label} pour ${p.debtor.company_name}`;

export default function PaymentPlanApprovalRequest(props: PaymentPlanApprovalRequestProps) {
  const { config, recipient, debtor, case: dossier, plan, response_deadline, approval_url } = props;
  return (
    <AppEmail
      config={config}
      subject={subject(props)}
      preview={`${debtor.company_name} propose un échéancier sur ${plan.duration_label} : votre accord est nécessaire.`}
      barColor={colors.orange}
    >
      <Block top={28} bottom={8}>
        <Badge color={colors.orange}>VOTRE ACCORD EST NÉCESSAIRE</Badge>
        <H1>Demande d'échéancier à valider</H1>
        <P>{greeting(recipient?.first_name)}</P>
        <P>
          Le débiteur <strong>{debtor.company_name}</strong> (dossier n° {dossier.reference}) propose un échéancier sur{' '}
          <strong>{plan.duration_label}</strong>. Au-delà de {config.plan_approval_threshold}, un échéancier nécessite votre accord.
        </P>
        <DetailsTable
          mb={null}
          rows={[
            { label: 'Montant restant dû', value: dossier.balance },
            { label: "Nombre d'échéances", value: plan.installment_count },
            { label: 'Montant des échéances', value: plan.installment_amount },
            { label: 'Première échéance', value: plan.first_due_date },
            { label: 'Dernière échéance', value: plan.last_due_date },
          ]}
        />
        {has(plan.debtor_comment) ? (
          <>
            <Eyebrow>COMMENTAIRE DU DÉBITEUR</Eyebrow>
            <Quote>{plan.debtor_comment}</Quote>
          </>
        ) : null}
        {has(plan.firm_opinion) ? (
          <>
            <Eyebrow>AVIS DU CABINET</Eyebrow>
            <P mb={8}>{plan.firm_opinion}</P>
          </>
        ) : null}
        <Spacer />
        <Callout
          accent="orange"
          title={
            <>
              Réponse attendue{' '}
              {has(response_deadline) ? (
                <>
                  avant le <strong>{response_deadline}</strong>
                </>
              ) : (
                <strong>dès que possible</strong>
              )}
            </>
          }
        >
          Tant que vous ne vous êtes pas prononcé, l'échéancier n'est pas mis en place.
        </Callout>
      </Block>
      <Block top={24} bottom={8}>
        <Button href={approval_url}>Examiner la demande</Button>
      </Block>
      <Block top={24} bottom={36}>
        <TeamSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}

PaymentPlanApprovalRequest.PreviewProps = {
  config: exampleConfig,
  recipient: { first_name: 'Claire' },
  debtor: { company_name: 'KAREGEST' },
  case: { reference: '533 591 210 00026', balance: '11 445,48 €' },
  plan: {
    duration_label: '10 mois',
    installment_count: 10,
    installment_amount: '1 144,55 €',
    first_due_date: '05/12/2026',
    last_due_date: '05/09/2027',
    debtor_comment: 'Notre trésorerie ne permet pas un règlement plus rapide, nous proposons des virements mensuels.',
    firm_opinion: 'Débiteur de bonne foi, premier versement déjà reçu. Avis favorable.',
  },
  response_deadline: '30/11/2026',
  approval_url: 'https://app.exemple.fr/echeanciers/77',
} satisfies PaymentPlanApprovalRequestProps;
