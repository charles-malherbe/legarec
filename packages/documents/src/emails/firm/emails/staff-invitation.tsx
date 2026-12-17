import { exampleConfig, type FirmConfig } from '../config';
import { AppEmail, Block, Button, ExpiresNote, greeting, H1, has, LinkFallback, P, Small, Spacer, TeamSignature } from '../components';
import { colors } from '../theme';

/** Invitation collaborateur. Destinataire : collaborateur. */
export interface StaffInvitationProps {
  config: FirmConfig;
  recipient?: { first_name?: string | null } | null;
  /** Personne qui invite. */
  inviter: { name: string };
  /** Rôle attribué (ex. Gestionnaire de dossiers). */
  role_label?: string | null;
  /** Vrai si la double authentification sera demandée à la première connexion. */
  requires_2fa: boolean;
  invitation_url: string;
  /** Durée de validité du lien (ex. 7 jours). */
  expires_in?: string | null;
}

export const subject = (p: StaffInvitationProps) => `Invitation à rejoindre l'espace collaborateurs ${p.config.firm_name}`;

export default function StaffInvitation(props: StaffInvitationProps) {
  const { config, recipient, inviter, role_label, requires_2fa, invitation_url, expires_in } = props;
  return (
    <AppEmail
      config={config}
      subject={subject(props)}
      preview={`${inviter.name} vous invite à rejoindre l'espace collaborateurs.`}
      barColor={colors.navy}
    >
      <Block top={28} bottom={8}>
        <H1>Invitation à rejoindre l'espace collaborateurs</H1>
        <P>{greeting(recipient?.first_name)}</P>
        <P>
          {inviter.name} vous invite à rejoindre l'espace collaborateurs de {config.firm_name}
          {has(role_label) ? (
            <>
              {' '}
              en tant que <strong>{role_label}</strong>
            </>
          ) : null}
          .
        </P>
        {requires_2fa ? (
          <P>
            Pour protéger les données des dossiers, la double authentification vous sera demandée lors de votre première
            connexion.
          </P>
        ) : null}
        <Button href={invitation_url}>Activer mon compte</Button>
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

StaffInvitation.PreviewProps = {
  config: exampleConfig,
  recipient: { first_name: 'Julien' },
  inviter: { name: 'Michel Oliveri' },
  role_label: 'Gestionnaire de dossiers',
  requires_2fa: true,
  invitation_url: 'https://app.exemple.fr/invitation?jeton=abc123',
  expires_in: '7 jours',
} satisfies StaffInvitationProps;
