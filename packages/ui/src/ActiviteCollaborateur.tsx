import { ACTIVITY_LABELS, formatCents, formatDate, GOAL_LABELS, type ActivityGoal, type ActivityKind, type MemberActivity } from '@legarec/contracts';
import { lazy, Suspense, useEffect, useRef } from 'react';
import css from './ActiviteCollaborateur.module.css';
import { Carte } from './Carte';
import { EtatListe } from './EtatListe';
import layout from './layout.module.css';
import { Tableau } from './Tableau';

// The charts are only loaded with them.
const CarteChaleur = lazy(() => import('./GraphiquesActivite').then((module) => ({ default: module.CarteChaleur })));
const Anneaux = lazy(() => import('./GraphiquesActivite').then((module) => ({ default: module.Anneaux })));

const KINDS = Object.keys(ACTIVITY_LABELS) as ActivityKind[];
const COLORS: Record<ActivityGoal['id'], string> = { calls: 'var(--marine)', promises: 'var(--or)', cashed: 'var(--success)' };
const number = (value: number) => value.toLocaleString('fr-FR');
const actions = (count: number) => (count === 0 ? 'aucune action' : `${number(count)} action${count > 1 ? 's' : ''}`);
const DETAIL: Record<ActivityGoal['id'], (goal: ActivityGoal) => string> = {
  calls: ({ done, goal }) => `${number(done)} sur ${number(goal)} attendus depuis le début du mois`,
  promises: ({ done, goal }) => `${number(done)} sur ${number(goal)} arrivées à échéance sur 30 jours`,
  cashed: ({ done, goal }) => `${formatCents(done, { decimals: 'never' })} sur l’objectif mensuel du cabinet, ${formatCents(goal, { decimals: 'never' })}`,
};

/** What a collaborator did day by day, and how far their goals are reached (11/12/2026). */
export function ActiviteCollaborateur({ activity }: { activity: MemberActivity }) {
  const scroll = useRef<HTMLDivElement>(null);
  const rows = activity.days.map((day) => ({ ...day, total: KINDS.reduce((sum, kind) => sum + day[kind], 0) }));
  const total = rows.reduce((sum, day) => sum + day.total, 0);
  useEffect(() => {
    scroll.current?.scrollTo?.({ left: scroll.current.scrollWidth });
  }, []);
  return (
    <div className={layout.stack}>
      <Carte title="Activité des six derniers mois" description="Appels qualifiés, relances et messages envoyés, paiements enregistrés, jour par jour">
        {total === 0 ? (
          <EtatListe kind="empty" title="Aucune activité" text="Les appels, les relances, les messages et les paiements s’afficheront ici." compact />
        ) : (
          <>
            {/* Reached with the keyboard too, to be scrolled on a narrow screen. */}
            <div ref={scroll} className={css.scroll} role="region" aria-label="Calendrier de l’activité" tabIndex={0}>
              <Suspense fallback={null}>
                <CarteChaleur
                  from={activity.from}
                  to={activity.to}
                  values={Object.fromEntries(rows.map((day) => [day.day, day.total]))}
                  label={`${actions(total)} du ${formatDate(activity.from)} au ${formatDate(activity.to)}, sur ${rows.length} jour${rows.length > 1 ? 's' : ''}`}
                  describe={(day, value) => `${formatDate(day)} : ${actions(value)}`}
                />
              </Suspense>
            </div>
            <dl className={css.totals}>
              {KINDS.map((kind) => (
                <div key={kind}>
                  <dt>{ACTIVITY_LABELS[kind]}</dt>
                  <dd>{number(rows.reduce((sum, day) => sum + day[kind], 0))}</dd>
                </div>
              ))}
            </dl>
            <details className={layout.details}>
              <summary>Voir les données</summary>
              <Tableau
                caption="Activité jour par jour"
                hideCaption
                sticky={false}
                dense
                columns={[
                  { key: 'day', label: 'Jour', value: (row: (typeof rows)[number]) => formatDate(row.day) },
                  ...KINDS.map((kind) => ({
                    key: kind,
                    label: ACTIVITY_LABELS[kind],
                    align: 'right' as const,
                    value: (row: (typeof rows)[number]) => number(row[kind]),
                  })),
                ]}
                rows={[...rows].reverse()}
                rowId={(row) => row.day}
              />
            </details>
          </>
        )}
      </Carte>
      <Carte title="Objectifs atteints">
        {activity.goals.length === 0 ? (
          <p className={layout.hint}>Aucun objectif n’est fixé. Ils se règlent dans Paramètres, « Règles et validations ».</p>
        ) : (
          <div className={css.goals}>
            <Suspense fallback={<div className={css.rings} />}>
              <Anneaux
                label={`Objectifs atteints : ${activity.goals.map((goal) => `${GOAL_LABELS[goal.id]} ${goal.percent} %`).join(', ')}`}
                rings={activity.goals.map((goal) => ({ name: GOAL_LABELS[goal.id], percent: goal.percent, color: COLORS[goal.id] }))}
              />
            </Suspense>
            <ul className={css.legend}>
              {activity.goals.map((goal) => (
                <li key={goal.id}>
                  <span aria-hidden className={css.dot} style={{ background: COLORS[goal.id] }} />
                  <span className={layout.strong}>{GOAL_LABELS[goal.id]}</span>
                  <span className={css.percent}>{goal.percent} %</span>
                  <span className={css.detail}>{DETAIL[goal.id](goal)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Carte>
    </div>
  );
}
