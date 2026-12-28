import { dashboard, formatDate, type Dashboard } from '@legarec/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { euros, late, STATUS_TONE, together } from '../../lib/cases';
import { useApi, useShell } from '../../lib/data';
import { menuOf, spoken, type MenuItem } from '../../lib/menu';
import { open } from '../../lib/open';
import { useUser } from '../../lib/session';
import { Badge, Card, Chips, css, Empty, Failure, Icon, Outline, Row, Txt } from '../../ui/kit';
import type { IconName } from '../../ui/icons';
import { useGutter } from '../../ui/gutter';
import { toneColors, useBigText, useColors, type Tone } from '../../ui/theme';
import { Counter, Disc } from '../../ui/tiles';

type Period = keyof Dashboard['periods'];
const PERIODS: { value: Period; label: string }[] = [
  { value: 'week', label: 'Semaine' },
  { value: 'month', label: 'Mois' },
  { value: 'year', label: 'Année' },
];
const SCOPES: Record<Dashboard['scope'], string> = { GLOBAL: 'Tout le cabinet', TEAM: 'Votre équipe', PERSONAL: 'Vos dossiers' };

const FEED: Record<Dashboard['feed'][number]['kind'], { icon: IconName; tone: Tone }> = {
  PAYMENT: { icon: 'euro', tone: 'success' },
  CALL: { icon: 'phone', tone: 'info' },
  MESSAGE: { icon: 'message', tone: 'marine' },
  APPROVAL: { icon: 'check', tone: 'violet' },
  ALERT: { icon: 'alert', tone: 'danger' },
  SYSTEM: { icon: 'settings', tone: 'neutral' },
};
export default function Home() {
  const user = useUser();
  const colors = useColors();
  const gutter = useGutter();
  const [period, setPeriod] = useState<Period>('month');
  const home = useApi(dashboard, '/dashboard');
  const shell = useShell();
  const data = home.data;
  const again = () => void Promise.all([home.refetch(), shell.refetch()]);
  const today = menuOf(user, shell.data?.counts)
    .flatMap(({ items }) => items)
    .filter((item) => item.count);
  return (
    <View style={css.grow}>
      <ScrollView
        contentContainerStyle={[css.page, { padding: 0, paddingBottom: 24 }]}
        refreshControl={<RefreshControl refreshing={home.isRefetching} onRefresh={again} />}
      >
        <View
          style={{
            paddingTop: 2,
            paddingHorizontal: 16 + gutter,
            paddingBottom: 20,
            gap: 10,
            backgroundColor: colors.nuit,
            borderBottomLeftRadius: 20,
            borderBottomRightRadius: 20,
          }}
        >
          <Txt kind="small" color="on-primary" style={{ opacity: 0.85 }}>
            {data ? `${SCOPES[data.scope]} · ${formatDate(data.date)}` : ' '}
          </Txt>
          <Pressable
            accessibilityRole="search"
            accessibilityLabel="Rechercher un débiteur, un créancier ou une facture"
            onPress={() => router.push('/recherche')}
            style={[css.input, css.search, { gap: 8, borderRadius: 12, backgroundColor: colors.surface, borderColor: colors.surface }]}
          >
            <Icon name="search" size={20} color="text-3" />
            <Txt color="text-3" lines={1} style={css.grow}>
              Débiteur, SIRET, n° de facture…
            </Txt>
          </Pressable>
        </View>
        {/* What to do first (27/12/2026): what waits, then the cases to act on; the figures of the firm come after. */}
        <View style={{ gap: 16, paddingHorizontal: gutter }}>
          {today.length > 0 && (
            <View style={{ paddingHorizontal: 16 }}>
              <Card title="À traiter">
                <View>
                  {today.map((item, index) => (
                    <Waiting key={item.path} item={item} last={index === today.length - 1} />
                  ))}
                </View>
              </Card>
            </View>
          )}
          {home.isPending ? (
            <Outline cards={3} />
          ) : !data ? (
            <Failure error={home.error} onRetry={again} />
          ) : (
            <>
              <View style={{ paddingHorizontal: 16 }}>
                <Card title="Priorités">
                  {data.priorities.length ? (
                    <View>
                      {data.priorities.map((item, index) => (
                        <Row
                          key={item.id}
                          last={index === data.priorities.length - 1}
                          onPress={() => open(item.href)}
                          label={`${item.title}. ${item.meta}. ${item.cta}`}
                        >
                          <View style={{ flexDirection: 'row', gap: 12 }}>
                            <Disc icon={item.icon} tone={STATUS_TONE[item.tone]} />
                            <View style={css.grow}>
                              <Txt kind="strong">{item.title}</Txt>
                              <Txt kind="small">{together(item.meta)}</Txt>
                              <View style={[css.wrap, { marginTop: 6 }]}>
                                <Badge label={item.tag} tone={STATUS_TONE[item.tone]} />
                                {item.done && <Badge label="Fait" tone="success" />}
                                {/* What the line leads to, in the words of the server: the whole line is pressed, this is no second button. */}
                                {!item.done && (
                                  <Txt kind="label" color="marine-text">
                                    {item.cta}
                                  </Txt>
                                )}
                              </View>
                            </View>
                          </View>
                        </Row>
                      ))}
                    </View>
                  ) : (
                    <Txt color="text-2">Rien d’urgent pour l’instant.</Txt>
                  )}
                </Card>
              </View>
              <Chips label="Période" value={period} choices={PERIODS} onChange={setPeriod} />
              <View style={{ paddingHorizontal: 16, gap: 16 }}>
                <Figures
                  items={[
                    { label: 'Recouvré', value: euros(data.periods[period].recovered), tone: 'success' },
                    { label: 'Encours', value: euros(data.outstanding) },
                    { label: 'Retard de plus de 30 j', value: euros(data.overdue30), tone: 'danger' },
                    { label: 'Délai moyen', value: `${data.dsoDays} j` },
                  ]}
                />
                <Card title="Activité récente">
                  {data.feed.length ? (
                    <View>
                      {data.feed.slice(0, 5).map(({ href, ...item }, index, shown) => (
                        <Row
                          key={item.id}
                          last={index === shown.length - 1}
                          // What happened in a case opens it; a count of the month belongs to none, and stays a line to read.
                          onPress={href ? () => open(href) : undefined}
                          label={href ? `${item.text}. ${[item.time, item.meta].filter(Boolean).join(', ')}. Ouvrir le dossier` : undefined}
                        >
                          {/* Side by side whether the line is pressed or only read: a line that is pressed stacks what it holds. */}
                          <View style={{ flexGrow: 1, flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                            <Disc icon={FEED[item.kind].icon} tone={FEED[item.kind].tone} size={34} />
                            <View style={css.grow}>
                              <Txt>{item.text}</Txt>
                              <Txt kind="small">{[item.time, item.meta].filter(Boolean).join(' · ')}</Txt>
                            </View>
                          </View>
                        </Row>
                      ))}
                    </View>
                  ) : (
                    <Empty title="Aucune activité" />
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
              </View>
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

/** One thing that waits, on one line: its page, and how many. Gold when it waits for the reader. */
function Waiting({ item, last }: { item: MenuItem; last: boolean }) {
  return (
    <Row last={last} chevron={false} label={spoken(item)} onPress={() => open(item.path)}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Icon name={item.icon} color="marine-text" />
        <Txt kind="strong" style={css.grow}>
          {item.label}
        </Txt>
        <Counter value={item.count ?? 0} action={item.action} />
      </View>
    </Row>
  );
}

/** The figures of the firm in one card, two to a row: half the height of four tiles. One to a row when the letters are enlarged. */
function Figures({ items }: { items: { label: string; value: string; tone?: Tone }[] }) {
  const colors = useColors();
  const big = useBigText();
  return (
    <View
      style={[css.card, { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12, columnGap: 16, backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      {items.map(({ label, value, tone }) => (
        <View key={label} accessible style={{ flexGrow: 1, flexBasis: big ? '100%' : '40%' }}>
          <Txt kind="small">{label}</Txt>
          <Txt kind="heading" heading={false} color={tone ? toneColors(tone).fg : 'text'} style={{ fontVariant: ['tabular-nums'] }}>
            {value}
          </Txt>
        </View>
      ))}
    </View>
  );
}
