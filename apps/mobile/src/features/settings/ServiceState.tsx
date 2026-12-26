import {
  BANK_CONNECTION_LABELS,
  bankData,
  formatDate,
  membersData,
  secretsData,
  SERVICE_STATE_LABELS,
  SERVICE_STATE_REASONS,
  SERVICE_STATUS_LABELS,
  servicesStatus,
  settingsSection,
  TCX_LICENCES,
  tcxApiOf,
  type ServiceSecret,
  type ServiceStateReason,
  type ServiceStatusId,
  type SettingsSection,
} from '@legarec/contracts';
import { View } from 'react-native';
import { useApi } from '../../lib/data';
import { Badge, Card, Failure, Loading, Txt } from '../../ui/kit';
import type { Tone } from '../../ui/theme';
import { RichText } from '../help/Blocks';
import { STATE_TONES } from '../help/services';
import { keyState } from './secrets';
import { Even } from '../../ui/even';

interface Line {
  id: string;
  label: string;
  /** A link is written as in the articles of the help: `[mots](/route)`. */
  hint: string;
  state: string;
  tone: Tone;
}
const SECRETS = '[Secrets et clés](/parametres/techniques/secrets)';
const waiting = (failed: boolean) => ({ state: failed ? 'Non lu' : 'Lecture…', tone: 'neutral' as const });

const Lines = ({ caption, lines }: { caption: string; lines: Line[] }) => (
  <View style={{ gap: 14 }} accessibilityLabel={caption}>
    {lines.map((line) => (
      <Even key={line.id} style={{ gap: 4 }}>
        <Txt kind="strong">{line.label}</Txt>
        <RichText text={line.hint} />
        <Badge label={line.state} tone={line.tone} />
      </Even>
    ))}
  </View>
);
function useKeys() {
  const { data, isError } = useApi(secretsData, '/secrets');
  /** `needed`: the mode in use cannot do without it; otherwise its absence is no warning. */
  return (label: string, hint: string, names: ServiceSecret[], needed = true): Line => ({
    id: names.join(),
    label,
    hint: `${hint} ${SECRETS}`,
    ...(data ? keyState(data.items, names, needed) : waiting(isError)),
  });
}
const savedMode = (data: SettingsSection, field = 'mode') => data.blocks.flatMap((block) => block.fields).find((one) => one.id === field)?.value ?? '';
const modeLine = (label: string, mode: string): Line => ({
  id: 'mode',
  label,
  hint: 'Réglage enregistré, plus bas sur cette page',
  state: mode,
  tone: mode === 'Production' ? 'success' : 'neutral',
});

/** The state of « État des services » for this service alone, then its conditions. */
function StateCard(props: {
  service: ServiceStatusId;
  works?: string;
  caption?: string;
  lines: (reason: ServiceStateReason | null, known: boolean) => Line[];
}) {
  const { service, works = 'Les envois partent pour de bon.', caption = 'Ce qu’il faut pour envoyer pour de bon', lines } = props;
  const { data, error, refetch } = useApi(servicesStatus, '/services-status');
  const found = data?.services.find((one) => one.id === service);
  return (
    <Card title="État du service">
      <Txt kind="small">{SERVICE_STATUS_LABELS[service]}</Txt>
      {found ? (
        <>
          <Badge label={SERVICE_STATE_LABELS[found.state]} tone={STATE_TONES[found.state].tone} />
          <Txt>{found.reason ? SERVICE_STATE_REASONS[found.reason] : works}</Txt>
        </>
      ) : error ? (
        <Failure error={error} onRetry={() => void refetch()} />
      ) : (
        <Loading />
      )}
      <Lines caption={caption} lines={lines(found?.reason ?? null, Boolean(found))} />
    </Card>
  );
}

function Telephony({ data }: { data: SettingsSection }) {
  const key = useKeys();
  // « Licence 3CX » (19/12/2026): with 4 extensions, neither the keys nor the address are asked for.
  const api = tcxApiOf(savedMode(data, 'licence') || TCX_LICENCES[0]);
  const needed = savedMode(data) === 'Production' && api;
  const places = useApi(settingsSection, '/settings/techniques/secrets');
  const team = useApi(membersData, '/members');
  const people = team.data?.members.filter((one) => one.role !== 'CREDITOR' && one.status === 'ACTIVE') ?? [];
  const extensions = people.filter((one) => one.extension).length;
  const address = (): Pick<Line, 'state' | 'tone'> => {
    if (!places.data) return waiting(places.isError);
    if (savedMode(places.data, 'instance')) return { state: 'Enregistrée', tone: 'success' };
    if (!api) return { state: 'Non utilisée avec cette licence', tone: 'neutral' };
    return needed ? { state: 'À saisir', tone: 'warning' } : { state: 'Non saisie', tone: 'neutral' };
  };
  return (
    <StateCard
      service="TELEPHONY"
      works="Legarec est relié à 3CX."
      caption="Ce qu’il faut pour relier 3CX"
      lines={() => [
        api
          ? key(
              'Deux clés de l’API 3CX',
              'Créées dans la console 3CX, avec la licence 8 postes, qui donne l’API Call Control.',
              ['TCX_API_CLIENT_ID', 'TCX_API_CLIENT_SECRET'],
              needed,
            )
          : {
              id: 'keys',
              label: 'Deux clés de l’API 3CX',
              hint: 'La licence 4 postes ne donne pas l’API Call Control : Legarec ne demande rien à 3CX.',
              state: 'Non utilisées avec cette licence',
              tone: 'neutral',
            },
        {
          id: 'address',
          label: 'Adresse du standard',
          hint: api
            ? 'L’adresse web de votre 3CX, en https. Au même endroit que ses clés.'
            : `Avec cette licence, elle ne sert qu’au bouton « Ouvrir 3CX » de la page Appels. ${SECRETS}`,
          ...address(),
        },
        {
          id: 'extensions',
          label: 'Postes de l’équipe',
          hint: api
            ? 'Sans poste, un collaborateur ne voit ni ses appels entrants ni son état. Liste plus bas sur cette page'
            : 'Affiché dans la page Appels. Avec cette licence, ni appel entrant ni état des postes. Liste plus bas sur cette page',
          ...(team.data ? { state: `${extensions} sur ${people.length}`, tone: extensions > 0 ? 'success' : 'warning' } : waiting(team.isError)),
        },
      ]}
    />
  );
}

function Letters({ data }: { data: SettingsSection }) {
  const key = useKeys();
  const mode = savedMode(data);
  // Read from the state of the service: it is only looked at once the server is in production.
  const director = (reason: ServiceStateReason | null): Pick<Line, 'state' | 'tone'> =>
    reason === 'DIRECTOR_CHOICE'
      ? { state: 'Test', tone: 'warning' }
      : reason === 'TEST_SERVER' || reason === 'NOT_IN_PRODUCTION'
        ? { state: 'Aussi nécessaire', tone: 'neutral' }
        : { state: 'Production', tone: 'success' };
  return (
    <StateCard
      service="LETTERS"
      lines={(reason) => [
        modeLine('Mode du serveur', mode),
        {
          id: 'director',
          label: 'Choix du Directeur',
          hint: '« Mode des courriers », par le Directeur seul : [Paramètres › Cabinet](/parametres/cabinet)',
          ...director(reason),
        },
        key('Clé de production MySendingBox', 'Poste et facture les courriers.', ['MYSENDINGBOX_API_KEY'], mode === 'Production'),
        key(
          'Clé de test MySendingBox',
          'Fabrique le courrier sans le poster.',
          ['MYSENDINGBOX_TEST_API_KEY'],
          mode !== 'Production' || reason === 'DIRECTOR_CHOICE',
        ),
        key('Clé La Poste', 'Facultative : complète le suivi des lettres recommandées.', ['LAPOSTE_API_KEY'], false),
      ]}
    />
  );
}

function Sms({ data }: { data: SettingsSection }) {
  const key = useKeys();
  const mode = savedMode(data);
  return (
    <StateCard
      service="SMS"
      lines={() => [
        modeLine('Mode des SMS', mode),
        key('Clé SMS Partner', 'Envoie les SMS et reçoit les réponses.', ['SMSPARTNER_API_KEY'], mode === 'Production'),
        {
          id: 'answers',
          label: 'Réponses des débiteurs',
          hint: 'Reçues à l’« Adresse de l’API », saisie dans Secrets et clés.',
          state: 'Automatique',
          tone: 'neutral',
        },
      ]}
    />
  );
}

/** What an incident of the mailboxes asks for: « Messagerie (OVH) » of the help page leads here. */
const MAILBOX_READING: Partial<Record<ServiceStateReason, { state: string; tone: Tone; hint: string }>> = {
  MAILBOX_FAILED: {
    state: 'Une boîte en erreur',
    tone: 'danger',
    hint: 'OVH a refusé un changement : la boîte concernée le dit dans la liste, avec « Gérer ».',
  },
  MAILBOX_NOT_READ: {
    state: 'En retard',
    tone: 'danger',
    hint: 'Au moins une boîte n’a pas été lue depuis 30 minutes. Si cela dure, changez le mot de passe de la boîte concernée avec « Gérer ».',
  },
  TEST_SERVER: { state: 'Simulée', tone: 'neutral', hint: 'Aucune vraie boîte n’est lue.' },
  NOT_IN_PRODUCTION: { state: 'Simulée', tone: 'neutral', hint: 'Aucune vraie boîte n’est lue.' },
};
/** Boîtes e-mail (22/12/2026). Its mode is set under E-mails. */
export function MailboxesState() {
  const key = useKeys();
  const emails = useApi(settingsSection, '/settings/techniques/emails');
  const mode = emails.data ? savedMode(emails.data, 'ovh-mode') : null;
  return (
    <StateCard
      service="MAILBOXES"
      works="Les boîtes sont lues et les réponses partent."
      caption="Ce qu’il faut pour relier les boîtes"
      lines={(reason, known) => [
        {
          ...modeLine('Mode des boîtes OVH', mode ?? waiting(emails.isError).state),
          hint: 'Réglé dans [Paramètres techniques › E-mails](/parametres/techniques/emails)',
        },
        key(
          'Trois clés de l’API OVH',
          'Pour créer, modifier ou supprimer une boîte. La lecture des messages n’en dépend pas.',
          ['OVH_API_APP_KEY', 'OVH_API_APP_SECRET', 'OVH_API_CONSUMER_KEY'],
          mode === 'Production',
        ),
        {
          id: 'reading',
          label: 'Lecture des messages',
          hint: 'Chaque boîte est relue toutes les quelques minutes.',
          state: known ? 'À jour' : 'Lecture…',
          tone: known ? 'success' : 'neutral',
          ...(reason ? MAILBOX_READING[reason] : undefined),
        },
      ]}
    />
  );
}

function Bank({ data }: { data: SettingsSection }) {
  const key = useKeys();
  const bank = useApi(bankData, '/accounting/bank');
  const connection = bank.data?.connection ?? null;
  const active = connection?.status === 'ACTIVE';
  const matching = savedMode(data, 'pointage');
  return (
    <Card title="État du service">
      <Txt kind="small">Lecture du compte dédié (GoCardless)</Txt>
      <Lines
        caption="Ce qu’il faut pour lire le compte dédié"
        lines={[
          modeLine('Mode de la lecture', savedMode(data)),
          key('Deux clés GoCardless', 'Identifiant et clé secrète.', ['GOCARDLESS_SECRET_ID', 'GOCARDLESS_SECRET_KEY'], savedMode(data) === 'Production'),
          {
            id: 'connection',
            label: 'Accord de la banque',
            hint: `${active && connection.consentUntil ? `Valable jusqu’au ${formatDate(connection.consentUntil)}.` : 'Donné pour 90 jours par le Directeur.'} [Trésorerie › Banque](/tresorerie?onglet=banque)`,
            ...(connection
              ? { state: BANK_CONNECTION_LABELS[connection.status], tone: active ? 'success' : 'warning' }
              : bank.data
                ? { state: 'Aucun', tone: 'neutral' }
                : waiting(bank.isError)),
          },
          {
            id: 'matching',
            label: 'Pointage des virements',
            hint: 'Réglage enregistré, plus bas sur cette page',
            state: matching,
            tone: matching === 'Désactivé' ? 'neutral' : 'success',
          },
        ]}
      />
    </Card>
  );
}

/** Above the settings of a service (19/12/2026): where it stands, and what it still needs. */
export function ServiceState({ page, data }: { page: string; data: SettingsSection }) {
  switch (page) {
    case 'telephonie':
      return <Telephony data={data} />;
    case 'courriers':
      return <Letters data={data} />;
    case 'smspartner':
      return <Sms data={data} />;
    case 'banque':
      return <Bank data={data} />;
    default:
      return null;
  }
}
