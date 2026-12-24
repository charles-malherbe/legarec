import { ACTIVITY_LABELS, formatDate, memberActivity } from '@legarec/contracts';
import { View } from 'react-native';
import { count } from '../../lib/cases';
import { useApi } from '../../lib/data';
import { counted } from '../../lib/groups';
import { Bars, Progress } from '../../ui/charts';
import { Card, css, Empty, Fact, Failure, Loading, Txt } from '../../ui/kit';
import { actionsText, byMonth, goalLabel, goalText, KINDS } from './team';

/** What a collaborator did over six months, by month and by kind, then the goals. */
export function MemberActivity({ path }: { path: string }) {
  const { data, error, refetch } = useApi(memberActivity, path);
  if (!data) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <Loading />;
  const months = byMonth(data);
  const total = months.reduce((sum, month) => sum + month.total, 0);
  const days = data.days.filter((day) => KINDS.some((kind) => day[kind] > 0)).length;
  return (
    <>
      <Card title="Activité des six derniers mois">
        <Txt kind="small">Appels qualifiés, relances et messages envoyés, paiements enregistrés</Txt>
        {total === 0 ? (
          <Empty title="Aucune activité" text="Les appels, les relances, les messages et les paiements s’afficheront ici." />
        ) : (
          <>
            <Txt color="text-2">{`${actionsText(total)} du ${formatDate(data.from)} au ${formatDate(data.to)}, sur ${counted(days, 'jour')}`}</Txt>
            <Bars
              series={[{ name: 'Actions', color: 'marine' }]}
              rows={months.map((month) => ({ label: month.label, values: [month.total], texts: [actionsText(month.total)] }))}
            />
            {KINDS.map((kind) => (
              <Fact key={kind} label={ACTIVITY_LABELS[kind]} value={count(data.days.reduce((sum, day) => sum + day[kind], 0))} />
            ))}
          </>
        )}
      </Card>
      <Card title="Objectifs atteints">
        {data.goals.length === 0 && <Txt kind="small">Aucun objectif n’est fixé. Ils se règlent dans Paramètres, « Règles et validations ».</Txt>}
        {data.goals.map((goal) => (
          <View key={goal.id} accessible style={{ gap: 6 }}>
            <View style={css.between}>
              <Txt kind="strong">{goalLabel(goal)}</Txt>
              <Txt kind="strong">{goal.percent} %</Txt>
            </View>
            <Progress value={goal.percent} />
            <Txt kind="small">{goalText(goal)}</Txt>
          </View>
        ))}
      </Card>
    </>
  );
}
