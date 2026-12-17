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

/** Quittance. Destinataire : débiteur. */
export interface ReceiptProps {
  config: FirmConfig;
  case: {
    reference: string;
    /** Solde restant dû, formaté. */
    balance: string;
    /** Vrai si plus rien n'est dû : « Néant », sans moyens de paiement. */
    fully_paid: boolean;
  };
  /** Créancier mandant. */
  creditor?: { name?: string | null } | null;
  payment: {
    amount: string;
    date: string;
    /** Mode de règlement (ex. Virement). */
    method_label: string;
    reference?: string | null;
    /** Vrai pour un chèque non encore encaissé. */
    subject_to_collection: boolean;
  };
  /** Lien de téléchargement de la quittance. */
  receipt_url?: string | null;
}

export const subject = (p: ReceiptProps) => `Quittance : règlement de ${p.payment.amount} reçu`;

export default function Receipt(props: ReceiptProps) {
  const { config, case: dossier, creditor, payment, receipt_url } = props;
  return (
    <AppEmail
      config={config}
      subject={subject(props)}
      preview={`Règlement de ${payment.amount} bien reçu pour le dossier ${dossier.reference}.`}
      barColor={colors.green}
    >
      <Block top={28} bottom={8}>
        <H1 color={colors.green}>Quittance de règlement</H1>
        <P>Madame, Monsieur,</P>
        <P>
          Nous accusons réception de votre règlement pour le dossier n° <strong>{dossier.reference}</strong>
          {has(creditor?.name) ? ` (créancier : ${creditor.name})` : null}.
        </P>
        <DetailsTable
          rows={[
            { label: 'Montant reçu', value: payment.amount },
            { label: 'Date de réception', value: payment.date },
            { label: 'Mode de règlement', value: payment.method_label },
            { label: 'Référence du règlement', value: payment.reference, show: has(payment.reference) },
            { label: 'Reste dû', value: dossier.fully_paid ? 'Néant' : dossier.balance },
          ]}
        />
        <P>
          Le présent message vaut quittance pour la somme de <strong>{payment.amount}</strong>
          {payment.subject_to_collection ? ", sous réserve de l'encaissement effectif du chèque" : null}.
        </P>
        {dossier.fully_paid ? (
          <P>Votre dossier ne présente plus de solde : vous recevrez prochainement la confirmation de sa clôture.</P>
        ) : (
          <P>
            Le solde de <strong>{dossier.balance}</strong> reste dû.
          </P>
        )}
        {has(receipt_url) ? (
          <Button href={receipt_url} color={colors.green}>
            Télécharger la quittance
          </Button>
        ) : null}
      </Block>
      {dossier.fully_paid ? null : (
        <Block top={24} bottom={8}>
          <FirmPaymentMethods config={config} reference={dossier.reference} />
        </Block>
      )}
      <Block top={24} bottom={36}>
        <DebtorContactLine config={config} />
        <DebtorSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}

Receipt.PreviewProps = {
  config: exampleConfig,
  case: { reference: '533 591 210 00026', balance: '7 630,32 €', fully_paid: false },
  creditor: { name: 'OMNES EDUCATION' },
  payment: {
    amount: '3 815,16 €',
    date: '05/12/2026',
    method_label: 'Chèque',
    reference: 'CHQ 0012345',
    subject_to_collection: true,
  },
  receipt_url: 'https://paiement.legarec.fr/quittances/123',
} satisfies ReceiptProps;
