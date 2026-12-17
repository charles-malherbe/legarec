import { exampleConfig, type FirmConfig } from '../config';
import { AppEmail, Block, Button, ExpiresNote, greeting, H1, LinkFallback, P, Small, Spacer, TeamSignature } from '../components';
import { colors } from '../theme';

/** Invitation créancier. Destinataire : créancier. */
export interface CreditorInvitationProps {
  config: FirmConfig;
  recipient?: { first_name?: string | null } | null;
  /** Personne qui invite. */
  inviter: { name: string };
  creditor: { name: string };
  invitation_url: string;
  /** Durée de validité du lien (ex. 7 jours). */
  expires_in?: string | null;
}

export const subject = (p: CreditorInvitationProps) => `Invitation à rejoindre l'espace créancier ${p.config.firm_name}`;

export default function CreditorInvitation(props: CreditorInvitationProps) {
  const { config, recipient, inviter, creditor, invitation_url, expires_in } = props;
  return (
    <AppEmail
      config={config}
      subject={subject(props)}
      preview={`${inviter.name} vous invite à suivre les dossiers de ${creditor.name}.`}
      barColor={colors.navy}
    >
      <Block top={28} bottom={8}>
        <H1>Invitation à rejoindre l'espace créancier</H1>
        <P>{greeting(recipient?.first_name)}</P>
        <P>
          {inviter.name} vous invite à accéder à l'espace créancier de {config.firm_name} pour suivre les dossiers de{' '}
          <strong>{creditor.name}</strong>.
        </P>
        <P>
          Depuis cet espace, vous pourrez suivre l'avancement des dossiers, échanger avec nos équipes, valider les demandes
          d'échéancier et consulter vos reversements et factures.
        </P>
        <Button href={invitation_url}>Activer mon accès</Button>
        <Spacer />
        <ExpiresNote expiresIn={expires_in} />
        <LinkFallback url={invitation_url} />
        <Small>Si vous ne vous attendiez pas à cette invitation, vous pouvez ignorer ce message.</Small>
      </Block>
      <Block top={8} bottom={36}>
        <TeamSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}

CreditorInvitation.PreviewProps = {
  config: exampleConfig,
  recipient: { first_name: 'Claire' },
  inviter: { name: 'Michel Oliveri' },
  creditor: { name: 'OMNES EDUCATION' },
  invitation_url: 'https://app.exemple.fr/invitation?jeton=abc123',
  expires_in: '7 jours',
} satisfies CreditorInvitationProps;
