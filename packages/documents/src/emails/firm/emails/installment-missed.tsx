import { exampleConfig, type FirmConfig } from '../config';
import { A, AppEmail, Badge, Block, Button, Callout, DebtorSignature, FirmPaymentMethods, H1, has, P } from '../components';
import { colors } from '../theme';

/** Échéance manquée. Destinataire : débiteur. */
export interface InstallmentMissedProps {
  config: FirmConfig;
  case: {
    reference: string;
    /** Solde restant dû, formaté. */
    balance: string;
  };
  installment: {
    number: number | string;
    amount: string;
    due_date: string;
    /** Date limite de régularisation ; à défaut, « sans délai ». */
    grace_deadline?: string | null;
  };
  plan: { installment_count?: number | string | null };
  /** Lien du bouton ; à défaut, l'espace débiteur. */
  action_url?: string | null;
}

export const subject = (p: InstallmentMissedProps) => `Échéance impayée : dossier ${p.case.reference}`;

export default function InstallmentMissed(props: InstallmentMissedProps) {
  const { config, case: dossier, installment, plan, action_url } = props;
  return (
    <AppEmail
      config={config}
      subject={subject(props)}
      preview={`Échéance de ${installment.amount} non reçue : merci de régulariser pour maintenir votre échéancier.`}
      barColor={colors.orange}
    >
      <Block top={28} bottom={8}>
        <Badge color={colors.orange}>ÉCHÉANCE IMPAYÉE</Badge>
        <H1 color={colors.orange}>Votre échéance du {installment.due_date} n'a pas été réglée</H1>
        <P>Madame, Monsieur,</P>
        <P>
          Nous n'avons pas reçu le règlement de l'échéance n° {installment.number}
          {has(plan.installment_count) ? ` sur ${plan.installment_count}` : null} de votre échéancier, d'un montant de{' '}
          <strong>{installment.amount}</strong>, prévue le {installment.due_date} (dossier n° <strong>{dossier.reference}</strong>).
        </P>
        <Callout
          accent="orange"
          title={
            <>
              Régularisation{' '}
              {has(installment.grace_deadline) ? (
                <>
                  avant le <strong>{installment.grace_deadline}</strong>
                </>
              ) : (
                <strong>sans délai</strong>
              )}
            </>
          }
        >
          À défaut, l'échéancier pourra être résilié : le solde de <strong>{dossier.balance}</strong> deviendrait alors
          immédiatement exigible et la procédure de recouvrement reprendrait.
        </Callout>
      </Block>
      <Block top={32} bottom={8}>
        <FirmPaymentMethods config={config} reference={dossier.reference} />
      </Block>
      <Block top={28} bottom={8}>
        <Button href={action_url || config.portal_url} color={colors.orange}>
          Accéder à mon dossier
        </Button>
      </Block>
      <Block top={24} bottom={36}>
        <P>
          En cas de difficulté, contactez-nous sans attendre au{' '}
          <A href={`tel:${config.phone_href ?? ''}`} variant="phone">
            {config.phone}
          </A>
          .
        </P>
        <DebtorSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}

InstallmentMissed.PreviewProps = {
  config: exampleConfig,
  case: { reference: '533 591 210 00026', balance: '7 630,32 €' },
  installment: { number: 2, amount: '3 815,16 €', due_date: '05/01/2027', grace_deadline: '12/01/2027' },
  plan: { installment_count: 3 },
} satisfies InstallmentMissedProps;
