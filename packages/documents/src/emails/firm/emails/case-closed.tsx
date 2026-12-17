import { exampleConfig, type FirmConfig } from '../config';
import { AppEmail, Block, Button, DebtorSignature, DetailsTable, H1, has, P } from '../components';
import { colors } from '../theme';

/** Dossier soldé. Destinataire : débiteur. */
export interface CaseClosedProps {
  config: FirmConfig;
  case: {
    reference: string;
    /** Date de clôture du dossier. */
    closed_date?: string | null;
    /** Total réglé sur le dossier. */
    total_paid?: string | null;
  };
  /** Créancier mandant. */
  creditor: { name: string };
  /** Lien de l'attestation de solde. */
  certificate_url?: string | null;
}

export const subject = (p: CaseClosedProps) => `Dossier ${p.case.reference} soldé`;

export default function CaseClosed(props: CaseClosedProps) {
  const { config, case: dossier, creditor, certificate_url } = props;
  return (
    <AppEmail
      config={config}
      subject={subject(props)}
      preview={`Le dossier ${dossier.reference} est soldé : aucune somme ne reste due.`}
      barColor={colors.green}
    >
      <Block top={28} bottom={8}>
        <H1 color={colors.green}>Votre dossier est soldé</H1>
        <P>Madame, Monsieur,</P>
        <P>
          Nous vous confirmons que le dossier n° <strong>{dossier.reference}</strong>, ouvert pour le compte de{' '}
          <strong>{creditor.name}</strong>, est soldé{has(dossier.closed_date) ? ` depuis le ${dossier.closed_date}` : null}.
        </P>
        <DetailsTable
          rows={[
            { label: 'Dossier', value: dossier.reference },
            { label: 'Créancier', value: creditor.name },
            { label: 'Total réglé', value: dossier.total_paid, show: has(dossier.total_paid) },
            { label: 'Date de clôture', value: dossier.closed_date, show: has(dossier.closed_date) },
          ]}
        />
        <P>
          Aucune somme ne reste due au titre de ce dossier et la procédure de recouvrement est arrêtée. Nous vous remercions de
          votre règlement et vous conseillons de conserver ce message.
        </P>
        {has(certificate_url) ? (
          <Button href={certificate_url} color={colors.green}>
            Télécharger l'attestation
          </Button>
        ) : null}
      </Block>
      <Block top={24} bottom={36}>
        <DebtorSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}

CaseClosed.PreviewProps = {
  config: exampleConfig,
  case: { reference: '533 591 210 00026', closed_date: '05/02/2027', total_paid: '11 445,48 €' },
  creditor: { name: 'OMNES EDUCATION' },
  certificate_url: 'https://paiement.legarec.fr/attestations/123',
} satisfies CaseClosedProps;
