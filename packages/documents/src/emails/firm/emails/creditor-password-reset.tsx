import { exampleConfig } from '../config';
import { PasswordResetEmail, passwordResetSubject, type PasswordResetProps } from '../components/password-reset';

/** Réinitialisation du mot de passe créancier. Destinataire : créancier. */
export type CreditorPasswordResetProps = PasswordResetProps;

export const subject = (_p: CreditorPasswordResetProps) => passwordResetSubject();

export default function CreditorPasswordReset(props: CreditorPasswordResetProps) {
  return <PasswordResetEmail {...props} account="votre espace créancier" />;
}

CreditorPasswordReset.PreviewProps = {
  config: exampleConfig,
  recipient: { first_name: 'Claire' },
  requested_at: '24/11/2026 à 15:42',
  reset_url: 'https://app.exemple.fr/mot-de-passe?jeton=abc123',
  expires_in: '1 heure',
} satisfies CreditorPasswordResetProps;
