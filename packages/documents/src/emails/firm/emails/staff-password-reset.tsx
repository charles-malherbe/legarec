import { exampleConfig } from '../config';
import { PasswordResetEmail, passwordResetSubject, type PasswordResetProps } from '../components/password-reset';

/** Réinitialisation du mot de passe collaborateur. Destinataire : collaborateur. */
export type StaffPasswordResetProps = PasswordResetProps;

export const subject = (_p: StaffPasswordResetProps) => passwordResetSubject();

export default function StaffPasswordReset(props: StaffPasswordResetProps) {
  return <PasswordResetEmail {...props} account="votre compte collaborateur" />;
}

StaffPasswordReset.PreviewProps = {
  config: exampleConfig,
  recipient: { first_name: 'Julien' },
  requested_at: '24/11/2026 à 15:42',
  reset_url: 'https://app.exemple.fr/mot-de-passe?jeton=abc123',
  expires_in: '1 heure',
} satisfies StaffPasswordResetProps;
