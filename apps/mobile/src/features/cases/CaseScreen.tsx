import { caseDetail, DELIVERY_LABELS, fullName, type CaseDetail, type CaseListItem, type Exchange, type exchangeChannel } from '@legarec/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useEffectEvent, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import type { z } from 'zod';
import { debtorName, late, STATUS_TONE } from '../../lib/cases';
import { useApi } from '../../lib/data';
import type { IconName } from '../../ui/icons';
import { useToast } from '../../ui/feedback';
import { Badge, Button, Card, Chips, css, Empty, Fact, Failure, Icon, Outline, PageOutline, Row, Txt } from '../../ui/kit';
import { AccessCode } from './AccessCode';
import { CaseActions, CasePanel, type Panel } from './Actions';
import { AfterCall, useCallBack } from './AfterCall';
import { CaseAlerts } from './Alerts';
import { CasePlans } from './CasePlans';
import { Comments } from './Comments';
import { Contacts, CreditorRequests } from './Contacts';
import { Documents } from './Documents';
import { Invoices, Payments } from './Money';
import { forgetReminder, knownCase, reminderAsked, takeCall } from './open';
import { exact } from './shared';

type Tab = 'overview' | 'invoices' | 'plan' | 'exchanges' | 'comments' | 'documents' | 'history' | 'contacts';

export default function Case() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, isPending, isRefetching, error, refetch } = useApi(caseDetail, `/cases/${encodeURIComponent(id)}`);
  const client = useQueryClient();
  const [known] = useState(() => knownCase(client, id));
  // Left before it was read: nothing is dialled nor opened later.
  useEffect(
    () => () => {
      takeCall(id);
      forgetReminder();
    },
    [id],
  );
  if (isPending)
    return known ? (
      <View style={[css.page, { paddingHorizontal: 0 }]}>
        <View style={{ paddingHorizontal: 16 }}>
          <Heading item={known} />
        </View>
        <Outline />
      </View>
    ) : (
      <PageOutline />
    );
  if (!data) return <Failure error={error} onRetry={() => void refetch()} />;
  // Another debtor is another view: no tab follows from one to the next.
  return <CaseView key={data.id} data={data} refreshing={isRefetching} refresh={() => void refetch()} />;
}

/** Who it is about: known from the list, then from the case. */
function Heading({ item }: { item: CaseListItem }) {
  const delay = late(item.daysLate);
  return (
    <View style={{ gap: 6 }}>
      <Txt kind="title">{debtorName(item)}</Txt>
      <Txt kind="small" selectable>
        {item.reference} · {item.identifier}
      </Txt>
      <View style={css.wrap}>
        <Badge label={item.statusLabel} tone={STATUS_TONE[item.status]} />
        {item.companyCeased && <Badge label="Entreprise cessée" tone="danger" />}
        {delay && <Txt kind="small">{delay}</Txt>}
      </View>
    </View>
  );
}

function CaseView({ data, refreshing, refresh }: { data: CaseDetail; refreshing: boolean; refresh: () => void }) {
  const [tab, setTab] = useState<Tab>('overview');
  // From « Envoyer » of the agenda: on the window of a reminder.
  const [channel, setChannel] = useState(() => (data.canAct ? reminderAsked(data.id) : undefined));
  const [panel, setPanel] = useState<Panel | null>(channel ? 'reminder' : null);
  const { back, forget, dial } = useCallBack();
  const phones = data.contacts.filter((item) => item.kind === 'PHONE');
  const phone = (phones.find((item) => item.primary) ?? phones[0])?.value ?? data.mainContact.phone;
  const toast = useToast();
  const callAsked = useEffectEvent(() => {
    if (!takeCall(data.id) || !data.canAct) return;
    if (phone) dial(phone);
    else toast({ tone: 'info', message: 'Aucun numéro de téléphone dans ce dossier.' });
  });
  useEffect(() => callAsked(), []);
  useEffect(() => forgetReminder(), []);
  return (
    <ScrollView contentContainerStyle={[css.page, { paddingHorizontal: 0 }]} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      <View style={{ paddingHorizontal: 16, gap: 12 }}>
        <Heading item={data} />
        <CaseAlerts data={data} open={setPanel} />
        {data.canAct && <CaseActions data={data} phone={phone} dial={dial} open={setPanel} />}
      </View>
      <Chips
        label="Sections du dossier"
        value={tab}
        onChange={setTab}
        choices={[
          { value: 'overview', label: 'Vue d’ensemble' },
          { value: 'invoices', label: 'Factures', count: data.invoices.length },
          { value: 'plan', label: 'Échéancier' },
          { value: 'exchanges', label: 'Échanges', count: data.exchanges.length },
          { value: 'comments', label: 'Commentaires' },
          { value: 'documents', label: 'Documents', count: data.documentCount },
          { value: 'history', label: 'Historique', count: data.history.length },
          { value: 'contacts', label: 'Contacts', count: data.contacts.length },
        ]}
      />
      <View style={{ paddingHorizontal: 16, gap: 16 }}>
        {tab === 'overview' && <Overview data={data} />}
        {tab === 'invoices' && (
          <>
            <Invoices data={data} />
            <Payments data={data} />
          </>
        )}
        {tab === 'plan' && <CasePlans data={data} onPropose={() => setPanel('plan')} />}
        {tab === 'comments' && <Comments caseId={data.id} />}
        {tab === 'documents' && <Documents data={data} />}
        {tab === 'exchanges' && <Exchanges items={data.exchanges} />}
        {tab === 'history' && <History items={data.history} />}
        {tab === 'contacts' && <Contacts data={data} dial={dial} />}
      </View>
      {/* Read only: there is nothing to write. */}
      {back && data.canAct && <AfterCall data={data} onClose={forget} open={setPanel} />}
      <CasePanel
        data={data}
        panel={panel}
        channel={channel}
        onClose={() => {
          setPanel(null);
          setChannel(undefined);
        }}
        onPlanned={() => {
          setPanel(null);
          setTab('plan');
        }}
      />
    </ScrollView>
  );
}

function Overview({ data }: { data: CaseDetail }) {
  return (
    <>
      <Card title="Montants">
        <Fact label="Principal" value={exact(data.totals.principal)} />
        <Fact label="Intérêts" value={exact(data.totals.interest)} />
        <Fact label="Frais" value={exact(data.totals.fees)} />
        <Fact label="Total à payer" value={exact(data.totals.total)} />
        <Fact label="Total payé" value={exact(data.totals.paid)} />
        <Fact strong label="Reste à payer" value={exact(data.totals.left)} />
      </Card>
      <Card title="Suivi">
        {!!data.nextAction && <Fact label="Prochaine action" value={[data.nextAction, data.nextDate].filter(Boolean).join(' · ')} />}
        <Fact label="Gestionnaire" value={data.officer ? fullName(data.officer) : 'À attribuer'} />
        <Fact label="Relances envoyées" value={`${data.remindersSent} sur ${data.remindersTotal}`} />
        {!!data.scenarioName && <Fact label="Scénario" value={data.scenarioName} />}
        {data.risk && <Fact label="Risque" value={data.risk.label} />}
      </Card>
      {data.aiSummary && (
        <Card title="Synthèse du dossier">
          <Txt kind="small">Rédigée par l’IA. À vérifier avant de s’y fier.</Txt>
          {data.aiSummary.lines.map((line) => (
            <View key={line.k}>
              <Txt kind="label" color="text-2">
                {line.k}
              </Txt>
              <Txt>{line.v}</Txt>
            </View>
          ))}
        </Card>
      )}
      <Card title="Créancier">
        <Row last label={`Ouvrir ${data.creditor}`} onPress={() => router.push({ pathname: '/creanciers/[id]', params: { id: data.creditorId } })}>
          <Txt kind="strong">{data.creditor}</Txt>
          <Txt kind="small">{[data.mandate.sector, data.creditorRef].filter(Boolean).join(' · ')}</Txt>
        </Row>
      </Card>
      <CreditorRequests data={data} />
      {data.canAct && <AccessCode caseId={data.id} />}
    </>
  );
}

const CHANNELS: Record<z.infer<typeof exchangeChannel>, { label: string; icon: IconName }> = {
  EMAIL_IN: { label: 'E-mail reçu', icon: 'mail' },
  EMAIL_OUT: { label: 'E-mail envoyé', icon: 'mail' },
  CALL: { label: 'Appel', icon: 'phone' },
  SMS_IN: { label: 'SMS reçu', icon: 'message' },
  SMS_OUT: { label: 'SMS envoyé', icon: 'message' },
  LETTER: { label: 'Courrier', icon: 'file' },
  REGISTERED_LETTER: { label: 'Courrier recommandé', icon: 'file' },
  PORTAL_IN: { label: 'Message reçu', icon: 'message' },
  PORTAL_OUT: { label: 'Message envoyé', icon: 'message' },
};
/** The latest are read first: the rest is drawn on demand. */
const STEP = 20;
function useMore<T>(items: T[]) {
  const [shown, setShown] = useState(STEP);
  const left = items.length - shown;
  return {
    visible: items.slice(0, shown),
    more: left > 0 && <Button look="secondary" label={`Afficher la suite (${left})`} onPress={() => setShown(shown + STEP)} />,
  };
}

function Exchanges({ items }: { items: Exchange[] }) {
  const { visible, more } = useMore(items);
  if (!items.length) return <Empty title="Aucun échange" text="Les e-mails, SMS, appels et courriers du dossier apparaissent ici." />;
  return (
    <>
      {visible.map((item) => (
        <Card key={item.id}>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Icon name={CHANNELS[item.channel].icon} />
            <View style={[css.grow, { gap: 4 }]}>
              <Txt kind="strong">{item.title}</Txt>
              <Txt kind="small">
                {CHANNELS[item.channel].label} · {item.when}
              </Txt>
              {!!item.text && <Txt selectable>{item.text}</Txt>}
              {item.delivery && (
                <Badge
                  label={DELIVERY_LABELS[item.delivery]}
                  tone={['UNDELIVERED', 'COMPLAINED', 'FAILED'].includes(item.delivery) ? 'danger' : item.delivery === 'UNCERTAIN' ? 'warning' : 'neutral'}
                />
              )}
            </View>
          </View>
        </Card>
      ))}
      {more}
    </>
  );
}

function History({ items }: { items: CaseDetail['history'] }) {
  const { visible, more } = useMore(items);
  if (!items.length) return <Empty title="Aucune action" />;
  return (
    <>
      <Card>
        <View>
          {visible.map((item, index) => (
            <Row key={item.id} last={index === visible.length - 1}>
              <View style={css.grow}>
                <Txt kind="strong">{item.title}</Txt>
                {!!item.detail && <Txt color="text-2">{item.detail}</Txt>}
                <Txt kind="small">{[item.date, item.actor, item.onBehalfOf && `pour le compte de ${item.onBehalfOf}`].filter(Boolean).join(' · ')}</Txt>
              </View>
            </Row>
          ))}
        </View>
      </Card>
      {more}
    </>
  );
}
