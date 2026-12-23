import {
  caseDetail,
  DELIVERY_LABELS,
  type exchangeChannel,
  formatCents,
  formatDate,
  formatPhone,
  fullName,
  INVOICE_STATE_LABELS,
  PAYMENT_STATUS_LABELS,
  type CaseDetail,
  type Exchange,
  type InvoiceState,
} from '@legarec/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, RefreshControl, ScrollView, View } from 'react-native';
import type { z } from 'zod';
import { debtorName, late, STATUS_TONE } from '../../lib/cases';
import { useApi } from '../../lib/data';
import { call } from '../../lib/links';
import type { IconName } from '../../ui/icons';
import { Badge, Button, Card, Chips, css, Empty, Fact, Failure, Icon, Loading, Notice, Row, Txt } from '../../ui/kit';
import type { Tone } from '../../ui/theme';

type Tab = 'overview' | 'invoices' | 'exchanges' | 'history' | 'contacts';
const exact = (cents: number) => formatCents(cents, { decimals: 'always' });

export default function Case() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, isPending, isRefetching, error, refetch } = useApi(caseDetail, `/cases/${encodeURIComponent(id)}`);
  if (isPending) return <Loading />;
  if (!data) return <Failure error={error} onRetry={() => void refetch()} />;
  // Another debtor is another view: no tab follows from one to the next.
  return <CaseView key={data.id} data={data} refreshing={isRefetching} refresh={() => void refetch()} />;
}

function CaseView({ data, refreshing, refresh }: { data: CaseDetail; refreshing: boolean; refresh: () => void }) {
  const [tab, setTab] = useState<Tab>('overview');
  const phones = data.contacts.filter((item) => item.kind === 'PHONE');
  const phone = (phones.find((item) => item.primary) ?? phones[0])?.value ?? data.mainContact.phone;
  const delay = late(data.daysLate);
  return (
    <ScrollView contentContainerStyle={[css.page, { paddingHorizontal: 0 }]} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      <View style={{ paddingHorizontal: 16, gap: 12 }}>
        <View style={{ gap: 6 }}>
          <Txt kind="title">{debtorName(data)}</Txt>
          <Txt kind="small" selectable>
            {data.reference} · {data.identifier}
          </Txt>
          <View style={css.wrap}>
            <Badge label={data.statusLabel} tone={STATUS_TONE[data.status]} />
            {data.companyCeased && <Badge label="Entreprise cessée" tone="danger" />}
            {delay && <Txt kind="small">{delay}</Txt>}
          </View>
        </View>
        {data.insolvency && (
          <Notice
            tone="danger"
            title="Procédure collective"
            text={`Annonce publiée le ${formatDate(data.insolvency.publishedOn)}. Aucun paiement ne peut être demandé.${
              data.insolvency.claimDeadline ? ` Créance à déclarer avant le ${formatDate(data.insolvency.claimDeadline)}.` : ''
            }`}
          />
        )}
        {data.status === 'DISPUTE' && <Notice tone="warning" title="Créance contestée" text="Les relances et les liens de paiement sont suspendus." />}
        {!data.canAct && (
          <Notice tone="info" title="Lecture seule" text="Ce dossier est suivi par un autre collaborateur. Votre consultation est notée dans l’historique." />
        )}
        {!!data.contactLimit && <Notice tone="warning" text={data.contactLimit} />}
        {data.canAct && !!phone && <Button icon="phone" label={`Appeler le ${formatPhone(phone)}`} onPress={() => void call(phone)} />}
      </View>
      <Chips
        label="Sections du dossier"
        value={tab}
        onChange={setTab}
        choices={[
          { value: 'overview', label: 'Vue d’ensemble' },
          { value: 'invoices', label: 'Factures', count: data.invoices.length },
          { value: 'exchanges', label: 'Échanges', count: data.exchanges.length },
          { value: 'history', label: 'Historique', count: data.history.length },
          { value: 'contacts', label: 'Contacts', count: data.contacts.length },
        ]}
      />
      <View style={{ paddingHorizontal: 16, gap: 16 }}>
        {tab === 'overview' && <Overview data={data} />}
        {tab === 'invoices' && <Invoices data={data} />}
        {tab === 'exchanges' && <Exchanges items={data.exchanges} />}
        {tab === 'history' && <History items={data.history} />}
        {tab === 'contacts' && <Contacts data={data} />}
      </View>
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
    </>
  );
}

const INVOICE_TONE: Record<InvoiceState, Tone> = {
  TO_PROCESS: 'neutral',
  IN_PROGRESS: 'info',
  PARTIAL: 'warning',
  SETTLED: 'success',
  PROMISE: 'warning',
  PLAN: 'warning',
  DUPLICATE_REQUEST: 'info',
  DISPUTED: 'violet',
  CREDITED: 'neutral',
  WRITTEN_OFF: 'neutral',
};
function Invoices({ data }: { data: CaseDetail }) {
  return (
    <>
      {data.invoices.map((item) => (
        <Card key={item.id}>
          <View style={css.between}>
            <Txt kind="strong" selectable style={css.grow}>
              {item.number}
            </Txt>
            <Badge label={INVOICE_STATE_LABELS[item.state]} tone={INVOICE_TONE[item.state]} />
          </View>
          <Txt kind="small">
            Émise le {formatDate(item.issued)} · échéance le {formatDate(item.due)}
          </Txt>
          <Fact label="Total à payer" value={exact(item.figures.total)} />
          <Fact label="Payé" value={exact(item.figures.paid)} />
          <Fact strong label="Reste à payer" value={exact(item.figures.left)} />
        </Card>
      ))}
      <Card title="Paiements">
        {data.payments.length ? (
          <View>
            {data.payments.map((item, index) => (
              <Row key={item.id} last={index === data.payments.length - 1}>
                <View style={css.grow}>
                  <Txt kind="strong">{exact(item.amount)}</Txt>
                  <Txt kind="small">
                    {item.method === 'CHEQUE' ? 'Chèque' : 'Virement'} · reçu le {formatDate(item.receivedOn)}
                  </Txt>
                </View>
                <Badge
                  label={PAYMENT_STATUS_LABELS[item.status]}
                  tone={item.status === 'BOUNCED' ? 'danger' : item.status === 'TO_RECONCILE' ? 'warning' : 'success'}
                />
              </Row>
            ))}
          </View>
        ) : (
          <Txt color="text-2">Aucun paiement reçu.</Txt>
        )}
      </Card>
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

function Contacts({ data }: { data: CaseDetail }) {
  const { mainContact } = data;
  return (
    <>
      <Card title="Contact principal">
        {!!mainContact.name && <Txt kind="strong">{fullName(mainContact.name)}</Txt>}
        {!!mainContact.title && <Txt kind="small">{mainContact.title}</Txt>}
        {mainContact.address ? (
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Icon name="pin" />
            <Txt selectable style={css.grow}>
              {mainContact.address}
            </Txt>
          </View>
        ) : (
          <Txt color="text-2">Adresse à compléter.</Txt>
        )}
      </Card>
      <Card title="Téléphones et e-mails">
        {data.contacts.length ? (
          <View>
            {data.contacts.map((item, index) => {
              const isPhone = item.kind === 'PHONE';
              const value = isPhone ? formatPhone(item.value) : item.value;
              const line = (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Icon name={isPhone ? 'phone' : 'mail'} />
                  <View style={css.grow}>
                    <Txt kind="strong">{value}</Txt>
                    <Txt kind="small">{[item.label, item.primary && 'principal', !item.verified && 'à vérifier'].filter(Boolean).join(' · ')}</Txt>
                  </View>
                </View>
              );
              // Whoever only reads the case contacts nobody from it.
              return (
                <Row
                  key={item.id}
                  last={index === data.contacts.length - 1}
                  label={isPhone ? `Appeler le ${value}` : `Écrire à ${value}`}
                  onPress={data.canAct ? () => void (isPhone ? call(item.value) : Linking.openURL(`mailto:${item.value}`)) : undefined}
                >
                  {line}
                </Row>
              );
            })}
          </View>
        ) : (
          <Txt color="text-2">Aucun téléphone ni e-mail connu.</Txt>
        )}
      </Card>
    </>
  );
}
