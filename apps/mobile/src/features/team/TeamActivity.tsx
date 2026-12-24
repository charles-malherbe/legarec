import { callTranscript, companyName, fullName, siretText, teamData, todayInParis, type Agent } from '@legarec/contracts';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { useApi } from '../../lib/data';
import { dayText } from '../../lib/days';
import { counted } from '../../lib/groups';
import { matches } from '../../lib/text';
import { useExport } from '../../lib/useExport';
import { Bars, Progress } from '../../ui/charts';
import { Sheet } from '../../ui/feedback';
import { Select } from '../../ui/forms';
import { Badge, Button, Card, Chips, css, Empty, Fact, Failure, Icon, Loading, Row, SearchField, Stats, Txt } from '../../ui/kit';
import { Legend } from '../Legend';
import { Page } from '../Page';
import { activityFigures, agentFacts, knowsPromises, PRESENCE_TONE, TEAM_PERIODS, type Team, type TeamPeriod } from './team';

type Call = Team['calls'][number];
const SHOWN = 25;

/** « Activité de l’équipe »: the managers, by name and never ranked, then the calls once 3CX is connected. */
export function TeamActivity({ sections }: { sections: ReactNode }) {
  const [period, setPeriod] = useState<TeamPeriod>('day');
  const [query, setQuery] = useState('');
  const [opened, setOpened] = useState('');
  const { data, error, isRefetching, refetch } = useApi(teamData, `/team?period=${period}`);
  const { exporting, exportFile } = useExport();
  const telephony = data?.telephony === true;
  const agents = data?.agents ?? [];
  const shown = agents.filter((item) => matches(query, `${item.name} ${item.scope}`));
  const current = agents.find((item) => item.id === opened);
  const span = period === 'day' ? `Aujourd’hui, ${dayText(todayInParis(), { weekday: 'long', day: 'numeric', month: 'long' })}` : null;
  return (
    <Page
      director
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      head={
        <View style={{ gap: 8 }}>
          {sections}
          <Chips label="Période" value={period} choices={TEAM_PERIODS} onChange={setPeriod} />
        </View>
      }
    >
      <Txt color="text-2">{span ?? TEAM_PERIODS.find((item) => item.value === period)?.span}</Txt>
      {!data ? (
        error ? (
          <Failure error={error} onRetry={() => void refetch()} />
        ) : (
          <Loading />
        )
      ) : (
        <>
          {data.alerts.length > 0 && (
            <Card title="Points d’attention">
              {data.alerts.map((text) => (
                <View key={text} accessible style={{ flexDirection: 'row', gap: 10 }}>
                  <Icon name="alert" size={18} color="warning-fg" />
                  <Txt style={css.grow}>{text}</Txt>
                </View>
              ))}
            </Card>
          )}
          <Stats items={activityFigures(data, period)} />
          <Button
            look="secondary"
            icon="download"
            label="Exporter le rapport"
            busy={exporting}
            onPress={() => void exportFile(`/team/export?period=${period}`)}
          />
          <SearchField value={query} onChange={setQuery} placeholder={telephony ? 'Gestionnaire, débiteur, SIRET…' : 'Gestionnaire, créancier suivi…'} />
          <Card title="Gestionnaires" action={telephony && <Badge label={onlineText(agents)} tone="success" />}>
            {shown.length === 0 && (
              <Empty
                {...(agents.length === 0
                  ? { title: 'Aucun gestionnaire', text: 'Invitez un collaborateur dans « Collaborateurs ».' }
                  : { title: 'Aucun résultat', text: 'Cherchez par nom de gestionnaire ou de créancier suivi.' })}
              />
            )}
            <View>
              {shown.map((agent, index) => (
                <Row key={agent.id} last={index === shown.length - 1} hint="Ouvre le détail" onPress={() => setOpened(agent.id)}>
                  <View style={{ gap: 4 }}>
                    <View style={[css.wrap, { justifyContent: 'space-between' }]}>
                      <Txt kind="strong">{fullName(agent.name)}</Txt>
                      {telephony && <Badge label={agent.status} tone={PRESENCE_TONE[agent.presence]} />}
                    </View>
                    <Txt kind="small">{agent.scope}</Txt>
                    {agentFacts(agent, data).map((fact) => (
                      <Fact key={fact.label} {...fact} />
                    ))}
                  </View>
                </Row>
              ))}
            </View>
          </Card>
          {telephony && <Calls calls={data.calls} agents={agents} query={query} during={TEAM_PERIODS.find((item) => item.value === period)?.during ?? ''} />}
          <Card>
            <Legend
              title="Comment lire ces chiffres"
              items={[
                {
                  term: 'Téléphonie',
                  text: telephony
                    ? 'statuts et appels synchronisés avec 3CX'
                    : knowsPromises(data)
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
          </Card>
          {current && <AgentSheet agent={current} data={data} onClose={() => setOpened('')} />}
        </>
      )}
    </Page>
  );
}
const onlineText = (agents: Agent[]) => `${agents.filter((item) => item.presence !== 'AWAY').length} en ligne sur ${agents.length}`;

function AgentSheet({ agent, data, onClose }: { agent: Agent; data: Team; onClose: () => void }) {
  const telephony = data.telephony === true;
  return (
    <Sheet title={fullName(agent.name)} description={`${agent.roleLabel} · ${agent.scope}`} onClose={onClose}>
      {telephony && <Badge label={agent.status} tone={PRESENCE_TONE[agent.presence]} />}
      {!!agent.live && <Txt>{agent.live}</Txt>}
      {telephony && (
        <>
          <View style={{ gap: 6 }}>
            <Fact label="Objectif d’appels" value={agent.goal ? `${agent.calls} / ${agent.goal}` : 'Absent'} />
            <Progress value={agent.goal ? (agent.calls / agent.goal) * 100 : 0} />
          </View>
          <View style={{ gap: 8 }}>
            <Txt kind="heading">Appels par heure</Txt>
            <Bars
              series={[{ name: 'Appels', color: 'marine' }]}
              rows={agent.hours.map((calls, index) => ({ label: `${8 + index} h`, values: [calls], texts: [String(calls)] }))}
            />
          </View>
        </>
      )}
      <View style={{ gap: 6 }}>
        <Fact label="Portefeuille suivi" value={agent.book} />
        {knowsPromises(data) && <Fact label="Promesses tenues (30 j)" value={agent.kept === null ? '—' : `${agent.kept} %`} />}
        {telephony && (
          <>
            <Fact label="Première connexion" value={agent.login} />
            <Fact label="Temps en pause" value={agent.pause} />
          </>
        )}
      </View>
    </Sheet>
  );
}

function Calls({ calls, agents, query, during }: { calls: Call[]; agents: Agent[]; query: string; during: string }) {
  const [who, setWho] = useState('all');
  const [creditor, setCreditor] = useState('all');
  const [limit, setLimit] = useState(SHOWN);
  const [read, setRead] = useState<Call | null>(null);
  const found = calls.filter(
    (item) =>
      (who === 'all' || item.agentId === who) &&
      (creditor === 'all' || item.creditor === creditor) &&
      matches(query, `${item.agent} ${item.debtor} ${item.creditor} ${item.siret}`),
  );
  const name = who === 'all' ? 'toute l’équipe' : fullName(agents.find((item) => item.id === who)?.name);
  return (
    <Card title="Appels passés">
      <Txt kind="small">{`${counted(found.length, 'appel')} · ${name} · ${during}`}</Txt>
      <Select
        label="Gestionnaire"
        value={who}
        options={[{ value: 'all', label: 'Tous' }, ...agents.filter((item) => item.calls).map((item) => ({ value: item.id, label: fullName(item.name) }))]}
        onChange={setWho}
      />
      <Select
        label="Créancier"
        value={creditor}
        options={[
          { value: 'all', label: 'Tous les créanciers' },
          ...[...new Set(calls.map((item) => item.creditor))].map((value) => ({ value, label: companyName(value) })),
        ]}
        onChange={setCreditor}
      />
      {found.length === 0 && <Empty title="Aucun appel" text="Aucun appel passé sur la période pour ce gestionnaire." />}
      <View>
        {found.slice(0, limit).map((item) => (
          <View key={item.id}>
            <Row last={!!item.transcript} onPress={item.caseId ? () => router.push({ pathname: '/debiteurs/[id]', params: { id: item.caseId! } }) : undefined}>
              <View style={{ gap: 4 }}>
                <View style={[css.wrap, { justifyContent: 'space-between' }]}>
                  <Txt kind="strong">{companyName(item.debtor)}</Txt>
                  <Badge label={item.result} tone={item.tone} />
                </View>
                <Txt kind="small">{`${item.time} · ${item.direction === 'OUT' ? 'Sortant' : 'Entrant'} · ${item.duration} · ${fullName(item.agent)}`}</Txt>
                <Txt kind="small">{`${companyName(item.creditor)} · SIRET ${siretText(item.siret)}`}</Txt>
              </View>
            </Row>
            {item.transcript && (
              <Button look="link" icon="file" label="Lire la transcription" spoken={`Lire la transcription : ${titleOf(item)}`} onPress={() => setRead(item)} />
            )}
          </View>
        ))}
      </View>
      {found.length > limit && <Button look="secondary" label={`Voir la suite (${found.length - limit})`} onPress={() => setLimit(limit + SHOWN)} />}
      <Txt kind="small">Les enregistrements s’écoutent sur l’espace web.</Txt>
      {read && <Transcript call={read} onClose={() => setRead(null)} />}
    </Card>
  );
}
const titleOf = (call: Call) => `appel ${call.time}, ${companyName(call.debtor)}`;

/** Read from the API when its window opens, each reading in the audit log; nothing is kept on the phone. */
function Transcript({ call, onClose }: { call: Call; onClose: () => void }) {
  const { data, error } = useApi(callTranscript, `/calls/transcripts/${encodeURIComponent(call.id)}`);
  const lines = data?.text.split(/\n+/u).filter((line) => line.trim());
  return (
    <Sheet title="Transcription" description={titleOf(call)} onClose={onClose}>
      {lines ? (
        lines.map((line, index) => <Txt key={index}>{line}</Txt>)
      ) : (
        <Txt kind="small">{error ? 'Transcription indisponible.' : 'Chargement de la transcription…'}</Txt>
      )}
    </Sheet>
  );
}
