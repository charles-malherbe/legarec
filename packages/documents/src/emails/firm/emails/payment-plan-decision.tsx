import { exampleConfig, type FirmConfig } from '../config';
import {
  AppEmail,
  Block,
  Button,
  Callout,
  DataTable,
  DebtorContactLine,
  DebtorSignature,
  Eyebrow,
  FirmPaymentMethods,
  H1,
  has,
  P,
  Spacer,
  TotalRow,
} from '../components';
import { colors } from '../theme';

/** Décision sur un échéancier (acceptation ou refus). Destinataire : débiteur. */
export interface PaymentPlanDecisionProps {
  config: FirmConfig;
  case: {
    reference: string;
    /** Solde restant dû, formaté. */
    balance: string;
    /** Date limite de règlement en cas de refus. */
    deadline?: string | null;
  };
  plan: {
    /** Vrai si l'échéancier est accepté. */
    approved: boolean;
    /** Échéances de l'échéancier accepté. */
    installments: { number: number | string; due_date: string; amount: string }[];
    total?: string | null;
    refusal_reason?: string | null;
  };
  /** Lien du bouton ; à défaut, l'espace débiteur. */
  action_url?: string | null;
}

export const subject = (p: PaymentPlanDecisionProps) =>
  `${p.plan.approved ? 'Échéancier accepté' : "Demande d'échéancier refusée"} : dossier ${p.case.reference}`;

export default function PaymentPlanDecision(props: PaymentPlanDecisionProps) {
  const { config, case: dossier, plan, action_url } = props;
  const accent = plan.approved ? colors.green : colors.orange;
  return (
    <AppEmail
      config={config}
      subject={subject(props)}
      preview={`Décision sur votre demande d'échéancier, dossier ${dossier.reference}.`}
      barColor={accent}
    >
      <Block top={28} bottom={8}>
        <H1 color={accent}>
          {plan.approved ? 'Votre échéancier est accepté' : "Votre demande d'échéancier n'est pas acceptée"}
        </H1>
        <P>Madame, Monsieur,</P>
        {plan.approved ? (
          <>
            <P>
              Nous avons le plaisir de vous informer que votre demande d'échéancier pour le dossier n°{' '}
              <strong>{dossier.reference}</strong> a été acceptée.
            </P>
            <Eyebrow mt={8}>CALENDRIER DES ÉCHÉANCES</Eyebrow>
            <DataTable
              columns={[{ label: 'N°' }, { label: 'DATE' }, { label: 'MONTANT', align: 'right' }]}
              rows={plan.installments.map((installment) => [installment.number, installment.due_date, installment.amount])}
            />
            {has(plan.total) ? <TotalRow label="Total de l'échéancier" value={plan.total} color={colors.green} /> : null}
            <Spacer />
            <Callout accent="green" title="Respect des échéances">
              Chaque échéance doit être réglée au plus tard à sa date, avec la référence <strong>{dossier.reference}</strong>. Une
              échéance non réglée peut mettre fin à l'échéancier et rendre le solde immédiatement exigible.
            </Callout>
          </>
        ) : (
          <>
            <P>
              Après examen, votre demande d'échéancier pour le dossier n° <strong>{dossier.reference}</strong> ne peut pas être
              acceptée{has(plan.refusal_reason) ? `, pour le motif suivant : ${plan.refusal_reason}` : null}.
            </P>
            <Callout accent="orange" title="Somme exigible">
              La somme de <strong>{dossier.balance}</strong> reste due
              {has(dossier.deadline) ? (
                <>
                  {' '}
                  et doit être réglée avant le <strong>{dossier.deadline}</strong>
                </>
              ) : null}
              . Vous pouvez nous soumettre une nouvelle proposition depuis votre espace en ligne.
            </Callout>
          </>
        )}
      </Block>
      <Block top={32} bottom={8}>
        <FirmPaymentMethods config={config} reference={dossier.reference} />
      </Block>
      <Block top={28} bottom={8}>
        <Button href={action_url || config.portal_url} color={accent}>
          Accéder à mon dossier
        </Button>
      </Block>
      <Block top={24} bottom={36}>
        <DebtorContactLine config={config} />
        <DebtorSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}

PaymentPlanDecision.PreviewProps = {
  config: exampleConfig,
  case: { reference: '533 591 210 00026', balance: '11 445,48 €' },
  plan: {
    approved: true,
    total: '11 445,48 €',
    installments: [
      { number: 1, due_date: '05/12/2026', amount: '3 815,16 €' },
      { number: 2, due_date: '05/01/2027', amount: '3 815,16 €' },
      { number: 3, due_date: '05/02/2027', amount: '3 815,16 €' },
    ],
  },
} satisfies PaymentPlanDecisionProps;
