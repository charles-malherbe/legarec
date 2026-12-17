import { exampleConfig, type FirmConfig } from '../config';
import { AppEmail, Block, Button, DetailsTable, greeting, H1, has, P, TeamSignature } from '../components';
import { colors } from '../theme';

/** Nouveau message ou nouvelle pièce sur un dossier. Destinataire : créancier. */
export interface CreditorNewActivityProps {
  config: FirmConfig;
  recipient?: { first_name?: string | null } | null;
  case: { reference: string };
  debtor: { company_name: string };
  activity: {
    /** Vrai pour une pièce, faux pour un message. */
    is_document: boolean;
    author?: string | null;
    date?: string | null;
    document_name?: string | null;
    /** Objet du message. */
    subject?: string | null;
  };
  action_url: string;
}

const kind = (p: CreditorNewActivityProps) => (p.activity.is_document ? 'Nouvelle pièce' : 'Nouveau message');

export const subject = (p: CreditorNewActivityProps) => `${kind(p)} : dossier ${p.case.reference}`;

export default function CreditorNewActivity(props: CreditorNewActivityProps) {
  const { config, recipient, case: dossier, debtor, activity, action_url } = props;
  return (
    <AppEmail
      config={config}
      subject={subject(props)}
      preview={`${kind(props)} sur le dossier ${dossier.reference}.`}
      barColor={colors.navy}
    >
      <Block top={28} bottom={8}>
        <H1>{activity.is_document ? 'Nouvelle pièce sur un dossier' : 'Nouveau message sur un dossier'}</H1>
        <P>{greeting(recipient?.first_name)}</P>
        <P>
          {activity.is_document ? 'Une nouvelle pièce a été ajoutée' : 'Un nouveau message a été publié'} sur le dossier n°{' '}
          <strong>{dossier.reference}</strong>
          {has(activity.author) ? ` par ${activity.author}` : null}
          {has(activity.date) ? ` le ${activity.date}` : null}.
        </P>
        <DetailsTable
          rows={[
            { label: 'Dossier', value: dossier.reference },
            { label: 'Débiteur', value: debtor.company_name },
            { label: 'Pièce', value: activity.document_name, show: has(activity.document_name) },
            { label: 'Objet', value: activity.subject, show: has(activity.subject) },
          ]}
        />
        <P>Pour des raisons de confidentialité, son contenu n'est consultable que dans votre espace.</P>
        <Button href={action_url}>Ouvrir le dossier</Button>
      </Block>
      <Block top={24} bottom={36}>
        <TeamSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}

CreditorNewActivity.PreviewProps = {
  config: exampleConfig,
  recipient: { first_name: 'Claire' },
  debtor: { company_name: 'KAREGEST' },
  case: { reference: '533 591 210 00026' },
  activity: { is_document: true, document_name: 'Preuve de virement.pdf', author: 'KAREGEST', date: '24/11/2026' },
  action_url: 'https://app.exemple.fr/dossiers/123',
} satisfies CreditorNewActivityProps;
