import { companyName, firstNameCase, formatCents, fullName, siretText, teamData, type Agent } from '@legarec/contracts';
import {
  Avatar,
  Badge,
  Bouton,
  Carte,
  EtatListe,
  HistogrammeGroupe,
  Identifiant,
  Legende,
  PageHeader,
  Pagination,
  Progression,
  Tableau,
  Toolbar,
  type AvatarProps,
  type Tone,
} from '@legarec/ui';
import { useState, type ReactNode } from 'react';
import { Link, Navigate } from 'react-router';
import { useApi } from '../../app/data';
import { useExport } from '../../app/exportFile';
import { useCurrentUser } from '../../app/session';
import layout from '@legarec/ui/layout.module.css';
import { pageOf } from '../../shared/paging';
import { listState, matches } from '../../shared/listState';
import { useTranscription } from '../calls/TranscriptionAppel';
import { useRecording } from '../calls/useRecording';
import { MembersCard } from './MembersCard';
import css from './Team.module.css';

const PRESENCE: Record<Agent['presence'], { avatar: AvatarProps['presence']; tone: Tone }> = {
  CALL: { avatar: 'call', tone: 'success' },
  AVAILABLE: { avatar: 'dispo', tone: 'info' },
  PAUSE: { avatar: 'pause', tone: 'warning' },
  AWAY: { avatar: 'off', tone: 'neutral' },
};
const today = () => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Paris' }).format(new Date());
const PERIODS = [
  ['day', 'Aujourd’hui', '', 'aujourd’hui'],
  ['week', '7 jours', '7 derniers jours', 'sur 7 jours'],
  ['month', '30 jours', '30 derniers jours', 'sur 30 jours'],
] as const;

const STATS = ['Appels passés', 'Taux de joignabilité', 'Promesses obtenues', 'Encaissé', 'Durée moyenne'];
/** The calls of an hour, in the colour the hand-drawn bars had. */
const HOURS = [{ name: 'Appels', color: 'var(--data-2)' }];

/**
 * `/equipe`: the accounts for the Developer, who reads no report; for the others, the section « Équipe » of « Rapports »
 * (13/12/2026), where old links and the shortcut T lead. The Gestionnaire is refused before (`canOpen`).
 */
export function TeamRoute() {
  const user = useCurrentUser();
  return user.role === 'DEVELOPER' ? <TeamPage /> : <Navigate to="/rapports?onglet=equipe" replace />;
}

/** `sections`: the tabs of « Rapports », shown under its header when the page is one of its sections. */
export function TeamPage({ sections }: { sections?: ReactNode }) {
  const user = useCurrentUser();
  // The Developer supports accounts but sees neither activity nor calls.
  if (user.role === 'DEVELOPER')
    return (
      <>
        <PageHeader title="Équipe" description="Comptes des collaborateurs et postes 3CX" />
        <MembersCard />
      </>
    );
  return <Activity sections={sections} />;
}

function Activity({ sections }: { sections?: ReactNode }) {
  const [period, setPeriod] = useState<(typeof PERIODS)[number][0]>('day');
  const { data, isPending, error, refetch } = useApi(teamData, `/team?period=${period}`);
  const { exporting, exportFile } = useExport();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('');
  const [who, setWho] = useState('all');
  const [creditor, setCreditor] = useState('all');
  // The recording of a call, read from the API and played in memory (question 245); one at a time.
  const { playing, unheard, listen } = useRecording();
  const readTranscript = useTranscription();
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const agents = data?.agents ?? [];
  // Connected only when the answer says so: while it loads, after an error, or before 3CX, presence, calls, goals,
  // promises and durations are unknown, and none is shown.
  const telephony = data?.telephony === true;
  // Without the calls, the search finds a manager (06/12/2026).
  const shownAgents = telephony ? agents : agents.filter((item) => matches(query, item.name, item.scope));
  const current = agents.find((item) => item.id === selected) ?? shownAgents[0] ?? agents[0];
  const total = (key: 'calls' | 'goal' | 'reached' | 'promises' | 'promisedAmount' | 'cashed') => agents.reduce((sum, item) => sum + item[key], 0);
  const calls = (data?.calls ?? []).filter(
    (item) =>
      (who === 'all' || item.agentId === who) &&
      (creditor === 'all' || item.creditor === creditor) &&
      matches(query, item.agent, item.debtor, item.creditor, item.siret),
  );
  const paged = pageOf(calls, page, size);
  const state = listState({
    pending: isPending,
    error,
    count: calls.length,
    query,
    empty: 'Aucun appel',
    emptyText: 'Aucun appel passé sur la période pour ce gestionnaire.',
    noResultText: 'Vérifiez l’orthographe, ou cherchez par numéro SIRET, SIREN ou de facture.',
    onRetry: () => void refetch(),
    onClear: () => setQuery(''),
  });
  // Promises are read by Legarec from the call sheets and the payment plans: shown without the telephony when the answer says so.
  const promised = telephony || data?.promises === true;
  const kept = data?.summary?.promisesKept ?? data?.promisesKept ?? null;
  const promisesStat = {
    label: 'Promesses obtenues',
    value: data ? `${total('promises')} · ${formatCents(total('promisedAmount'), { decimals: 'never' })}` : '',
    sub: kept === null ? 'fiches d’appel et échéanciers' : `${kept} % tenues sur 30 jours`,
  };
  // The monthly goal of collections, typed in Paramètres: against the 30 days only.
  const goal = period === 'month' && data?.cashGoal ? data.cashGoal : null;
  const cashedStat = {
    label: 'Encaissé',
    value: formatCents(total('cashed'), { decimals: 'never' }),
    sub: goal ? `objectif ${formatCents(goal, { decimals: 'never' })} par mois` : 'paiements reçus sur la période',
    tone: 'success' as const,
    ...(goal ? { bar: (total('cashed') / goal) * 100, barTone: 'success' as const } : {}),
  };
  const unknown = { value: '—', sub: 'avec la téléphonie (3CX)' };
  const span = period === 'day' ? `Aujourd’hui, ${today()}` : PERIODS.find(([id]) => id === period)?.[2];
  const online = agents.filter((item) => item.presence !== 'AWAY').length;
  return (
    <>
      <PageHeader
        title={sections ? 'Rapports' : 'Équipe'}
        loading={isPending}
        description="Activité des gestionnaires et appels passés · réservé aux responsables et à la direction"
        status={data && telephony ? { label: `${online} gestionnaires en ligne sur ${agents.length}`, tone: 'success' } : undefined}
        statsLabel="Activité de l'équipe"
        stats={
          !data
            ? // Loading: the frames of the figures, and no word under them. After an error: nothing.
              isPending
              ? STATS.map((label) => ({ label, value: '' }))
              : []
            : telephony
              ? [
                  {
                    label: 'Appels passés',
                    value: data ? `${total('calls').toLocaleString('fr-FR')} / ${total('goal').toLocaleString('fr-FR')}` : '',
                    bar: data ? (total('calls') / Math.max(1, total('goal'))) * 100 : 0,
                    barTone: 'marine',
                    sub: 'objectif de l’équipe',
                  },
                  {
                    label: 'Taux de joignabilité',
                    value: data ? `${Math.round((total('reached') / Math.max(1, total('calls'))) * 100)} %` : '',
                    sub: `${total('reached')} débiteurs joints`,
                  },
                  promisesStat,
                  cashedStat,
                  { label: 'Durée moyenne', value: data.summary?.averageDuration ?? '—', sub: 'par appel abouti' },
                ]
              : [
                  { label: 'Appels passés', ...unknown },
                  { label: 'Taux de joignabilité', ...unknown },
                  promised ? promisesStat : { label: 'Promesses obtenues', ...unknown },
                  cashedStat,
                  { label: 'Durée moyenne', ...unknown },
                ]
        }
        actions={[
          { label: 'Exporter le rapport', loading: exporting, onPress: () => void exportFile(`/team/export?period=${period}`) },
          { label: 'Objectifs de l’équipe', primary: true, kbd: 'N', href: '/parametres/regles' },
        ]}
      />
      {sections}
      <Toolbar
        label="Période et filtres"
        tabsLabel="Période"
        placeholder={telephony ? 'Gestionnaire, débiteur, SIRET…' : 'Gestionnaire, créancier suivi…'}
        query={query}
        onQuery={setQuery}
        tabs={PERIODS.map(([id, label]) => ({ label, selected: id === period, pick: () => setPeriod(id) }))}
        filters={
          telephony
            ? [
                {
                  label: 'Créancier',
                  value: creditor,
                  options: [
                    { value: 'all', label: 'Tous les créanciers' },
                    ...[...new Set((data?.calls ?? []).map((item) => item.creditor))].map((value) => ({ value, label: companyName(value) })),
                  ],
                  onChange: setCreditor,
                },
              ]
            : []
        }
      />
      {!data ? (
        <div className={layout.card}>
          <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
        </div>
      ) : (
        <>
          {/* What needs acting on first (17/12/2026), above the managers and their detail. */}
          {data.alerts.length > 0 && (
            <Carte title="Points d'attention" padding="none">
              <ul className={layout.list}>
                {data.alerts.map((text) => (
                  <li key={text}>
                    <span aria-hidden className={layout.dot} data-tone="warning" />
                    <span className={layout.grow}>{text}</span>
                  </li>
                ))}
              </ul>
            </Carte>
          )}
          <div className={layout.columns}>
            <div className={layout.wide}>
              <Carte
                title="Gestionnaires"
                description={`${span} · cliquez sur une ligne pour le détail`}
                padding="none"
                footer={
                  <Legende
                    items={[
                      {
                        term: 'Téléphonie',
                        text: telephony
                          ? 'statuts et appels synchronisés avec 3CX'
                          : promised
                            ? 'non connectée : statuts et appels s’afficheront avec 3CX'
                            : 'non connectée : statuts, appels et promesses s’afficheront avec 3CX',
                      },
                      {
                        term: 'Usage',
                        text: 'organiser le travail et former, sans classement ; gestionnaires informés (article L1222-4 du Code du travail), CSE informé et consulté s’il existe',
                      },
                      { term: 'Chiffres individuels', text: 'réservés au Directeur et au Responsable' },
                      { term: 'Enregistrements d’appels', text: 'accès réservé aux responsables, conservés 6 mois' },
                      { term: 'Droits d’accès et d’opposition', text: 'dpo@legarec.fr' },
                    ]}
                  />
                }
              >
                <Tableau
                  caption="Gestionnaires"
                  hideCaption
                  tight
                  bordered={false}
                  rows={shownAgents}
                  rowId={(row) => row.id}
                  activeRowId={current?.id}
                  state={
                    shownAgents.length === 0
                      ? agents.length === 0
                        ? { kind: 'empty', title: 'Aucun gestionnaire', text: 'Invitez un collaborateur dans Comptes de l’équipe, plus bas.' }
                        : { kind: 'noresult', text: 'Cherchez par nom de gestionnaire ou de créancier suivi.', onAction: () => setQuery('') }
                      : undefined
                  }
                  columns={[
                    {
                      key: 'name',
                      label: 'Gestionnaire',
                      render: (row) => (
                        <button
                          type="button"
                          aria-pressed={row.id === current?.id}
                          className={css.pick}
                          onClick={() => {
                            setSelected(row.id);
                            setWho(row.id);
                          }}
                        >
                          <Avatar title={fullName(row.name)} size={32} />
                          <span className={layout.text}>
                            <span className={layout.strong}>{fullName(row.name)}</span>
                            <span className={layout.hint}>{row.scope}</span>
                          </span>
                        </button>
                      ),
                    },
                    // Without 3CX, what Legarec knows by itself rather than columns of dashes (06/12/2026).
                    ...(telephony ? [] : [{ key: 'book', label: 'Portefeuille suivi', value: (row: Agent) => row.book }]),
                    ...(!telephony
                      ? []
                      : [
                          {
                            key: 'status',
                            label: 'Statut',
                            render: (row: Agent) => <Badge label={row.status} tone={PRESENCE[row.presence].tone} dot />,
                          },
                          {
                            key: 'calls',
                            label: 'Appels passés',
                            render: (row: Agent) => (
                              <span className={layout.tightStack}>
                                <Progression
                                  value={row.goal ? (row.calls / row.goal) * 100 : 0}
                                  tone={row.goal && row.calls / row.goal >= 0.7 ? 'success' : 'or'}
                                  size="md"
                                  label={`Appels de ${fullName(row.name)}`}
                                />
                                <span className={layout.hint}>
                                  {row.goal ? `${row.calls.toLocaleString('fr-FR')} / ${row.goal.toLocaleString('fr-FR')}` : 'Absent'}
                                </span>
                              </span>
                            ),
                          },
                          {
                            key: 'reached',
                            label: 'Joints',
                            align: 'right' as const,
                            value: (row: Agent) => (row.calls ? `${row.reached} · ${Math.round((row.reached / row.calls) * 100)} %` : '—'),
                          },
                        ]),
                    ...(!promised
                      ? []
                      : [
                          {
                            key: 'promises',
                            label: 'Promesses',
                            align: 'right' as const,
                            value: (row: Agent) => (row.promises ? `${row.promises} · ${formatCents(row.promisedAmount, { decimals: 'never' })}` : '—'),
                          },
                        ]),
                    {
                      key: 'cashed',
                      label: 'Encaissé',
                      align: 'right' as const,
                      value: (row: Agent) => (row.cashed ? formatCents(row.cashed, { decimals: 'never' }) : '—'),
                    },
                    ...(!telephony ? [] : [{ key: 'average', label: 'Durée moy.', align: 'right' as const, value: (row: Agent) => row.average }]),
                  ]}
                />
              </Carte>
            </div>
            <aside className={layout.aside} aria-label="Détail du gestionnaire">
              {current && (
                <Carte
                  title={fullName(current.name)}
                  description={`${current.roleLabel} · ${current.scope}`}
                  badge={telephony ? current.status : undefined}
                  badgeTone={PRESENCE[current.presence].tone}
                >
                  <div className={layout.stack}>
                    {current.live && <p className={layout.body}>{current.live}</p>}
                    {telephony && (
                      <>
                        <div className={layout.tightStack}>
                          <span className={layout.between}>
                            <span>Objectif d&apos;appels</span>
                            <strong className={layout.num}>{current.goal ? `${current.calls} / ${current.goal}` : 'Absent'}</strong>
                          </span>
                          <Progression value={current.goal ? (current.calls / current.goal) * 100 : 0} tone="marine" size="md" label="Objectif d'appels" />
                        </div>
                        <div className={layout.tightStack}>
                          <span className={layout.muted}>Appels par heure</span>
                          {/* Mantine bars, each hour and its calls written under its bar (13/12/2026). */}
                          <HistogrammeGroupe
                            label={`Appels par heure de ${fullName(current.name)}, de 8 h à 18 h`}
                            series={HOURS}
                            data={current.hours.map((calls, index) => ({ label: String(8 + index), values: [calls] }))}
                            valueFormatter={(calls) => calls.toLocaleString('fr-FR')}
                            describePeriod={(hour) => `${hour} h`}
                            height={5}
                          />
                        </div>
                      </>
                    )}
                    <dl className={layout.facts}>
                      <div>
                        <dt>Portefeuille suivi</dt>
                        <dd>{current.book}</dd>
                      </div>
                      {promised && (
                        <div>
                          <dt>Promesses tenues (30 j)</dt>
                          <dd>{current.kept === null ? '—' : `${current.kept} %`}</dd>
                        </div>
                      )}
                      {telephony && (
                        <>
                          <div>
                            <dt>Première connexion</dt>
                            <dd>{current.login}</dd>
                          </div>
                          <div>
                            <dt>Temps en pause</dt>
                            <dd>{current.pause}</dd>
                          </div>
                        </>
                      )}
                    </dl>
                  </div>
                </Carte>
              )}
            </aside>
          </div>
        </>
      )}
      {telephony && (
        <Carte
          title="Appels passés"
          description={`${calls.length} appel${calls.length > 1 ? 's' : ''} · ${who === 'all' ? 'toute l’équipe' : fullName(agents.find((item) => item.id === who)?.name)} · ${PERIODS.find(([id]) => id === period)?.[3]}`}
          padding="none"
        >
          <div role="group" aria-label="Gestionnaire affiché" className={layout.chips} style={{ padding: 'var(--sp-3) var(--sp-5)' }}>
            {[{ id: 'all', name: 'Tous' }, ...agents.filter((item) => item.calls)].map((item) => (
              <button key={item.id} type="button" className={layout.chip} aria-pressed={who === item.id} onClick={() => setWho(item.id)}>
                {firstNameCase(item.name.split(' ')[0] ?? '')}
              </button>
            ))}
          </div>
          <Tableau
            caption="Appels passés"
            hideCaption
            tight
            bordered={false}
            rows={paged.shown}
            rowId={(row) => row.id}
            state={state}
            columns={[
              { key: 'time', label: 'Heure', value: (row) => row.time },
              { key: 'agent', label: 'Gestionnaire', value: (row) => fullName(row.agent) },
              {
                key: 'debtor',
                label: 'Débiteur',
                render: (row) => (
                  <span className={layout.text}>
                    {row.caseId ? (
                      <Link to={`/debiteurs/${row.caseId}`} className={layout.strong}>
                        {companyName(row.debtor)}
                      </Link>
                    ) : (
                      <strong className={layout.strong}>{companyName(row.debtor)}</strong>
                    )}
                    <span className={layout.hint}>
                      {companyName(row.creditor)} · SIRET <Identifiant value={siretText(row.siret)} />
                    </span>
                  </span>
                ),
              },
              { key: 'direction', label: 'Sens', value: (row) => (row.direction === 'OUT' ? 'Sortant' : 'Entrant') },
              { key: 'duration', label: 'Durée', align: 'right', value: (row) => row.duration },
              { key: 'result', label: 'Résultat', render: (row) => <Badge label={row.result} tone={row.tone} /> },
              {
                key: 'recording',
                label: 'Enregistrement',
                render: (row) =>
                  row.recording === 'AVAILABLE' ? (
                    <span className={layout.text}>
                      <Bouton
                        variant="secondary"
                        size="sm"
                        icon={playing === row.id ? 'pause' : 'play'}
                        label={playing === row.id ? 'Pause' : 'Écouter'}
                        ariaLabel={`${playing === row.id ? 'Pause' : 'Écouter'} : appel ${row.time}, ${companyName(row.debtor)}`}
                        pressed={playing === row.id}
                        onPress={() => void listen(row.id)}
                      />
                      {row.transcript && (
                        <Bouton
                          variant="secondary"
                          size="sm"
                          icon="file"
                          label="Lire la transcription"
                          ariaLabel={`Lire la transcription : appel ${row.time}, ${companyName(row.debtor)}`}
                          onPress={() => readTranscript(row.id, `appel ${row.time}, ${companyName(row.debtor)}`)}
                        />
                      )}
                      {unheard === row.id && (
                        <span className={layout.hint} role="status">
                          Enregistrement indisponible.
                        </span>
                      )}
                    </span>
                  ) : (
                    <span className={layout.hint}>{row.recording === 'LIVE' ? 'Disponible après l’appel' : 'Non enregistré (refus ou messagerie)'}</span>
                  ),
              },
            ]}
          />
          {!state && data && (
            <Pagination total={paged.total} page={paged.current} size={size} unit="appels" label="Pagination des appels" onPage={setPage} onSize={setSize} />
          )}
        </Carte>
      )}
      <MembersCard />
    </>
  );
}
