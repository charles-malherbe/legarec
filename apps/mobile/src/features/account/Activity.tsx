import { ACTIVITY_LABELS, formatCents, formatDate, GOAL_LABELS, memberActivity, type ActivityGoal, type ActivityKind } from '@legarec/contracts';
import { useRef, useState, type ComponentRef } from 'react';
import { ScrollView, View } from 'react-native';
import { useApi } from '../../lib/data';
import { Button, Card, css, Empty, Fact, Failure, Loading, Txt } from '../../ui/kit';
import { Meter } from '../../ui/Meter';
import { useColors, type Tone } from '../../ui/theme';
import { levelOf, weeksOf } from './activity';
import { Even } from '../../ui/even';

const KINDS = Object.keys(ACTIVITY_LABELS) as ActivityKind[];
const TONES: Record<ActivityGoal['id'], Tone> = { calls: 'marine', promises: 'info', cashed: 'success' };
const SHADES = [0, 0.3, 0.5, 0.75, 1];
const number = (value: number) => value.toLocaleString('fr-FR');
const actions = (count: number) => (count === 0 ? 'aucune action' : `${number(count)} action${count > 1 ? 's' : ''}`);
const whole = (cents: number) => formatCents(cents, { decimals: 'never' });
const DETAIL: Record<ActivityGoal['id'], (goal: ActivityGoal) => string> = {
  calls: ({ done, goal }) => `${number(done)} sur ${number(goal)} attendus depuis le début du mois`,
  promises: ({ done, goal }) => `${number(done)} sur ${number(goal)} arrivées à échéance sur 30 jours`,
  cashed: ({ done, goal }) => `${whole(done)} sur l’objectif mensuel du cabinet, ${whole(goal)}`,
};

/** What a collaborator did day by day, and how far their goals are reached: one's own (`/account/activity`), or of a sheet. */
export function Activity({ path }: { path: string }) {
  const { data, error, refetch } = useApi(memberActivity, path);
  const [open, setOpen] = useState(false);
  if (!data) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <Loading />;
  const rows = data.days.map((day) => ({ ...day, total: KINDS.reduce((sum, kind) => sum + day[kind], 0) }));
  const total = rows.reduce((sum, day) => sum + day.total, 0);
  return (
    <>
      <Card title="Activité des six derniers mois">
        <Txt kind="small">Appels qualifiés, relances et messages envoyés, paiements enregistrés, jour par jour</Txt>
        {total === 0 ? (
          <Empty title="Aucune activité" text="Les appels, les relances, les messages et les paiements s’afficheront ici." icon="chart" />
        ) : (
          <>
            <Heat
              from={data.from}
              to={data.to}
              values={new Map(rows.map((day) => [day.day, day.total]))}
              label={`${actions(total)} du ${formatDate(data.from)} au ${formatDate(data.to)}, sur ${rows.length} jour${rows.length > 1 ? 's' : ''}`}
            />
            <View style={{ gap: 6 }}>
              {KINDS.map((kind) => (
                <Fact key={kind} label={ACTIVITY_LABELS[kind]} value={number(rows.reduce((sum, day) => sum + day[kind], 0))} />
              ))}
            </View>
            <Button look="link" label={open ? 'Masquer les données' : 'Voir les données'} onPress={() => setOpen(!open)} />
            {open && (
              <View style={{ gap: 12 }}>
                {[...rows].reverse().map((row) => (
                  <Even key={row.day} accessible>
                    <Txt kind="strong">{formatDate(row.day)}</Txt>
                    <Txt kind="small">
                      {KINDS.filter((kind) => row[kind] > 0)
                        .map((kind) => `${ACTIVITY_LABELS[kind]} : ${number(row[kind])}`)
                        .join(' · ')}
                    </Txt>
                  </Even>
                ))}
              </View>
            )}
          </>
        )}
      </Card>
      <Card title="Objectifs atteints">
        {data.goals.length === 0 ? (
          <Txt color="text-2">Aucun objectif n’est fixé. Ils se règlent dans Paramètres, « Règles et validations ».</Txt>
        ) : (
          data.goals.map((goal) => (
            <Meter
              key={goal.id}
              label={GOAL_LABELS[goal.id]}
              value={`${goal.percent}\u00a0%`}
              percent={goal.percent}
              tone={TONES[goal.id]}
              detail={DETAIL[goal.id](goal)}
            />
          ))
        )}
      </Card>
    </>
  );
}

/** A square a day, the darker the more was done, the latest weeks first in sight. */
function Heat({ from, to, values, label }: { from: string; to: string; values: Map<string, number>; label: string }) {
  const colors = useColors();
  const box = useRef<ComponentRef<typeof ScrollView>>(null);
  const highest = Math.max(0, ...values.values());
  const cell = (level: number, key: string | number) => (
    <View key={key} style={{ width: 14, height: 14, borderRadius: 3, backgroundColor: colors['surface-3'], overflow: 'hidden' }}>
      <View style={{ flex: 1, backgroundColor: colors['marine-text'], opacity: SHADES[level] }} />
    </View>
  );
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ gap: 8 }}>
      <ScrollView ref={box} horizontal showsHorizontalScrollIndicator={false} onContentSizeChange={() => box.current?.scrollToEnd({ animated: false })}>
        {weeksOf(from, to).map(({ days, month }, index) => (
          <View key={index} style={{ width: 17, gap: 3, paddingTop: 20 }}>
            {!!month && (
              <Txt kind="small" lines={1} style={{ position: 'absolute', top: 0, left: 0, width: 60 }}>
                {month}
              </Txt>
            )}
            {days.map((day, row) => (day ? cell(levelOf(values.get(day) ?? 0, highest), row) : <View key={row} style={{ height: 14 }} />))}
          </View>
        ))}
      </ScrollView>
      <View style={css.wrap}>
        <Txt kind="small">Moins</Txt>
        {SHADES.map((_, level) => cell(level, level))}
        <Txt kind="small">Plus</Txt>
      </View>
    </View>
  );
}
