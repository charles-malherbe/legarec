import { exampleConfig, type FirmConfig } from '../config';
import {
  AppEmail,
  Block,
  Button,
  Callout,
  DebtorContactLine,
  DebtorSignature,
  DetailsTable,
  H1,
  has,
  P,
} from '../components';
import { colors } from '../theme';

/** Accusé de réception d'une demande. Destinataire : débiteur. */
export interface DebtorRequestReceivedProps {
  config: FirmConfig;
  case: { reference: string };
  request: {
    /** Nature de la demande (ex. demande d'échéancier). */
    type_label: string;
    reference?: string | null;
    /** Date de réception. */
    submitted_at?: string | null;
    /** Délai de réponse annoncé (ex. sous 5 jours ouvrés). */
    response_delay?: string | null;
  };
  /** Lien du bouton ; à défaut, l'espace débiteur. */
  action_url?: string | null;
}

export const subject = (p: DebtorRequestReceivedProps) => `Accusé de réception de votre demande (dossier ${p.case.reference})`;

export default function DebtorRequestReceived(props: DebtorRequestReceivedProps) {
  const { config, case: dossier, request, action_url } = props;
  return (
    <AppEmail
      config={config}
      subject={subject(props)}
      preview={`Votre ${request.type_label} pour le dossier ${dossier.reference} a bien été reçue.`}
      barColor={colors.navy}
    >
      <Block top={28} bottom={8}>
        <H1>Nous avons bien reçu votre demande</H1>
        <P>Madame, Monsieur,</P>
        <P>
          Nous accusons réception de votre {request.type_label}
          {has(request.submitted_at) ? ` du ${request.submitted_at}` : null} concernant le dossier n°{' '}
          <strong>{dossier.reference}</strong>.
        </P>
        <DetailsTable
          rows={[
            { label: 'Demande', value: request.type_label },
            { label: 'Référence de la demande', value: request.reference, show: has(request.reference) },
            { label: 'Date de réception', value: request.submitted_at, show: has(request.submitted_at) },
            { label: 'Dossier', value: dossier.reference },
          ]}
        />
        <P>
          Elle sera examinée par nos services{has(request.response_delay) ? ` ${request.response_delay}` : null}. Vous serez
          informé par e-mail de la suite qui lui sera donnée.
        </P>
        <Callout accent="navy" title="Délais de paiement">
          Sauf accord écrit de notre part, cette demande ne suspend pas les délais de paiement en cours sur votre dossier.
        </Callout>
      </Block>
      <Block top={24} bottom={8}>
        <Button href={action_url || config.portal_url}>Suivre ma demande</Button>
      </Block>
      <Block top={24} bottom={36}>
        <DebtorContactLine config={config} />
        <DebtorSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}

DebtorRequestReceived.PreviewProps = {
  config: exampleConfig,
  case: { reference: '533 591 210 00026' },
  request: {
    type_label: "demande d'échéancier",
    reference: 'DEM-2026-0412',
    submitted_at: '24/11/2026',
    response_delay: 'sous 5 jours ouvrés',
  },
} satisfies DebtorRequestReceivedProps;
