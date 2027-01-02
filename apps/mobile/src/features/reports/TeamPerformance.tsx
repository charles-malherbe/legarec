import { fullName } from '@legarec/contracts';
import { router } from 'expo-router';
import { View } from 'react-native';
import { count, euros } from '../../lib/cases';
import { Bars, Progress } from '../../ui/charts';
import { Button, Card, css, Empty, Fact, Txt } from '../../ui/kit';
import { Initials } from '../../ui/tiles';
import { Legend } from '../Legend';
import type { Period, Reports } from './figures';

/**
 * « Performance des collaborateurs », « Vos résultats » for an officer: listed by name, never ranked (article L1222-4 of the
 * labour code). The API decides whose lines come.
 */
export function TeamPerformance({ data, period, onTeam }: { data: Reports; period: Period; onTeam: () => void }) {
  const personal = data.scope === 'PERSONAL';
  const recovered = data.team.reduce((sum, row) => sum + row.periods[period].recovered, 0) + data.unassigned[period];
  const unassigned = data.unassigned[period];
  // Of the whole firm for one month: against nothing else.
  const goal = !personal && period === 'month' ? data.monthlyGoal : undefined;
  const ratio = goal ? Math.round((recovered / goal) * 100) : 0;
  const shares = [
    ...data.team.map((row) => ({ label: fullName(row.name), values: [row.periods[period].recovered], texts: [euros(row.periods[period].recovered)] })),
    ...(unassigned > 0 ? [{ label: 'Sans gestionnaire', values: [unassigned], texts: [euros(unassigned)] }] : []),
  ];
  return (
    <>
      <View style={{ gap: 4 }}>
        <Txt kind="heading">{personal ? 'Vos résultats' : 'Performance des collaborateurs'}</Txt>
        <Txt kind="small">{data.periods[period].text}</Txt>
      </View>
      {goal !== undefined && (
        <Card title="Objectif du mois">
          <View accessible accessibilityLabel={`Objectif du mois atteint à ${ratio} %, ${euros(recovered)} sur ${euros(goal)}`} style={{ gap: 8 }}>
            <Progress value={ratio} />
            <Txt kind="strong">{`${euros(recovered)} sur ${euros(goal)} · ${ratio} %`}</Txt>
          </View>
        </Card>
      )}
      {data.team.length > 1 && (
        <Card title="Recouvré par collaborateur">
          <Bars rows={shares} series={[{ name: 'Recouvré', color: 'marine' }]} />
        </Card>
      )}
      {data.team.length === 0 && <Empty title="Aucun gestionnaire" text="Les résultats s’affichent dès qu’un gestionnaire suit des dossiers." />}
      {data.team.map((row) => {
        const { calls, promises, promisedAmount, reminders, recovered: own } = row.periods[period];
        const name = fullName(row.name);
        return (
          <Card key={row.id}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Initials name={row.name} size={40} />
              <Txt kind="strong" heading style={css.grow}>
                {name}
              </Txt>
            </View>
            <View style={{ gap: 6 }}>
              <Fact strong label="Recouvré" value={euros(own)} />
              <Fact label="Dossiers" value={count(row.cases)} />
              <Fact label="Appels" value={count(calls)} />
              <Fact
                label="Promesses"
                value={[promises ? `${count(promises)} · ${euros(promisedAmount)}` : '0', row.kept !== null && `${row.kept} % tenues`]
                  .filter(Boolean)
                  .join(' · ')}
              />
              <Fact
                label="Relances"
                value={[count(reminders), row.overdueReminders > 0 && `${count(row.overdueReminders)} en retard`].filter(Boolean).join(' · ')}
              />
              <Fact label="Taux" value={`${row.rate} %`} />
            </View>
            <Button
              look="secondary"
              label={personal ? 'Voir vos dossiers' : 'Voir les dossiers'}
              spoken={personal ? undefined : `Voir les dossiers de ${name}`}
              onPress={() => router.navigate({ pathname: '/debiteurs', params: personal ? {} : { gestionnaire: row.id } })}
            />
          </Card>
        );
      })}
      <Card>
        <Legend
          title="Comment lire ces chiffres"
          items={[
            ...(unassigned > 0 ? [{ term: 'Sans gestionnaire', text: `${euros(unassigned)} recouvrés sur les dossiers sans gestionnaire` }] : []),
            { term: 'Appels', text: 'fiches d’appel enregistrées' },
            { term: 'Relances et recouvré', text: 'sur les dossiers suivis aujourd’hui' },
            { term: 'Promesses tenues', text: 'échues depuis 30 jours' },
            { term: 'Relances en retard', text: 'prévues à l’agenda depuis 30 jours, non faites' },
            { term: 'Dossiers en cours et taux', text: 'à ce jour, toutes périodes' },
          ]}
          note="Ce suivi sert à organiser le travail et à former, sans classement."
        />
      </Card>
      {!personal && <Button look="secondary" icon="users" label="Suivi détaillé" onPress={onTeam} />}
    </>
  );
}
