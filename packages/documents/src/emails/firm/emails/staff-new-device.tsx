import { exampleConfig, type FirmConfig } from '../config';
import { A, AppEmail, Block, Button, Callout, DetailsTable, greeting, H1, has, P, Spacer, TeamSignature } from '../components';
import { colors } from '../theme';

/** Connexion depuis un nouvel appareil. Destinataire : collaborateur. */
export interface StaffNewDeviceProps {
  config: FirmConfig;
  recipient?: { first_name?: string | null } | null;
  device: {
    /** Date et heure de la connexion. */
    login_at: string;
    name?: string | null;
    browser?: string | null;
    /** Localisation approximative. */
    location?: string | null;
    ip?: string | null;
  };
  /** Lien « Sécuriser mon compte ». */
  secure_url?: string | null;
}

export const subject = (_p: StaffNewDeviceProps) => 'Nouvelle connexion à votre compte';

export default function StaffNewDevice(props: StaffNewDeviceProps) {
  const { config, recipient, device, secure_url } = props;
  return (
    <AppEmail
      config={config}
      subject={subject(props)}
      preview={`Connexion à votre compte depuis un nouvel appareil le ${device.login_at}.`}
      barColor={colors.orange}
    >
      <Block top={28} bottom={8}>
        <H1 color={colors.orange}>Nouvelle connexion à votre compte</H1>
        <P>{greeting(recipient?.first_name)}</P>
        <P>Une connexion à votre compte collaborateur a été effectuée depuis un appareil inconnu.</P>
        <DetailsTable
          rows={[
            { label: 'Date', value: device.login_at },
            { label: 'Appareil', value: device.name, show: has(device.name) },
            { label: 'Navigateur', value: device.browser, show: has(device.browser) },
            { label: 'Localisation approximative', value: device.location, show: has(device.location) },
            { label: 'Adresse IP', value: device.ip, show: has(device.ip) },
          ]}
        />
        <P>Si c'est bien vous, aucune action n'est nécessaire.</P>
        <Callout accent="red" title="Ce n'est pas vous ?">
          Changez immédiatement votre mot de passe et prévenez <A href={`mailto:${config.support_email}`}>{config.support_email}</A>.
        </Callout>
        {has(secure_url) ? (
          <>
            <Spacer />
            <Button href={secure_url} color={colors.red}>
              Sécuriser mon compte
            </Button>
          </>
        ) : null}
      </Block>
      <Block top={24} bottom={36}>
        <TeamSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}

StaffNewDevice.PreviewProps = {
  config: exampleConfig,
  recipient: { first_name: 'Julien' },
  device: {
    login_at: '24/11/2026 à 08:12',
    name: 'Ordinateur Windows',
    browser: 'Chrome 131',
    location: 'Lyon, France',
    ip: '198.51.100.7',
  },
  secure_url: 'https://app.exemple.fr/securite',
} satisfies StaffNewDeviceProps;
