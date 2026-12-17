import { exampleConfig, type FirmConfig } from '../config';
import { A, AppEmail, Block, Callout, DetailsTable, greeting, H1, has, P, TeamSignature } from '../components';
import { colors } from '../theme';

/** Double authentification activée. Destinataire : collaborateur. */
export interface Staff2faEnabledProps {
  config: FirmConfig;
  recipient?: { first_name?: string | null } | null;
  event: {
    date: string;
    /** Méthode (ex. Application d'authentification). */
    method_label?: string | null;
    ip?: string | null;
  };
}

export const subject = (_p: Staff2faEnabledProps) => 'Double authentification activée sur votre compte';

export default function Staff2faEnabled(props: Staff2faEnabledProps) {
  const { config, recipient, event } = props;
  return (
    <AppEmail
      config={config}
      subject={subject(props)}
      preview="La double authentification est activée sur votre compte."
      barColor={colors.green}
    >
      <Block top={28} bottom={8}>
        <H1 color={colors.green}>Double authentification activée</H1>
        <P>{greeting(recipient?.first_name)}</P>
        <P>
          La double authentification a été activée sur votre compte collaborateur. Un code vous sera désormais demandé à chaque
          connexion, en plus de votre mot de passe.
        </P>
        <DetailsTable
          rows={[
            { label: 'Date', value: event.date },
            { label: 'Méthode', value: event.method_label, show: has(event.method_label) },
            { label: 'Adresse IP', value: event.ip, show: has(event.ip) },
          ]}
        />
        <Callout accent="red" title="Ce n'est pas vous ?">
          Prévenez immédiatement <A href={`mailto:${config.support_email}`}>{config.support_email}</A> : une autre personne a
          peut-être accès à votre compte.
        </Callout>
      </Block>
      <Block top={24} bottom={36}>
        <TeamSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}

Staff2faEnabled.PreviewProps = {
  config: exampleConfig,
  recipient: { first_name: 'Julien' },
  event: { date: '24/11/2026 à 15:45', method_label: "Application d'authentification", ip: '203.0.113.24' },
} satisfies Staff2faEnabledProps;
