import { exampleConfig, type FirmConfig } from '../config';
import { A, AppEmail, Block, Button, greeting, H1, has, P, presentation, Small, Spacer, TeamSignature } from '../components';
import { colors, font, margin, padding } from '../theme';

/** Récapitulatif des notifications. Destinataire : créancier ou collaborateur. */
export interface NotificationsDigestProps {
  config: FirmConfig;
  recipient?: { first_name?: string | null } | null;
  digest: {
    /** Période couverte (ex. 24 novembre 2026). */
    period_label?: string | null;
    /** Nombre de notifications, en texte (ex. 4 notifications). */
    count_label?: string | null;
    items: {
      title: string;
      url?: string | null;
      case_reference?: string | null;
      /** Date ou heure de l'événement. */
      date?: string | null;
      description?: string | null;
    }[];
    /** Nombre de notifications non listées. */
    more_count?: number | string | null;
  };
  action_url: string;
  /** Lien vers les préférences de notification. */
  settings_url?: string | null;
}

export const subject = (p: NotificationsDigestProps) =>
  `Récapitulatif de vos notifications${has(p.digest.period_label) ? ` (${p.digest.period_label})` : ''}`;

export default function NotificationsDigest(props: NotificationsDigestProps) {
  const { config, recipient, digest, action_url, settings_url } = props;
  return (
    <AppEmail
      config={config}
      subject={subject(props)}
      preview={`${has(digest.count_label) ? `${digest.count_label} sur vos dossiers` : 'Les dernières notifications sur vos dossiers'}.`}
      barColor={colors.navy}
    >
      <Block top={28} bottom={8}>
        <H1>Récapitulatif de vos notifications</H1>
        {has(digest.period_label) ? (
          <Small>
            {digest.period_label}
            {has(digest.count_label) ? ` | ${digest.count_label}` : null}
          </Small>
        ) : null}
        <P>{greeting(recipient?.first_name)}</P>
        <P mb={4}>Voici les événements survenus sur vos dossiers :</P>
        <table {...presentation} width="100%" style={{ borderCollapse: 'collapse', ...margin(0, 0, 8, 0) }}>
          <tbody>
            {digest.items.map((item, i) => (
              <tr key={i}>
                <td style={{ ...padding(14, 0, 14, 0), ...(i === 0 ? {} : { borderTop: `1px solid ${colors.border}` }) }}>
                  <p style={{ ...margin(0, 0, 4, 0), fontFamily: font, fontSize: 15, lineHeight: 1.4, fontWeight: 'bold', color: colors.ink }}>
                    {has(item.url) ? <A href={item.url}>{item.title}</A> : item.title}
                  </p>
                  <p style={{ ...margin(0, 0, 4, 0), fontFamily: font, fontSize: 12, lineHeight: 1.4, color: colors.muted }}>
                    {has(item.case_reference) ? `Dossier ${item.case_reference}` : null}
                    {has(item.date) ? ` | ${item.date}` : null}
                  </p>
                  {has(item.description) ? (
                    <p style={{ ...margin(0, 0, 0, 0), fontFamily: font, fontSize: 14, lineHeight: 1.55, color: colors.text }}>
                      {item.description}
                    </p>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {has(digest.more_count) ? <Small>Et {digest.more_count} autre(s) notification(s) dans votre espace.</Small> : null}
        <Spacer />
        <Button href={action_url}>Voir mes notifications</Button>
        {has(settings_url) ? (
          <>
            <Spacer />
            <Small mb={0} center>
              Vous recevez ce récapitulatif selon vos préférences de notification. <A href={settings_url}>Modifier mes préférences</A>
            </Small>
          </>
        ) : null}
      </Block>
      <Block top={24} bottom={36}>
        <TeamSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}

NotificationsDigest.PreviewProps = {
  config: exampleConfig,
  recipient: { first_name: 'Claire' },
  digest: {
    period_label: '24 novembre 2026',
    count_label: '4 notifications',
    items: [
      {
        title: 'Paiement reçu : 3 815,16 €',
        case_reference: '533 591 210 00026',
        date: '09:14',
        description: "Chèque enregistré sous réserve d'encaissement.",
        url: 'https://app.exemple.fr/dossiers/123',
      },
      {
        title: "Nouvelle demande d'échéancier",
        case_reference: '315 065 292 00296',
        date: '11:02',
        url: 'https://app.exemple.fr/dossiers/124',
      },
      { title: 'Relance urgente envoyée', case_reference: '301 608 634 00012', date: '14:30' },
    ],
    more_count: 1,
  },
  action_url: 'https://app.exemple.fr/notifications',
  settings_url: 'https://app.exemple.fr/preferences',
} satisfies NotificationsDigestProps;
