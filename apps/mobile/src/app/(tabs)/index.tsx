import { dashboard, formatDate, shellData, type Dashboard } from '@legarec/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { count, euros, late, STATUS_TONE } from '../../lib/cases';
import { useApi } from '../../lib/data';
import { open } from '../../lib/open';
import { useUser } from '../../lib/session';
import { Badge, Card, Chips, css, Empty, Failure, Icon, Loading, Row, Stat, Txt } from '../../ui/kit';
import { useColors } from '../../ui/theme';

type Period = keyof Dashboard['periods'];
const PERIODS: { value: Period; label: string }[] = [
  { value: 'week', label: 'Semaine' },
  { value: 'month', label: 'Mois' },
  { value: 'year', label: 'Année' },
];
const SCOPES: Record<Dashboard['scope'], string> = { GLOBAL: 'Tout le cabinet', TEAM: 'Votre équipe', PERSONAL: 'Vos dossiers' };

export default function Home() {
  const user = useUser();
  const colors = useColors();
  const [period, setPeriod] = useState<Period>('month');
  const home = useApi(dashboard, '/dashboard');
  const shell = useApi(shellData, '/shell');
  const unread = shell.data?.notifications.filter((item) => item.unread).length ?? 0;
  const data = home.data;
  const again = () => void Promise.all([home.refetch(), shell.refetch()]);
  return (
    <ScrollView
      contentContainerStyle={[css.page, { paddingHorizontal: 0 }]}
      refreshControl={<RefreshControl refreshing={home.isRefetching} onRefresh={again} />}
    >
      <View style={{ paddingHorizontal: 16, gap: 12 }}>
        <View style={css.between}>
          <View style={css.grow}>
            <Txt kind="title">Bonjour {user.firstName}</Txt>
            {data && (
              <Txt kind="small">
                {SCOPES[data.scope]} · {formatDate(data.date)}
              </Txt>
            )}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={unread ? `Notifications, ${unread} non lues` : 'Notifications'}
            onPress={() => router.push('/notifications')}
            style={css.eye}
          >
            <Icon name="bell" size={26} color="marine-text" />
            {unread > 0 && (
              <View style={{ position: 'absolute', top: 10, right: 11, width: 10, height: 10, borderRadius: 5, backgroundColor: colors['danger-fg'] }} />
            )}
          </Pressable>
        </View>
        <Pressable
          accessibilityRole="search"
          accessibilityLabel="Rechercher un débiteur, un créancier ou une facture"
          onPress={() => router.push('/recherche')}
          style={[css.input, css.search, { gap: 8, backgroundColor: colors.surface, borderColor: colors['border-strong'] }]}
        >
          <Icon name="search" size={20} color="text-3" />
          <Txt color="text-3" lines={1} style={css.grow}>
            Débiteur, SIRET, n° de facture…
          </Txt>
        </Pressable>
      </View>
      {home.isPending ? (
        <Loading />
      ) : !data ? (
        <Failure error={home.error} onRetry={again} />
      ) : (
        <>
          <Chips label="Période" value={period} choices={PERIODS} onChange={setPeriod} />
          <View style={{ paddingHorizontal: 16, gap: 16 }}>
            <View style={[css.wrap, { alignItems: 'stretch' }]}>
              <Stat label="Recouvré" value={euros(data.periods[period].recovered)} sub={data.periods[period].recoveredSub} tone="success" />
              <Stat label="Encours" value={euros(data.outstanding)} sub={`${count(data.debtors)} débiteurs`} />
              <Stat label="Retard de plus de 30 j" value={euros(data.overdue30)} sub={data.overdue30Sub} tone="danger" />
              <Stat label="Délai moyen" value={`${data.dsoDays} j`} sub={data.dsoSub} />
            </View>
            <Card title="Priorités">
              {data.priorities.length ? (
                <View>
                  {data.priorities.map((item, index) => (
                    <Row key={item.id} last={index === data.priorities.length - 1} onPress={() => open(item.href)} label={`${item.title}. ${item.meta}`}>
                      <Txt kind="strong">{item.title}</Txt>
                      <Txt kind="small">{item.meta}</Txt>
                      <View style={[css.wrap, { marginTop: 6 }]}>
                        <Badge label={item.tag} tone={STATUS_TONE[item.tone]} />
                        {item.done && <Badge label="Fait" tone="success" />}
                      </View>
                    </Row>
                  ))}
                </View>
              ) : (
                <Txt color="text-2">Rien d’urgent pour l’instant.</Txt>
              )}
            </Card>
            {data.topDebtors.length > 0 && (
              <Card title="Plus gros débiteurs">
                <View>
                  {data.topDebtors.map((item, index) => (
                    <Row
                      key={item.id}
                      last={index === data.topDebtors.length - 1}
                      onPress={() => router.push({ pathname: '/debiteurs/[id]', params: { id: item.id } })}
                      label={`${item.name}, ${euros(item.amount)}, ${item.statusLabel}`}
                    >
                      <View style={css.between}>
                        <Txt kind="strong" lines={1} style={css.grow}>
                          {item.name}
                        </Txt>
                        <Txt kind="strong">{euros(item.amount)}</Txt>
                      </View>
                      <Txt kind="small">{[item.creditor, late(item.daysLate)].filter(Boolean).join(' · ')}</Txt>
                    </Row>
                  ))}
                </View>
              </Card>
            )}
            <Card title="Activité récente">
              {data.feed.length ? (
                <View>
                  {data.feed.slice(0, 8).map((item, index, shown) => (
                    <Row key={item.id} last={index === shown.length - 1}>
                      <View style={css.grow}>
                        <Txt>{item.text}</Txt>
                        <Txt kind="small">{[item.time, item.meta].filter(Boolean).join(' · ')}</Txt>
                      </View>
                    </Row>
                  ))}
                </View>
              ) : (
                <Empty title="Aucune activité" />
              )}
            </Card>
          </View>
        </>
      )}
    </ScrollView>
  );
}
