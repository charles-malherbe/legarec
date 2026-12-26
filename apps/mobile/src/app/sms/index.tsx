import { companyName, smsData, type SmsThread } from '@legarec/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Line } from '../../features/Line';
import { PagedList } from '../../features/PagedList';
import { FILTERS, STATUS, type Filter } from '../../features/sms/threads';
import { count } from '../../lib/cases';
import { useApi, useChange } from '../../lib/data';
import { matches } from '../../lib/text';
import { Badge, Chips, css, SearchField, Stat, Txt } from '../../ui/kit';

const percent = (value: number) => `${value.toLocaleString('fr-FR')} %`;

export default function Sms() {
  const { data, error, isPending, isRefetching, refetch } = useApi(smsData, '/sms');
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const threads = data?.threads ?? [];
  const shown = threads.filter((item) => FILTERS[filter].test(item) && matches(query, [item.name, item.contact, item.phone, item.creditor].join(' ')));
  const stats = data?.stats;
  return (
    <PagedList
      items={shown}
      pending={isPending}
      error={data ? null : error}
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      empty={
        query
          ? { title: 'Aucun résultat', text: 'Vérifiez l’orthographe ou le numéro.' }
          : { title: 'Aucune conversation', text: 'Les réponses des débiteurs aux SMS de relance apparaissent ici.' }
      }
      row={(item) => <ThreadLine item={item} />}
      header={
        <View style={{ paddingVertical: 12, gap: 12 }}>
          <View style={{ paddingHorizontal: 16, gap: 12 }}>
            {stats && (
              <View style={[css.wrap, { alignItems: 'stretch' }]}>
                <Stat label="Envoyés" value={count(stats.sent)} sub="sur 30 jours" />
                <Stat label="Taux de réponse" value={percent(stats.answerRate)} sub="sur 30 jours" />
                <Stat label="Distribués" value={percent(stats.delivered)} sub="sur 30 jours" />
                <Stat label="Désinscriptions" value={percent(stats.stopRate)} sub={`${count(stats.stops)} ${stats.stops > 1 ? 'numéros' : 'numéro'} (STOP)`} />
              </View>
            )}
            <SearchField value={query} onChange={setQuery} placeholder="Débiteur, créancier, numéro…" />
          </View>
          <Chips<Filter>
            label="Filtrer les conversations"
            value={filter}
            onChange={setFilter}
            choices={(Object.keys(FILTERS) as Filter[]).map((value) => ({
              value,
              label: FILTERS[value].label,
              count: data ? threads.filter(FILTERS[value].test).length : undefined,
            }))}
          />
          {data && data.total > threads.length && (
            <Txt kind="small" style={{ paddingHorizontal: 16 }}>
              {count(threads.length)} conversations les plus récentes sur {count(data.total)}
            </Txt>
          )}
        </View>
      }
    />
  );
}

/** Opening a conversation marks it as read, for whoever acts on its case. */
function ThreadLine({ item }: { item: SmsThread }) {
  const change = useChange();
  const open = () => {
    if (item.unread > 0 && item.canAct !== false) void change(`/sms/${item.id}/read`).catch(() => undefined);
    router.push({ pathname: '/sms/[id]', params: { id: item.id } });
  };
  const last = item.messages.at(-1);
  const excerpt = last ? `${last.direction === 'OUT' ? 'Vous : ' : ''}${last.text}` : '';
  const unread = item.unread > 0 && `${item.unread} non lu${item.unread > 1 ? 's' : ''}`;
  const name = item.linked ? companyName(item.name) : item.name;
  return (
    <Line label={[name, unread, item.time, excerpt].filter(Boolean).join(', ')} hint="Ouvre la conversation" onPress={open}>
      <View style={css.between}>
        <Txt kind={unread ? 'strong' : 'body'} short style={css.grow}>
          {name}
        </Txt>
        <Txt kind="small">{item.time}</Txt>
      </View>
      <Txt kind="small" short>
        {item.linked ? companyName(item.creditor) : `${item.phone} · ${item.creditor}`}
      </Txt>
      <Txt color="text-2" lines={2}>
        {excerpt}
      </Txt>
      <View style={css.wrap}>
        {!!unread && <Badge label={unread} tone="info" />}
        {item.status && <Badge label={STATUS[item.status][0]} tone={STATUS[item.status][1]} />}
        {item.stopped && <Badge label="STOP" tone="warning" />}
      </View>
    </Line>
  );
}
