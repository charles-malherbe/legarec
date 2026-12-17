import type { FirmConfig } from '../config';
import { colors } from '../theme';
import { AppEmail } from './app-email';
import { Button, Callout } from './blocks';
import { Block } from './layout';
import { ExpiresNote, LinkFallback, TeamSignature } from './signoffs';
import { A, H1, P, Spacer } from './text';
import { greeting, has } from './utils';

export interface PasswordResetProps {
  config: FirmConfig;
  recipient?: { first_name?: string | null } | null;
  /** Date et heure de la demande (ex. 24/11/2026 à 15:42). */
  requested_at?: string | null;
  reset_url: string;
  /** Durée de validité du lien (ex. 1 heure). */
  expires_in?: string | null;
}

export const passwordResetSubject = () => 'Réinitialisation de votre mot de passe';

/** Réinitialisation du mot de passe, commune aux créanciers et aux collaborateurs. */
export function PasswordResetEmail({ account, ...props }: PasswordResetProps & { account: string }) {
  const { config, recipient, requested_at, reset_url, expires_in } = props;
  return (
    <AppEmail
      config={config}
      subject={passwordResetSubject()}
      preview="Lien de réinitialisation de votre mot de passe."
      barColor={colors.navy}
    >
      <Block top={28} bottom={8}>
        <H1>Réinitialisation de votre mot de passe</H1>
        <P>{greeting(recipient?.first_name)}</P>
        <P>
          Nous avons reçu une demande de réinitialisation du mot de passe de {account}
          {has(requested_at) ? ` le ${requested_at}` : null}.
        </P>
        <Button href={reset_url}>Choisir un mot de passe</Button>
        <Spacer />
        <ExpiresNote expiresIn={expires_in} />
        <LinkFallback url={reset_url} />
        <Callout accent="orange" title="Vous n'êtes pas à l'origine de cette demande ?">
          Ignorez ce message : votre mot de passe actuel reste valable. Si ces demandes se répètent, prévenez{' '}
          <A href={`mailto:${config.support_email}`}>{config.support_email}</A>.
        </Callout>
      </Block>
      <Block top={24} bottom={36}>
        <TeamSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}
