import { exampleConfig, type FirmConfig } from '../config';
import {
  AppEmail,
  Badge,
  Block,
  Button,
  Callout,
  DebtorContactLine,
  DebtorSignature,
  FirmPaymentMethods,
  H1,
  has,
  P,
} from '../components';
import { colors } from '../theme';

/** Chèque impayé. Destinataire : débiteur. */
export interface ChequeBouncedProps {
  config: FirmConfig;
  case: {
    reference: string;
    /** Solde restant dû, formaté. */
    balance: string;
    /** Date limite de règlement ; à défaut, « sans délai ». */
    deadline?: string | null;
  };
  cheque: {
    number: string;
    amount: string;
    /** Date de réception du chèque. */
    received_date?: string | null;
    /** Motif du rejet (ex. provision insuffisante). */
    rejection_reason?: string | null;
  };
  /** Lien du bouton ; à défaut, l'espace débiteur. */
  action_url?: string | null;
}

export const subject = (p: ChequeBouncedProps) => `Chèque impayé : dossier ${p.case.reference}`;

export default function ChequeBounced(props: ChequeBouncedProps) {
  const { config, case: dossier, cheque, action_url } = props;
  return (
    <AppEmail
      config={config}
      subject={subject(props)}
      preview={`Chèque de ${cheque.amount} rejeté : la somme reste due, merci de régulariser.`}
      barColor={colors.red}
    >
      <Block top={28} bottom={8}>
        <Badge color={colors.red}>CHÈQUE IMPAYÉ</Badge>
        <H1 color={colors.red}>Votre chèque nous a été retourné impayé</H1>
        <P>Madame, Monsieur,</P>
        <P>
          Le chèque n° <strong>{cheque.number}</strong> d'un montant de <strong>{cheque.amount}</strong>
          {has(cheque.received_date) ? `, reçu le ${cheque.received_date},` : null} nous a été retourné impayé par votre banque
          {has(cheque.rejection_reason) ? ` (motif : ${cheque.rejection_reason})` : null}.
        </P>
        <P>
          Le règlement correspondant est annulé : la somme de <strong>{dossier.balance}</strong> reste due au titre du dossier n°{' '}
          <strong>{dossier.reference}</strong>.
        </P>
        <Callout
          accent="red"
          title={
            <>
              Régularisation{' '}
              {has(dossier.deadline) ? (
                <>
                  avant le <strong>{dossier.deadline}</strong>
                </>
              ) : (
                <strong>sans délai</strong>
              )}
            </>
          }
        >
          Merci de régulariser de préférence par virement bancaire. À défaut, la procédure de recouvrement reprendra sans nouvel avis.
        </Callout>
      </Block>
      <Block top={32} bottom={8}>
        <FirmPaymentMethods config={config} reference={dossier.reference} />
      </Block>
      <Block top={28} bottom={8}>
        <Button href={action_url || config.portal_url} color={colors.red}>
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

ChequeBounced.PreviewProps = {
  config: exampleConfig,
  case: { reference: '533 591 210 00026', balance: '11 445,48 €', deadline: '15/12/2026' },
  cheque: { number: '0012345', amount: '3 815,16 €', received_date: '05/12/2026', rejection_reason: 'provision insuffisante' },
} satisfies ChequeBouncedProps;
