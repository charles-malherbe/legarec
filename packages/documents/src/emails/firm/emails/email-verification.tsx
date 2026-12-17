import { exampleConfig, type FirmConfig } from '../config';
import {
  AppEmail,
  BigCode,
  Block,
  Button,
  ExpiresNote,
  greeting,
  H1,
  has,
  LinkFallback,
  P,
  Small,
  Spacer,
  TeamSignature,
} from '../components';
import { colors } from '../theme';

/** Vérification d'adresse e-mail. Destinataire : tout utilisateur. */
export interface EmailVerificationProps {
  config: FirmConfig;
  recipient: { email: string; first_name?: string | null };
  verification_url: string;
  /** Code à saisir, en alternative au lien. */
  verification_code?: string | null;
  /** Durée de validité du lien (ex. 24 heures). */
  expires_in?: string | null;
}

export const subject = (_p: EmailVerificationProps) => 'Confirmez votre adresse e-mail';

export default function EmailVerification(props: EmailVerificationProps) {
  const { config, recipient, verification_url, verification_code, expires_in } = props;
  return (
    <AppEmail
      config={config}
      subject={subject(props)}
      preview="Confirmez votre adresse e-mail pour finaliser votre accès."
      barColor={colors.navy}
    >
      <Block top={28} bottom={8}>
        <H1>Confirmez votre adresse e-mail</H1>
        <P>{greeting(recipient.first_name)}</P>
        <P>
          Pour confirmer que l'adresse <strong>{recipient.email}</strong> vous appartient, cliquez sur le bouton ci-dessous.
        </P>
        <Button href={verification_url}>Confirmer mon adresse</Button>
        <Spacer />
        <ExpiresNote expiresIn={expires_in} />
        {has(verification_code) ? (
          <>
            <P mb={8}>Vous pouvez aussi saisir ce code de vérification :</P>
            <BigCode>{verification_code}</BigCode>
          </>
        ) : null}
        <LinkFallback url={verification_url} />
        <Small>Si vous n'êtes pas à l'origine de cette demande, ignorez simplement ce message.</Small>
      </Block>
      <Block top={8} bottom={36}>
        <TeamSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}

EmailVerification.PreviewProps = {
  config: exampleConfig,
  recipient: { first_name: 'Sophie', email: 'sophie.martin@exemple.fr' },
  verification_url: 'https://app.exemple.fr/verifier?jeton=abc123',
  verification_code: '482 913',
  expires_in: '24 heures',
} satisfies EmailVerificationProps;
