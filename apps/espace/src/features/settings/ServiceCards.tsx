import {
  BANK_CONNECTION_LABELS,
  bankData,
  formatDate,
  measureSms,
  membersData,
  secretsData,
  SERVICE_STATE_LABELS,
  SERVICE_STATE_REASONS,
  SERVICE_STATUS_LABELS,
  servicesStatus,
  settingsSection,
  tcxApiOf,
  TCX_LICENCES,
  type SettingsSection,
  type ServiceSecret,
  type ServiceStatusId,
} from '@legarec/contracts';
import { Badge, Carte, Champ, EtatListe, Tableau, type Tone } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useApi } from '../../app/data';
import { SERVICE_STATE_TONES } from '../help/ServicesStatusCard';
import css from './ServiceCards.module.css';

/** The sections of Paramètres techniques that say where their service stands and how it works (19/12/2026). */
export const SERVICE_PAGES = ['telephonie', 'courriers', 'smspartner', 'banque'] as const;
export type ServicePage = (typeof SERVICE_PAGES)[number];
export const isServicePage = (id: string): id is ServicePage => (SERVICE_PAGES as readonly string[]).includes(id);

interface Line {
  id: string;
  label: string;
  hint: ReactNode;
  state: string;
  tone: Tone;
}
const SECRETS = '/parametres/techniques/secrets';
const To = ({ to, children }: { to: string; children: string }) => (
  <Link to={to} className={layout.link}>
    {children}
  </Link>
);

/** What a service needs to run for real, each line with where it stands. */
function Lines({ caption, lines }: { caption: string; lines: Line[] }) {
  return (
    <ul className={layout.list} aria-label={caption}>
      {lines.map((line) => (
        <li key={line.id} className={css.line}>
          <span className={layout.text}>
            <strong>{line.label}</strong>
            <span className={layout.hint}>{line.hint}</span>
          </span>
          <Badge label={line.state} tone={line.tone} />
        </li>
      ))}
    </ul>
  );
}

/** Whether a key is recorded: its name and its state alone are ever read, never its value. */
function useKeys() {
  const { data, isError } = useApi(secretsData, '/secrets');
  /** `needed`: the mode in use cannot do without it; otherwise its absence is no warning. */
  return (label: string, hint: string, names: ServiceSecret[], needed = true): Line => {
    const missing = names.filter((name) => !data?.items.some((item) => item.name === name && item.status !== 'REVOKED'));
    return {
      id: names.join(),
      label,
      hint: (
        <>
          {hint} <To to={SECRETS}>Secrets et clés</To>
        </>
      ),
      ...(!data
        ? { state: isError ? 'Non lu' : 'Lecture…', tone: 'neutral' as const }
        : missing.length
          ? {
              state: names.length > 1 && missing.length < names.length ? 'Incomplet' : needed ? 'À saisir' : 'Non saisie',
              tone: needed ? ('warning' as const) : ('neutral' as const),
            }
          : { state: 'Enregistrée', tone: 'success' as const }),
    };
  };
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
function StateCard({
  service,
  works = 'Les envois partent pour de bon.',
  caption = 'Ce qu’il faut pour envoyer pour de bon',
  children,
}: {
  service: ServiceStatusId;
  works?: string;
  caption?: string;
  children: (reason: string | null) => Line[];
}) {
  const { data, isError, refetch } = useApi(servicesStatus, '/services-status');
  const found = data?.services.find((one) => one.id === service);
  return (
    <Carte title="État du service" description={SERVICE_STATUS_LABELS[service]} padding="none">
      {!found ? (
        <EtatListe kind={isError ? 'error' : 'loading'} compact count={1} onAction={() => void refetch()} />
      ) : (
        <p className={css.state}>
          <Badge label={SERVICE_STATE_LABELS[found.state]} tone={SERVICE_STATE_TONES[found.state].tone} icon={SERVICE_STATE_TONES[found.state].icon} />
          <span>{found.reason ? SERVICE_STATE_REASONS[found.reason] : works}</span>
        </p>
      )}
      <Lines caption={caption} lines={children(found?.reason ?? null)} />
    </Carte>
  );
}

/**
 * Options of « Téléphonie » that nothing in Legarec reads (19/12/2026, question 528): kept as they are, said beside each one
 * where it is really decided.
 */
export const DECIDED_ELSEWHERE: Record<string, string> = {
  shown: 'Se règle dans 3CX',
  t1: 'Se règle dans 3CX',
  t2: 'Sans effet pour l’instant',
  t3: 'Se règle dans Assistant IA',
  t4: 'Toujours actif en production',
};
/** What the licence of 4 extensions, without the API, leaves aside (19/12/2026): said beside each line instead. */
const WITHOUT_API: Record<string, string> = {
  'instance-link': 'Non utilisée avec cette licence',
  records: 'Pas avec la licence 4 postes',
  t4: 'Pas avec la licence 4 postes',
};
/** The note beside an option of « Téléphonie », with the licence saved. */
export const telephonyNote = (field: string, licence: string | undefined): string | undefined =>
  (!tcxApiOf(licence) ? WITHOUT_API[field] : undefined) ?? DECIDED_ELSEWHERE[field];

/** A line that the licence of 4 extensions does not use (19/12/2026): never asked for. */
const UNUSED = { state: 'Non utilisées avec cette licence', tone: 'neutral' as const };

function TelephonyState({ data }: { data: SettingsSection }) {
  const key = useKeys();
  const mode = savedMode(data);
  // « Licence 3CX » (19/12/2026): with 4 extensions, neither the keys nor the address are asked for.
  const licence = savedMode(data, 'licence') || TCX_LICENCES[0];
  const api = tcxApiOf(licence);
  const needed = mode === 'Production' && api;
  const places = useApi(settingsSection, '/settings/techniques/secrets');
  const address = places.data ? savedMode(places.data, 'instance') : null;
  const team = useApi(membersData, '/members');
  const people = team.data?.members.filter((one) => one.role !== 'CREDITOR' && one.status === 'ACTIVE') ?? [];
  const extensions = people.filter((one) => one.extension).length;
  return (
    <StateCard service="TELEPHONY" works="Legarec est relié à 3CX." caption="Ce qu’il faut pour relier 3CX">
      {() => [
        modeLine('Mode de la téléphonie', mode),
        { id: 'licence', label: 'Licence 3CX', hint: 'Réglage enregistré, plus bas sur cette page', state: licence, tone: 'neutral' },
        api
          ? key(
              'Deux clés de l’API 3CX',
              'Créées dans la console 3CX, avec la licence 8 postes, qui donne l’API Call Control.',
              ['TCX_API_CLIENT_ID', 'TCX_API_CLIENT_SECRET'],
              needed,
            )
          : {
              id: 'TCX_API_CLIENT_ID,TCX_API_CLIENT_SECRET',
              label: 'Deux clés de l’API 3CX',
              hint: 'La licence 4 postes ne donne pas l’API Call Control : Legarec ne demande rien à 3CX.',
              ...UNUSED,
            },
        {
          id: 'address',
          label: 'Adresse du standard',
          hint: api ? (
            <>
              L’adresse web de votre 3CX, en https. <To to={SECRETS}>Secrets et clés</To>
            </>
          ) : (
            <>
              Avec cette licence, elle ne sert qu’au bouton « Ouvrir 3CX » de la page Appels. <To to={SECRETS}>Secrets et clés</To>
            </>
          ),
          ...(address === null
            ? { state: places.isError ? 'Non lu' : 'Lecture…', tone: 'neutral' as const }
            : address
              ? { state: 'Enregistrée', tone: 'success' as const }
              : !api
                ? { state: 'Non utilisée avec cette licence', tone: 'neutral' as const }
                : { state: needed ? 'À saisir' : 'Non saisie', tone: needed ? ('warning' as const) : ('neutral' as const) }),
        },
        {
          id: 'extensions',
          label: 'Postes de l’équipe',
          hint: api
            ? 'Sans poste, un collaborateur ne voit ni ses appels entrants ni son état. Liste plus bas sur cette page'
            : 'Affiché dans la page Appels. Avec cette licence, ni appel entrant ni état des postes. Liste plus bas sur cette page',
          ...(team.data
            ? { state: `${extensions} sur ${people.length}`, tone: extensions > 0 ? ('success' as const) : ('warning' as const) }
            : { state: team.isError ? 'Non lu' : 'Lecture…', tone: 'neutral' as const }),
        },
      ]}
    </StateCard>
  );
}

function LettersState({ data }: { data: SettingsSection }) {
  const key = useKeys();
  const mode = savedMode(data);
  return (
    <StateCard service="LETTERS">
      {(reason) => [
        modeLine('Mode du serveur', mode),
        {
          id: 'director',
          label: 'Choix du Directeur',
          hint: (
            <>
              « Mode des courriers », par le Directeur seul : <To to="/parametres/cabinet">Paramètres › Cabinet</To>
            </>
          ),
          // Read from the state of the service: it is only looked at once the server is in production.
          ...(reason === 'DIRECTOR_CHOICE'
            ? { state: 'Test', tone: 'warning' as const }
            : reason === 'TEST_SERVER' || reason === 'NOT_IN_PRODUCTION'
              ? { state: 'Aussi nécessaire', tone: 'neutral' as const }
              : { state: 'Production', tone: 'success' as const }),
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
    </StateCard>
  );
}
function SmsState({ data }: { data: SettingsSection }) {
  const key = useKeys();
  return (
    <StateCard service="SMS">
      {() => [
        modeLine('Mode des SMS', savedMode(data)),
        key('Clé SMS Partner', 'Envoie les SMS et reçoit les réponses.', ['SMSPARTNER_API_KEY'], savedMode(data) === 'Production'),
        {
          id: 'answers',
          label: 'Réponses des débiteurs',
          hint: (
            <>
              Reçues à l’« Adresse de l’API » : <To to={SECRETS}>Secrets et clés</To>
            </>
          ),
          state: 'Automatique',
          tone: 'neutral',
        },
      ]}
    </StateCard>
  );
}
function BankState({ data }: { data: SettingsSection }) {
  const key = useKeys();
  const bank = useApi(bankData, '/accounting/bank');
  const connection = bank.data?.connection ?? null;
  const matching = savedMode(data, 'pointage');
  const lines: Line[] = [
    modeLine('Mode de la lecture', savedMode(data)),
    key('Deux clés GoCardless', 'Identifiant et clé secrète.', ['GOCARDLESS_SECRET_ID', 'GOCARDLESS_SECRET_KEY'], savedMode(data) === 'Production'),
    {
      id: 'connection',
      label: 'Accord de la banque',
      hint: (
        <>
          {connection?.status === 'ACTIVE' && connection.consentUntil
            ? `Valable jusqu’au ${formatDate(connection.consentUntil)}. `
            : 'Donné pour 90 jours par le Directeur. '}
          <To to="/comptabilite?onglet=banque">Comptabilité › Banque</To>
        </>
      ),
      ...(connection
        ? { state: BANK_CONNECTION_LABELS[connection.status], tone: connection.status === 'ACTIVE' ? ('success' as const) : ('warning' as const) }
        : { state: bank.data ? 'Aucun' : bank.isError ? 'Non lu' : 'Lecture…', tone: 'neutral' as const }),
    },
    {
      id: 'matching',
      label: 'Pointage des virements',
      hint: 'Réglage enregistré, plus bas sur cette page',
      state: matching,
      tone: matching === 'Désactivé' ? 'neutral' : 'success',
    },
  ];
  return (
    <Carte title="État du service" description="Lecture du compte dédié (GoCardless)" padding="none">
      <Lines caption="Ce qu’il faut pour lire le compte dédié" lines={lines} />
    </Carte>
  );
}

const Steps = ({ items }: { items: ReactNode[] }) => (
  <ol className={css.steps}>
    {items.map((item, index) => (
      <li key={index}>{item}</li>
    ))}
  </ol>
);
const Facts = ({ items }: { items: [string, ReactNode][] }) => (
  <dl className={layout.stacked}>
    {items.map(([name, text]) => (
      <div key={name}>
        <dt>{name}</dt>
        <dd>{text}</dd>
      </div>
    ))}
  </dl>
);
/** What happens in each case: two columns, one under the other on a phone. */
const Cases = ({ caption, heads, rows }: { caption: string; heads: [string, string]; rows: [string, string][] }) => (
  <Tableau
    caption={caption}
    hideCaption
    tight
    bordered={false}
    narrowCards
    sticky={false}
    rows={rows.map(([name, text]) => ({ id: name, text }))}
    rowId={(row) => row.id}
    rowLabel={(row) => row.id}
    columns={[
      { key: 'name', label: heads[0], value: (row) => ({ text: row.id, strong: true }) },
      { key: 'text', label: heads[1], value: (row) => ({ text: row.text }) },
    ]}
  />
);

function TelephonyGuide() {
  return (
    <>
      <Carte title="Ce qui se passe selon le mode" padding="none">
        <Cases
          caption="Téléphonie selon le mode"
          heads={['Mode', 'Ce qui se passe']}
          rows={[
            ['Production', 'L’application 3CX de chacun passe l’appel. Legarec affiche les appels entrants et l’état des postes, et peut raccrocher.'],
            ['Simulé', 'Rien n’est demandé à 3CX. La page Appels montre des débiteurs d’exemple, sous un bandeau qui le signale.'],
            ['Production sans clé ni adresse', 'Les appels entrants et l’état des postes ne s’affichent pas. « État du service » dit ce qui manque.'],
          ]}
        />
      </Carte>
      <Carte title="Ce qui change selon la licence" padding="none">
        <Cases
          caption="Téléphonie selon la licence 3CX"
          heads={['Licence', 'Ce que fait Legarec']}
          rows={[
            [
              TCX_LICENCES[0],
              'L’API Call Control de 3CX, avec ses deux clés et l’adresse du standard : appels entrants, état des postes, raccrochage depuis Legarec, enregistrements retrouvés et écoutés dans Legarec.',
            ],
            [
              TCX_LICENCES[1],
              'Rien n’est demandé à 3CX. L’appel part de l’application 3CX par le lien d’appel ; Legarec chronomètre l’appel et garde la fiche. Pas de fenêtre d’appel entrant, pas d’état des postes, pas de raccrochage depuis Legarec, aucun enregistrement cherché ni écouté depuis Legarec. Les clés et l’adresse ne sont pas demandées.',
            ],
          ]}
        />
      </Carte>
      <Carte title="D’un appel au dossier">
        <Steps
          items={[
            <>
              Le collaborateur appelle depuis <To to="/appels">Appels</To>, ou depuis la fiche d’un dossier : son application 3CX compose le numéro.
            </>,
            'Avec la licence 8 postes, un débiteur connu qui appelle ouvre la fenêtre « Appel entrant », en cinq secondes au plus.',
            'Avec la licence 8 postes, l’état des postes (disponible, en pause, en appel, absent) est relu toutes les quinze secondes.',
            'Après l’appel, la fiche enregistre le résultat dans l’historique du dossier.',
            'Avec la licence 8 postes, 3CX dépose l’enregistrement sur ce serveur. Il s’écoute dans Legarec pendant six mois, si l’appel a été annoncé comme enregistré.',
          ]}
        />
      </Carte>
      <Carte title="Où se décide chaque option" description="Ces options de la carte « Téléphonie » ne commandent rien dans Legarec." padding="none">
        <Cases
          caption="Où se décide chaque option de la téléphonie"
          heads={['Option', 'Où elle se décide']}
          rows={[
            ['Numéro affiché', 'Dans 3CX, règles d’appels sortants.'],
            ['Enregistrer les appels', 'Dans 3CX, comme le message d’information du début d’appel.'],
            ['Composition automatique', 'Nulle part pour l’instant : chaque appel est lancé par un collaborateur.'],
            ['Fiche débiteur à l’appel entrant', 'Toujours active quand la téléphonie est en production.'],
            ['Transcription des appels', 'Dans Paramètres › Assistant IA. Elle n’est faite qu’à la demande, après l’appel.'],
          ]}
        />
      </Carte>
      <Carte title="Réglages voisins">
        <Facts
          items={[
            [
              'Plages et plafonds d’appels',
              <>
                <To to="/parametres/relances">Paramètres › Relances</To>.
              </>,
            ],
            [
              'Transcription et résumé',
              <>
                <To to="/parametres/ia">Paramètres › Assistant IA</To>.
              </>,
            ],
            [
              'Écoute des enregistrements',
              'Directeur, Responsable du recouvrement et Développeur avec la délégation administrative. Chaque écoute est notée au journal d’audit.',
            ],
            [
              'En savoir plus',
              <>
                <To to="/aide/qualifier-un-appel">L’aide sur les appels</To>.
              </>,
            ],
          ]}
        />
      </Carte>
    </>
  );
}

function LettersGuide() {
  return (
    <>
      <Carte title="Ce qui part selon le mode" padding="none">
        <Cases
          caption="Courriers selon les deux modes"
          heads={['Serveur et Directeur', 'Ce qui se passe']}
          rows={[
            ['Les deux en production', 'Le courrier est imprimé, posté et facturé par MySendingBox.'],
            ['L’un des deux en test', 'Le courrier est fabriqué sur le compte test : rien n’est posté ni facturé.'],
            ['Clé absente', 'Rien ne part tant que la clé du mode en cours n’est pas saisie.'],
          ]}
        />
      </Carte>
      <Carte title="Du courrier validé à la preuve">
        <Steps
          items={[
            'Un collaborateur relit le récapitulatif et confirme l’envoi. Rien ne part sans cette confirmation.',
            'MySendingBox imprime et poste, en noir et blanc, au recto.',
            'MySendingBox et La Poste donnent le suivi ; l’application le relit toutes les six heures.',
            <>
              Statut, preuve de dépôt et accusé de réception arrivent dans le dossier et dans <To to="/documents/courriers">Suivi des courriers</To>.
            </>,
          ]}
        />
      </Carte>
      <Carte title="Règles appliquées à chaque courrier">
        <Facts
          items={[
            ['Premier courrier', 'Toujours une lettre recommandée avec accusé de réception, pour la relance amiable.'],
            [
              'Adresse',
              'Trois lignes de 45 caractères au plus, puis le code postal et la ville. Une adresse trop longue n’est jamais coupée : le courrier ne part pas.',
            ],
            ['Courrier retourné', 'L’adresse est à vérifier : aucun autre courrier ne part avant sa confirmation ou sa correction.'],
            [
              'Plafond par débiteur',
              <>
                Réglé dans <To to="/parametres/relances">Paramètres › Relances</To>.
              </>,
            ],
            [
              'Texte et signature',
              <>
                <To to="/parametres/modeles">Modèles de documents</To> et <To to="/parametres/cabinet">Paramètres › Cabinet</To>.
              </>,
            ],
          ]}
        />
      </Carte>
    </>
  );
}

const EXAMPLE = 'Bonjour, votre dossier LGR-2026-00181 attend votre reponse. Cabinet Legarec, 01 87 88 02 98.';
/** How many SMS a text takes, as the page SMS counts it: nothing is sent nor saved. */
function SmsMeter() {
  const [text, setText] = useState(EXAMPLE);
  const measure = measureSms(text);
  return (
    <Carte title="Mesurer un SMS" description="Collez un texte pour savoir combien de SMS il compte. Rien n’est envoyé, ni enregistré.">
      <div className={layout.stack}>
        <Champ type="textarea" label="Texte à mesurer" value={text} rows={3} onChange={setText} />
        <p role="status" className={css.measure}>
          <strong>
            {measure.length} caractère{measure.length > 1 ? 's' : ''} · {measure.segments} SMS
          </strong>
          <span className={layout.hint}>
            {measure.unicode
              ? `À cause de ${measure.unicodeChars
                  .slice(0, 5)
                  .map((char) => `« ${char} »`)
                  .join(', ')}, un SMS ne compte que 70 caractères au lieu de 160.`
              : 'Un SMS compte 160 caractères ; au-delà, 153 par SMS.'}{' '}
            La mention STOP, ajoutée à l’envoi, compte en plus.
          </span>
        </p>
      </div>
    </Carte>
  );
}
function SmsGuide() {
  return (
    <>
      <Carte title="Ce qui part selon le mode" padding="none">
        <Cases
          caption="SMS selon le mode"
          heads={['Mode', 'Ce qui se passe']}
          rows={[
            ['Production', 'Les SMS partent par SMS Partner, depuis son numéro court. Les réponses arrivent dans la conversation.'],
            ['Simulé', 'Aucun SMS ne part : ni message, ni code d’accès, ni alerte.'],
            ['Production sans clé', 'Les envois attendent la clé SMS Partner : rien ne part.'],
          ]}
        />
      </Carte>
      <Carte title="De l’envoi à la réponse">
        <Steps
          items={[
            'Le SMS part pendant les plages autorisées, jamais le dimanche ni un jour férié.',
            'Son état est relu chaque minute : distribué ou non distribué, en rouge dans la conversation.',
            <>
              Le débiteur répond au numéro court : sa réponse s’affiche dans <To to="/sms">SMS</To>, en moins d’une minute.
            </>,
            'S’il répond STOP, plus aucun SMS ne part vers ce numéro.',
          ]}
        />
      </Carte>
      <SmsMeter />
      <Carte title="Où se règle le reste">
        <Facts
          items={[
            [
              'Plages et plafonds',
              <>
                Heures d’envoi et nombre de SMS par débiteur : <To to="/parametres/relances">Paramètres › Relances</To>.
              </>,
            ],
            [
              'Mentions et lien de paiement',
              <>
                <To to="/parametres/sms">Paramètres › SMS</To>.
              </>,
            ],
            [
              'Levée d’un STOP',
              'Dans la conversation, à la demande du débiteur. SMS Partner garde sa propre liste : le numéro peut aussi devoir en être retiré.',
            ],
          ]}
        />
      </Carte>
    </>
  );
}

function BankGuide() {
  return (
    <>
      <Carte title="De la banque à la facture">
        <Steps
          items={[
            'Le Directeur donne son accord sur la page de sa banque, pour 90 jours. Un rappel part dix jours avant la fin.',
            'Le compte dédié est lu quatre fois par jour. Sans connexion, un relevé CAMT.053 ou OFX s’importe à la main.',
            'Chaque crédit est comparé aux dossiers et, si le pointage est actif, aux factures impayées.',
            <>
              Un collaborateur valide dans <To to="/comptabilite?onglet=banque">Comptabilité › Banque</To>, ou l’application pointe seule un virement sûr.
            </>,
          ]}
        />
      </Carte>
      <Carte title="Comment un virement est pointé" description="Les cas, du plus sûr au moins sûr, quand le pointage est actif." padding="none">
        <Cases
          caption="Pointage d’un virement selon le cas"
          heads={['Cas', 'Ce qui se passe']}
          rows={[
            ['Numéro de facture et montant exact', 'Sûr. En « Automatique », pointé si un virement « À rapprocher » du même montant attend ; sinon proposé.'],
            ['Payeur reconnu, montant exact, une seule facture', 'Même chose.'],
            ['Plusieurs factures, paiement partiel, petit écart', 'Proposé, à valider ou rejeter.'],
            ['Plusieurs factures possibles', 'Jamais pointé seul : un collaborateur choisit.'],
            ['Rien de tout cela', 'Non identifié, à associer à un dossier à la main.'],
          ]}
        />
      </Carte>
      <Carte title="Garanties">
        <Facts
          items={[
            ['Lecture seule', 'Aucun paiement ne peut être lancé depuis Legarec.'],
            ['Données gardées', 'Date, montant, nom de l’émetteur et libellé, dix ans. Le compte de l’émetteur n’est gardé que sous une empreinte.'],
            ['Erreur de pointage', '« Annuler » reste possible dix minutes pour un pointage automatique, une minute pour une validation.'],
            [
              'En savoir plus',
              <>
                <To to="/aide/comptabilite#pointage">L’aide sur le pointage des virements</To>.
              </>,
            ],
          ]}
        />
      </Carte>
    </>
  );
}

/** Above the settings: where the service stands, and what it still needs. */
export function ServiceState({ page, data }: { page: ServicePage; data: SettingsSection }) {
  if (page === 'telephonie') return <TelephonyState data={data} />;
  if (page === 'courriers') return <LettersState data={data} />;
  return page === 'smspartner' ? <SmsState data={data} /> : <BankState data={data} />;
}
/** Under the settings: what they change, how the service works, where the rest is set. Nothing here can be changed. */
export function ServiceGuide({ page }: { page: ServicePage }) {
  if (page === 'telephonie') return <TelephonyGuide />;
  if (page === 'courriers') return <LettersGuide />;
  return page === 'smspartner' ? <SmsGuide /> : <BankGuide />;
}
