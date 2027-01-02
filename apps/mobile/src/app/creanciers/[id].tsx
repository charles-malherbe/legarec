import {
  canAccessBilling,
  companyName,
  creditorDetail,
  creditorPath,
  directs,
  formatCents,
  formatDate,
  formatPhone,
  fullName,
  monthlyReports,
  sirenText,
  statementPdfAsked,
  todayInParis,
  type CreditorDetail,
} from '@legarec/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, RefreshControl, ScrollView, View } from 'react-native';
import { AgreementCard } from '../../features/creditors/AgreementCard';
import { MandateCard } from '../../features/creditors/MandateTerms';
import { count, debtorName, euros, late, STATUS_TONE } from '../../lib/cases';
import { useApi } from '../../lib/data';
import { call } from '../../lib/links';
import { useUser } from '../../lib/session';
import { usePreparedPdf } from '../../lib/usePreparedPdf';
import { Badge, Button, Card, Chips, css, Empty, Fact, Failure, Loading, Row, Stat, Txt } from '../../ui/kit';
import { toneColors, useColors } from '../../ui/theme';

type Tab = 'portfolio' | 'payouts' | 'activity' | 'mandate';
const TABS: { value: Tab; label: string }[] = [
  { value: 'portfolio', label: 'Portefeuille' },
  { value: 'payouts', label: 'Reversements' },
  { value: 'activity', label: 'Activité' },
  { value: 'mandate', label: 'Convention et contacts' },
];
const exact = (cents: number) => formatCents(cents, { decimals: 'always' });

export default function Creditor() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const user = useUser();
  const pdf = usePreparedPdf();
  const [tab, setTab] = useState<Tab>('portfolio');
  const { data, isPending, isRefetching, error, refetch } = useApi(creditorDetail, `/creditors/${encodeURIComponent(id)}`);
  if (isPending) return <Loading />;
  if (!data) return <Failure error={error} onRetry={() => void refetch()} />;
  const canChange = directs(user.role) || user.role === 'COLLECTION_MANAGER';
  // The last whole month, as the portal serves it (question 274).
  const month = monthlyReports(todayInParis(), 1, null)[0]!;
  const report = () =>
    pdf.prepare(
      'Relevé du créancier',
      'report',
      statementPdfAsked,
      '/remittances/statements',
      { creditorId: data.id, from: month.from, to: month.to },
      (file) => `/remittances/statements/${file}/file`,
    );
  return (
    <ScrollView
      contentContainerStyle={{ paddingVertical: 16, gap: 16 }}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} />}
    >
      <View style={{ paddingHorizontal: 16, gap: 16 }}>
        <View style={{ gap: 6 }}>
          <Txt kind="title">{companyName(data.name)}</Txt>
          <Txt kind="small">
            {[data.sector, `Mandat signé le ${formatDate(data.mandateSince)}`, data.ownerName && `Gestionnaire : ${fullName(data.ownerName)}`]
              .filter(Boolean)
              .join(' · ')}
          </Txt>
          {!!data.siren && (
            <Txt kind="small" selectable>
              SIREN {sirenText(data.siren)}
            </Txt>
          )}
          <View style={css.wrap}>
            <Badge label={data.statusLabel} tone={data.status === 'ACTIVE' ? 'success' : 'warning'} />
            {data.company?.active === false && <Badge label="Entreprise cessée" tone="danger" />}
          </View>
        </View>
        <View style={[css.wrap, { alignItems: 'stretch' }]}>
          <Stat label="Encours" value={euros(data.outstanding)} sub={`${count(data.debtors)} débiteurs · ${count(data.invoices)} factures`} />
          <Stat label={`Recouvré en ${todayInParis().slice(0, 4)}`} value={euros(data.recovered)} sub={`${data.rate} %`} tone="success" />
        </View>
        {canChange && (
          <>
            <Button icon="plus" label="Ajouter un débiteur" onPress={() => router.push({ pathname: '/debiteurs/nouveau', params: { creancier: data.id } })} />
            <Button
              look="secondary"
              icon="edit"
              label="Modifier le créancier"
              onPress={() => router.push({ pathname: '/creanciers/modifier', params: { id: creditorPath(data) } })}
            />
          </>
        )}
        {directs(user.role) && (
          <Button
            look="secondary"
            icon="upload"
            label="Importer des factures"
            onPress={() => router.push({ pathname: '/debiteurs/import', params: { creancier: data.id } })}
          />
        )}
        {canAccessBilling(user) && (
          <Button
            look="secondary"
            icon="file"
            label="Rapport créancier (PDF)"
            hint={month.name}
            busy={pdf.pending === 'report'}
            onPress={() => void report()}
          />
        )}
      </View>
      <Chips label="Sections du créancier" value={tab} onChange={setTab} choices={TABS} />
      <View style={{ paddingHorizontal: 16, gap: 16 }}>
        {tab === 'portfolio' && <Portfolio data={data} canChange={canChange} />}
        {tab === 'payouts' && <Payouts data={data} />}
        {tab === 'activity' && <Activity data={data} />}
        {tab === 'mandate' && (
          <>
            <MandateCard mandate={data.mandate} nextOn={data.nextMandateOn} />
            <AgreementCard creditorId={data.id} creditorName={companyName(data.name)} canChange={canChange} />
            <Contact data={data} />
          </>
        )}
      </View>
    </ScrollView>
  );
}

function Portfolio({ data, canChange }: { data: CreditorDetail; canChange: boolean }) {
  if (!data.portfolio.length)
    return (
      <Empty
        title="Aucun dossier en cours"
        text={canChange ? 'Ajoutez un débiteur pour confier un premier dossier à ce créancier.' : 'Aucun dossier de ce créancier ne vous est attribué.'}
      />
    );
  return (
    <Card title="Débiteurs">
      <View>
        {data.portfolio.map((item, index) => (
          <Row
            key={item.id}
            last={index === data.portfolio.length - 1}
            onPress={() => router.push({ pathname: '/debiteurs/[id]', params: { id: item.id } })}
            label={`${debtorName(item)}, ${euros(item.amount)}, ${item.statusLabel}`}
          >
            <View style={css.between}>
              <Txt kind="strong" lines={2} style={css.grow}>
                {debtorName(item)}
              </Txt>
              <Txt kind="strong">{euros(item.amount)}</Txt>
            </View>
            <View style={[css.wrap, { marginTop: 4 }]}>
              <Badge label={item.statusLabel} tone={STATUS_TONE[item.status]} />
              <Txt kind="small">{late(item.daysLate)}</Txt>
            </View>
          </Row>
        ))}
      </View>
      {data.totalDebtors > data.portfolio.length && (
        <Txt kind="small">
          {data.portfolio.length} débiteurs affichés sur {count(data.totalDebtors)}. Les autres sont dans Débiteurs.
        </Txt>
      )}
    </Card>
  );
}

function Payouts({ data }: { data: CreditorDetail }) {
  const { nextPayout, payouts } = data;
  if (!payouts.length && nextPayout.net <= 0)
    return <Empty icon="wallet" title="Aucun reversement pour le moment" text="Les reversements validés apparaîtront ici." />;
  return (
    <>
      <Card title="Prochain reversement">
        <Fact label="Date" value={formatDate(nextPayout.date)} />
        <Fact label="Encaissé" value={exact(nextPayout.gross)} />
        <Fact label="Commission" value={`− ${exact(nextPayout.fee)}`} />
        <Fact strong label="À reverser" value={exact(nextPayout.net)} />
      </Card>
      {payouts.map((item) => (
        <Card key={item.id} title={formatDate(item.date)}>
          <Fact label={`Encaissé (${count(item.collections)} encaissements)`} value={exact(item.gross)} />
          <Fact label="Commission" value={`− ${exact(item.fee)}`} />
          <Fact strong label="Net reversé" value={exact(item.net)} />
        </Card>
      ))}
    </>
  );
}

function Activity({ data }: { data: CreditorDetail }) {
  const colors = useColors();
  if (!data.activity.length)
    return <Empty icon="clock" title="Aucune activité pour le moment" text="Les étapes des dossiers de ce créancier apparaîtront ici." />;
  return (
    <Card title="Activité sur le portefeuille">
      <View>
        {data.activity.map((item, index) => (
          <Row key={item.id} last={index === data.activity.length - 1}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View
                style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors[item.status ? toneColors(STATUS_TONE[item.status]).fg : 'text-3'] }}
              />
              <View style={css.grow}>
                <Txt kind="strong">{companyName(item.who)}</Txt>
                <Txt>{item.what}</Txt>
                <Txt kind="small">{item.when}</Txt>
              </View>
            </View>
          </Row>
        ))}
      </View>
    </Card>
  );
}

function Contact({ data: { contact } }: { data: CreditorDetail }) {
  const known = !!(contact.name || contact.phone || contact.email);
  return (
    <Card title="Interlocuteur créancier">
      {!known && <Txt color="text-2">Aucun interlocuteur enregistré.</Txt>}
      {!!contact.name && <Txt kind="strong">{fullName(contact.name)}</Txt>}
      {!!contact.title && <Txt kind="small">{contact.title}</Txt>}
      {!!contact.phone && <Button icon="phone" label={`Appeler le ${formatPhone(contact.phone)}`} onPress={() => void call(contact.phone)} />}
      {!!contact.email && <Button look="secondary" icon="mail" label={contact.email} onPress={() => void Linking.openURL(`mailto:${contact.email}`)} />}
      <Badge label={`Accès espace créancier : ${contact.portalEnabled ? 'activé' : 'non activé'}`} tone={contact.portalEnabled ? 'success' : 'neutral'} />
    </Card>
  );
}
