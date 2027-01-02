import { formatCents, fullName, type reportsData, type TeamFigures } from '@legarec/contracts';
import { Avatar, Carte, Jauge, Legende, ListeBarres, Tableau } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { Link } from 'react-router';
import type { z } from 'zod';
import css from './Reports.module.css';

type Data = z.infer<typeof reportsData>;
type Row = Data['team'][number];
const euros = (value: number) => formatCents(value, { decimals: 'never' });
const count = (value: number) => value.toLocaleString('fr-FR');

export const TEAM_FIGURES = ['Dossiers en cours', 'Appels', 'Promesses', 'Relances', 'Recouvré'];
/** The key figures of « Performances » (20/12/2026): the total of the team over the period, with the cases of nobody. */
export function teamFigures(data: Data, period: keyof Data['periods']): { label: string; value: string }[] {
  const total = (key: keyof TeamFigures) => data.team.reduce((sum, row) => sum + row.periods[period][key], 0);
  return [
    { label: 'Dossiers en cours', value: count(data.team.reduce((sum, row) => sum + row.cases, 0)) },
    { label: 'Appels', value: count(total('calls')) },
    { label: 'Promesses', value: count(total('promises')) },
    { label: 'Relances', value: count(total('reminders')) },
    { label: 'Recouvré', value: euros(total('recovered') + data.unassigned[period]) },
  ];
}

/**
 * « Performance des collaborateurs » (11/12/2026), « Vos résultats » for an officer: what each one did over the period of
 * the page. The API decides whose lines come. Listed by name, without any ranking (article L1222-4 of the labour code, as
 * on « Équipe »); each column of figures sorts on request.
 */
export function TeamPerformance({ data, period, description }: { data: Data; period: keyof Data['periods']; description: string }) {
  const personal = data.scope === 'PERSONAL';
  const title = personal ? 'Vos résultats' : 'Performance des collaborateurs';
  const of = (row: Row): TeamFigures => row.periods[period];
  const total = (key: keyof TeamFigures) => data.team.reduce((sum, row) => sum + of(row)[key], 0);
  const unassigned = data.unassigned[period];
  // Of the whole firm for one month: against nothing else.
  const goal = !personal && period === 'month' ? data.monthlyGoal : undefined;
  const recovered = total('recovered') + unassigned;
  const ratio = goal ? Math.round((recovered / goal) * 100) : 0;
  // The recovered of each one, in the order of the table (by name), never ranked; with the cases of nobody, the total.
  const shares =
    data.team.length > 1
      ? [
          ...data.team.map((row) => ({ name: fullName(row.name), value: of(row).recovered })),
          ...(unassigned > 0 ? [{ name: 'Sans gestionnaire', value: unassigned }] : []),
        ]
      : [];
  return (
    <Carte
      title={title}
      description={description}
      padding="none"
      actionLabel={personal ? undefined : 'Suivi détaillé →'}
      actionVariant="link"
      actionHref={personal ? undefined : '/rapports?onglet=equipe'}
      footer={
        <Legende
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
      }
    >
      {(goal !== undefined || shares.length > 0) && (
        <div className={css.charts}>
          {goal !== undefined && (
            // As on the dashboard: beyond the goal, the arc goes on and a gold line marks where it was reached.
            <Jauge value={ratio} max={Math.max(100, ratio)} target={ratio > 100 ? 100 : undefined} label={`Objectif du mois atteint à ${ratio} %`}>
              <span className={layout.text}>
                <span>Objectif du mois</span>
                <strong className={layout.num}>
                  {euros(recovered)} sur {euros(goal)} · {ratio} %
                </strong>
              </span>
            </Jauge>
          )}
          {shares.length > 0 && (
            <div className={css.share}>
              <h3>Recouvré par collaborateur</h3>
              <ListeBarres label="Recouvré par collaborateur" data={shares} valueFormatter={euros} />
            </div>
          )}
        </div>
      )}
      <Tableau
        caption={title}
        opens="name"
        hideCaption
        bordered={false}
        tight="fit"
        // A handful of rows: never a scroll of its own inside the card.
        sticky={false}
        // One card per manager on a phone: the amount recovered stays in sight instead of being scrolled away.
        narrowCards
        rows={data.team}
        rowId={(row) => row.id}
        state={
          data.team.length === 0
            ? { kind: 'empty', title: 'Aucun collaborateur', text: 'Les résultats s’affichent dès qu’un collaborateur suit des dossiers.' }
            : undefined
        }
        columns={[
          {
            key: 'name',
            label: 'Collaborateur',
            width: '15rem',
            sortValue: (row) => fullName(row.name),
            render: (row) => (
              <span className={layout.inline} style={{ flexWrap: 'nowrap' }}>
                <Avatar title={fullName(row.name)} size={32} />
                <span className={layout.text}>
                  <strong>{fullName(row.name)}</strong>
                  <Link
                    className={layout.link}
                    to={personal ? '/debiteurs' : `/debiteurs?gestionnaire=${row.id}`}
                    aria-label={personal ? 'Voir vos dossiers' : `Voir les dossiers de ${fullName(row.name)}`}
                  >
                    {personal ? 'Voir vos dossiers' : 'Voir les dossiers'}
                  </Link>
                </span>
              </span>
            ),
          },
          { key: 'cases', label: 'Dossiers', align: 'right', sortValue: (row) => row.cases, value: (row) => count(row.cases) },
          { key: 'calls', label: 'Appels', align: 'right', sortValue: (row) => of(row).calls, value: (row) => count(of(row).calls) },
          {
            key: 'promises',
            label: 'Promesses',
            align: 'right',
            sortValue: (row) => of(row).promises,
            value: (row) => ({
              text: of(row).promises ? `${count(of(row).promises)} · ${euros(of(row).promisedAmount)}` : '0',
              sub: row.kept === null ? undefined : `${row.kept} % tenues`,
            }),
          },
          {
            key: 'reminders',
            label: 'Relances',
            align: 'right',
            sortValue: (row) => of(row).reminders,
            value: (row) => ({ text: count(of(row).reminders), sub: row.overdueReminders ? `${count(row.overdueReminders)} en retard` : undefined }),
          },
          {
            key: 'recovered',
            label: 'Recouvré',
            align: 'right',
            sortValue: (row) => of(row).recovered,
            value: (row) => ({ text: euros(of(row).recovered), strong: true }),
          },
          { key: 'rate', label: 'Taux', align: 'right', sortValue: (row) => row.rate, value: (row) => `${row.rate} %` },
        ]}
      />
    </Carte>
  );
}
