import { companyName, creditorDetail, formatCents, formatDate, formatPhone, formatSiren, fullName } from '@legarec/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { Linking, RefreshControl, ScrollView, View } from 'react-native';
import { count, euros, late, STATUS_TONE } from '../../lib/cases';
import { useApi } from '../../lib/data';
import { call } from '../../lib/links';
import { Badge, Button, Card, css, Fact, Failure, Loading, Row, Stat, Txt } from '../../ui/kit';

export default function Creditor() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, isPending, isRefetching, error, refetch } = useApi(creditorDetail, `/creditors/${encodeURIComponent(id)}`);
  if (isPending) return <Loading />;
  if (!data) return <Failure error={error} onRetry={() => void refetch()} />;
  const { contact, nextPayout } = data;
  return (
    <ScrollView contentContainerStyle={css.page} refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} />}>
      <View style={{ gap: 6 }}>
        <Txt kind="title">{companyName(data.name)}</Txt>
        <Txt kind="small">
          {data.sector} · SIREN {formatSiren(data.siren)}
        </Txt>
        <Badge label={data.statusLabel} tone={data.status === 'ACTIVE' ? 'success' : 'warning'} />
      </View>
      <View style={[css.wrap, { alignItems: 'stretch' }]}>
        <Stat label="Encours" value={euros(data.outstanding)} sub={`${count(data.debtors)} débiteurs · ${count(data.invoices)} factures`} />
        <Stat label="Recouvré" value={euros(data.recovered)} sub={`${data.rate} %`} tone="success" />
      </View>
      {!!(contact.name || contact.phone || contact.email) && (
        <Card title="Contact">
          <Txt kind="strong">{fullName(contact.name)}</Txt>
          {!!contact.title && <Txt kind="small">{contact.title}</Txt>}
          {!!contact.phone && <Button icon="phone" label={`Appeler le ${formatPhone(contact.phone)}`} onPress={() => void call(contact.phone)} />}
          {!!contact.email && <Button look="secondary" icon="mail" label={contact.email} onPress={() => void Linking.openURL(`mailto:${contact.email}`)} />}
        </Card>
      )}
      <Card title="Prochain reversement">
        <Fact label="Date" value={formatDate(nextPayout.date)} />
        <Fact label="Encaissé" value={formatCents(nextPayout.gross, { decimals: 'always' })} />
        <Fact label="Commission" value={formatCents(nextPayout.fee, { decimals: 'always' })} />
        <Fact strong label="À reverser" value={formatCents(nextPayout.net, { decimals: 'always' })} />
      </Card>
      {data.portfolio.length > 0 && (
        <Card title="Débiteurs">
          <View>
            {data.portfolio.map((item, index) => (
              <Row
                key={item.id}
                last={index === data.portfolio.length - 1}
                onPress={() => router.push({ pathname: '/debiteurs/[id]', params: { id: item.id } })}
                label={`${item.name}, ${euros(item.amount)}, ${item.statusLabel}`}
              >
                <View style={css.between}>
                  <Txt kind="strong" lines={2} style={css.grow}>
                    {item.name}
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
        </Card>
      )}
      {data.mandateTerms.length > 0 && (
        <Card title="Mandat">
          {data.mandateTerms.map((term) => (
            <Fact key={term.label} label={term.label} value={term.value} />
          ))}
        </Card>
      )}
    </ScrollView>
  );
}
