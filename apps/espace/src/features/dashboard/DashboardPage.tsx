import {
  companyName,
  dashboard as dashboardSchema,
  firstNameCase,
  formatCents,
  fullName,
  shellData,
  sirenText,
  siretText,
  todayInParis,
  type CaseStatus,
  type Dashboard,
} from '@legarec/contracts';
import {
  AffichageCompact,
  Alerte,
  Avatar,
  Avis,
  Badge,
  Bouton,
  Case,
  ChiffresCles,
  EtatListe,
  Icone,
  HistogrammeMensuel,
  Identifiant,
  Jauge,
  PageHeader,
  Progression,
  Repartition,
  Statut,
  Tableau,
  Toolbar,
  useToast,
  type AvatarProps,
  type IconName,
  type Tone,
  TexteIdentifiants,
} from '@legarec/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { use, useState, type CSSProperties } from 'react';
import { Link } from 'react-router';
import { z } from 'zod';
import { api } from '../../app/api';
import { useCreditorScope } from '../../app/creditorScope';
import { useExport } from '../../app/exportFile';
import { soonAt } from '../../app/features';
import { useCurrentUser } from '../../app/session';
import css from './Dashboard.module.css';

export const STATUS_TONE: Record<CaseStatus, Tone> = {
  OVERDUE: 'danger',
  PROMISE: 'warning',
  REMINDER: 'info',
  DISPUTE: 'violet',
  SETTLED: 'success',
  PLAN: 'warning',
  FORMAL_NOTICE: 'danger',
  LITIGATION: 'danger',
  NEW: 'neutral',
  LOST: 'neutral',
  INSOLVENCY: 'danger',
  UNREACHABLE: 'warning',
  ON_HOLD: 'violet',
};
/** Each kind of news with its icon of the catalogue (Tabler only, 18/12/2026), never a character drawn as an icon. */
const FEED: Record<Dashboard['feed'][number]['kind'], { icon: IconName; tone: Tone }> = {
  PAYMENT: { icon: 'euro', tone: 'success' },
  CALL: { icon: 'phone', tone: 'marine' },
  MESSAGE: { icon: 'mail', tone: 'info' },
  APPROVAL: { icon: 'check', tone: 'marine' },
  ALERT: { icon: 'alert', tone: 'danger' },
  SYSTEM: { icon: 'info', tone: 'neutral' },
};
/** From what is not due yet to the oldest: the blues of the brand, darker with age, then red for the last step. */
const AGES = ['var(--data-1)', 'var(--data-2)', 'var(--data-3)', 'var(--marine-text)', 'var(--danger)'];
/** « 1 débiteur », « 64 débiteurs ». */
const count = (value: number, one: string, many: string) => `${value}\u00a0${value > 1 ? many : one}`;

const PRESENCE: Record<Dashboard['team'][number]['presence'], AvatarProps['presence']> = { available: 'dispo', call: 'call', pause: 'pause', away: 'off' };
/** The year is the current one, as the API counts it. */
const periods = (today: string) =>
  [
    ['week', 'Cette semaine'],
    ['month', 'Ce mois'],
    ['year', today.slice(0, 4)],
  ] as const;

export function DashboardPage() {
  const user = useCurrentUser();
  const scope = useCreditorScope();
  const compact = use(AffichageCompact);
  const Notice = compact ? Avis : Alerte;
  const client = useQueryClient();
  const toast = useToast();
  const [period, setPeriod] = useState<'week' | 'month' | 'year'>('month');
  const key = ['dashboard', scope.id];
  const { data, error, refetch } = useQuery({
    queryKey: key,
    queryFn: () => api(dashboardSchema, `/dashboard?creditor=${scope.id}`),
  });
  const { exporting, exportFile } = useExport();
  const { data: shell } = useQuery({ queryKey: ['shell'], queryFn: () => api(shellData, '/shell'), enabled: false });

  const setDone = async (id: string, done: boolean) => {
    await api(z.undefined(), `/dashboard/priorities/${id}`, { method: 'PUT', body: { done } });
    await client.invalidateQueries({ queryKey: key });
  };
  const toggle = async (id: string, done: boolean) => {
    await setDone(id, done);
    toast({ message: done ? 'Priorité marquée comme faite.' : 'Priorité à refaire.', undo: () => void setDone(id, !done) });
  };
  const creditorName = companyName(shell?.creditors.find((item) => item.id === scope.id)?.name) || 'Tous les créanciers';
  const scopeText = scope.id === 'all' ? 'tous les créanciers' : creditorName;
  const date = data ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full', timeZone: 'Europe/Paris' }).format(new Date(data.date)) : '';
  const current = data?.periods[period];
  const done = data?.priorities.filter((item) => item.done).length ?? 0;
  const next = data?.priorities.find((item) => !item.done)?.id;
  const portfolio = data ? { GLOBAL: 'chiffres du cabinet', TEAM: scopeText, PERSONAL: 'vos dossiers' }[data.scope] : scopeText;

  // The period chosen here sets « Recouvré » and the export: the tabs stand just above the figures. In the application they
  // come first, as in its mock-up: all of them in sight when it opens.
  const figures = data && (
    <div className={css.figures}>
      <Toolbar
        label="Période"
        tabsLabel="Période"
        noSearch
        tabs={periods(todayInParis()).map(([id, label]) => ({ label, selected: id === period, pick: () => setPeriod(id) }))}
        scope={{ name: creditorName, onReset: scope.id === 'all' ? undefined : () => scope.setId('all') }}
        note={current?.note}
      />
      <ChiffresCles
        label="Indicateurs clés"
        size="lg"
        stats={[
          {
            label: 'Encours total',
            value: formatCents(data.outstanding, { decimals: 'never' }),
            sub: `${data.debtors} débiteurs · ${data.invoices.toLocaleString('fr-FR')} factures`,
          },
          {
            label: 'Échu à plus de 30 jours',
            value: formatCents(data.overdue30, { decimals: 'never' }),
            tone: 'danger',
            sub: data.overdue30Sub,
          },
          {
            label: 'Recouvré',
            value: current ? formatCents(current.recovered, { decimals: 'never' }) : '',
            tone: 'success',
            bar: current?.targetRatio ?? undefined,
            barTone: 'success',
            sub: current?.recoveredSub ?? ' ',
          },
          {
            label: 'Factures recouvrées',
            value: `${data.invoicesRecovered.toLocaleString('fr-FR')} / ${data.invoicesEntrusted.toLocaleString('fr-FR')}`,
            sub: `${data.invoicesEntrusted ? Math.round((data.invoicesRecovered / data.invoicesEntrusted) * 100) : 0} % des factures confiées`,
          },
        ]}
      />
    </div>
  );

  return (
    <>
      <PageHeader
        title={`Bonjour ${firstNameCase(user.firstName)}`}
        description={data ? `${date.charAt(0).toUpperCase()}${date.slice(1)} · ${portfolio}` : ' '}
        actions={[
          { label: 'Exporter', loading: exporting, onPress: () => void exportFile(`/dashboard/export?creditor=${scope.id}&period=${period}`) },
          { label: 'Démarrer ma session d’appels', href: '/appels', soon: soonAt('/appels') },
          ...(user.role === 'CLAIMS_OFFICER' ? [] : [{ label: 'Nouveau dossier', kbd: 'N', href: '/debiteurs/nouveau' }]),
        ]}
      />
      {/* Claims deposited by creditors, waiting before they become cases (question 155): the Director and the manager. */}
      {!!data?.depositsWaiting && (
        <Notice
          tone="info"
          title={`${data.depositsWaiting} créance${data.depositsWaiting > 1 ? 's' : ''} déposée${data.depositsWaiting > 1 ? 's' : ''} à valider`}
          text="Déposées par les créanciers dans leur portail : ouvrez le dossier ou refusez-les avec un motif."
          actionLabel="Voir les dépôts"
          actionHref="/debiteurs?onglet=depots"
        />
      )}
      {error ? (
        <EtatListe kind="error" onAction={() => void refetch()} />
      ) : !data ? (
        <EtatListe kind="loading" count={6} />
      ) : (
        // Three bands, in the order of the day (14/12/2026): what to do today, then the figures of the period, then the
        // charts and the lists of the portfolio. A grid in each band, laid out on the width of the board, in rem.
        <div className={css.board}>
          {compact && figures}
          <div className={css.today}>
            <section aria-labelledby="actions-titre" className={css.card}>
              <div className={css.head}>
                <div className={css.heading}>
                  <h2 id="actions-titre">Priorités du jour</h2>
                  <span className={css.sub}>Classées par montant et par urgence</span>
                </div>
                <div className={css.progress}>
                  <span>
                    {done} / {data.priorities.length} faites
                  </span>
                  <Progression
                    value={data.priorities.length ? (done / data.priorities.length) * 100 : 0}
                    tone="success"
                    size="md"
                    label="Priorités faites"
                    layout={{ width: 96 }}
                  />
                </div>
              </div>
              {data.priorities.length === 0 ? (
                <EtatListe kind="empty" title="Aucune priorité aujourd’hui" />
              ) : (
                <ul className={css.list}>
                  {data.priorities.map((item) => (
                    <li key={item.id} className={css.priority} data-done={item.done || undefined}>
                      <Case hideLabel label={`Marquer « ${item.title} » comme fait`} checked={item.done} onToggle={(next) => void toggle(item.id, next)} />
                      <div className={css.text}>
                        <span className={css.title}>
                          <TexteIdentifiants text={item.title} />
                        </span>
                        <span className={css.meta}>
                          <TexteIdentifiants text={item.meta} />
                        </span>
                      </div>
                      <span className={css.tag}>
                        <Badge label={item.tag} tone={STATUS_TONE[item.tone]} />
                      </span>
                      <Bouton
                        // The first one still to do stands out: where the day goes on (20/12/2026).
                        variant={item.id === next ? 'primary' : 'secondary'}
                        size="sm"
                        label={item.cta}
                        ariaLabel={`${item.cta} : ${item.title}`}
                        href={item.href}
                        soon={soonAt(item.href)}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section aria-labelledby="flux-titre" className={css.card}>
              <div className={css.head}>
                <h2 id="flux-titre">En direct</h2>
                <Statut label="Mis à jour à l'instant" tone="success" />
              </div>
              <ol className={css.feed} data-scrolls={compact || undefined} tabIndex={compact ? 0 : undefined}>
                {data.feed.map((item) => (
                  <li key={item.id}>
                    <span aria-hidden className={css.symbol} data-tone={FEED[item.kind].tone}>
                      <Icone icon={FEED[item.kind].icon} size={14} />
                    </span>
                    <span className={css.text}>
                      <span className={css.feedText}>{item.text}</span>
                      <span className={css.hint}>{item.meta}</span>
                    </span>
                    <span className={css.hint}>{item.time}</span>
                  </li>
                ))}
              </ol>
              <Link to="/notifications" className={css.more}>
                Toutes les notifications →
              </Link>
            </section>
          </div>
          {!compact && figures}
          <div className={css.pair}>
            <MonthlyChart data={data} />
            <section aria-labelledby="balance-titre" className={css.card}>
              <div className={css.head}>
                <div className={css.heading}>
                  <h2 id="balance-titre">Balance âgée</h2>
                  <span className={css.sub}>Encours de {formatCents(data.outstanding, { decimals: 'never' })} par ancienneté</span>
                </div>
              </div>
              <div className={css.body}>
                <Repartition
                  variant="bar"
                  label="Encours par ancienneté"
                  data={data.aging.map((item, index) => ({ name: item.label, value: item.amount, color: AGES[index] ?? AGES.at(-1)! }))}
                  // Two buckets of the same amount have the same share: the share of a value is that of its bucket.
                  valueFormatter={(value) =>
                    `${formatCents(value, { decimals: 'never' })} (${data.aging.find((item) => item.amount === value)?.percent ?? 0}\u00a0%)`
                  }
                />
              </div>
            </section>
          </div>
          <section aria-labelledby="mandants-titre" className={css.card}>
            <div className={css.head}>
              <div className={css.heading}>
                <h2 id="mandants-titre">Encours par créancier</h2>
                <span className={css.sub}>Part de chacun dans l’encours de {formatCents(data.outstanding, { decimals: 'never' })}</span>
              </div>
              <Link to="/creanciers">Tous les créanciers →</Link>
            </div>
            <Tableau
              caption="Encours par créancier"
              opens="name"
              hideCaption
              // Without a minimum width, the table fits the card; on a narrow card, one card per creditor.
              tight="fit"
              narrowCards
              bordered={false}
              // The largest outstanding first (19/12/2026), whatever order the API gives.
              rows={[...data.creditors].sort((a, b) => b.outstanding - a.outstanding)}
              rowId={(row) => row.id}
              columns={[
                {
                  key: 'name',
                  label: 'Créancier',
                  // Debtors and invoices under the name (19/12/2026): four columns, four lines of a card on a phone.
                  render: (row) => (
                    <span className={css.text}>
                      <Link to={`/creanciers/${row.id}`} className={css.strong}>
                        {companyName(row.name)}
                      </Link>
                      <span className={css.hint}>
                        SIREN <Identifiant value={sirenText(row.siren)} /> · {row.sector}
                      </span>
                      <span className={css.hint}>
                        {count(row.debtors, 'débiteur', 'débiteurs')} · {count(row.invoices, 'facture', 'factures')}
                      </span>
                    </span>
                  ),
                },
                {
                  key: 'outstanding',
                  label: 'Encours',
                  align: 'right',
                  width: '200px',
                  render: (row) => {
                    const share = data.outstanding > 0 ? Math.round((row.outstanding / data.outstanding) * 100) : 0;
                    // The bar against the largest outstanding, so that the creditors compare at a glance.
                    const largest = Math.max(...data.creditors.map((item) => item.outstanding));
                    const length = largest > 0 ? Math.round((row.outstanding / largest) * 100) : 0;
                    return (
                      <span className={css.share}>
                        <span className={css.strong}>{formatCents(row.outstanding, { decimals: 'never' })}</span>
                        {/* The bar compares the creditors; the share is written under it: drawn for the eye only. */}
                        <span className={css.shareTrack} aria-hidden="true">
                          <span className={css.shareFill} style={{ '--share': length } as CSSProperties} />
                        </span>
                        <span className={css.hint}>{share}&nbsp;% de l’encours</span>
                      </span>
                    );
                  },
                },
                // Since the first mandate, as the rate that follows (recovered on entrusted): not one year only.
                { key: 'recovered', label: 'Recouvré', align: 'right', value: (row) => formatCents(row.recovered, { decimals: 'never' }) },
                {
                  key: 'rate',
                  label: 'Taux',
                  width: '180px',
                  render: (row) => <Progression value={row.rate} tone="marine" size="md" showValue label={`Taux de ${companyName(row.name)}`} />,
                },
              ]}
            />
          </section>
          <div className={css.pair}>
            <section aria-labelledby="top-titre" className={css.card}>
              <div className={css.head}>
                <h2 id="top-titre">Principaux débiteurs</h2>
                <Link to="/debiteurs">Tous →</Link>
              </div>
              <ul className={css.list}>
                {data.topDebtors.map((item) => (
                  <li key={item.id}>
                    <Link to={`/debiteurs/${item.id}`} className={css.debtor}>
                      <span className={css.text}>
                        <span className={css.strong}>{companyName(item.name)}</span>
                        {/* Three lines (22/12/2026): the name, the creditor, the SIRET. */}
                        <span className={css.meta}>{companyName(item.creditor)}</span>
                        <span className={css.meta}>
                          SIRET <Identifiant value={siretText(item.siret)} />
                        </span>
                      </span>
                      <span className={css.amount}>
                        <strong>{formatCents(item.amount, { decimals: 'never' })}</strong>
                        <Badge label={`${item.statusLabel} · ${item.daysLate} j`} tone={STATUS_TONE[item.status]} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
            {data.scope !== 'PERSONAL' && (
              <section aria-labelledby="team-titre" className={css.card}>
                <div className={css.head}>
                  <h2 id="team-titre">Équipe aujourd&apos;hui</h2>
                  <Link to="/rapports?onglet=equipe">Suivi détaillé →</Link>
                </div>
                <ul className={css.team}>
                  {data.team.map((item) => (
                    <li key={item.id}>
                      <Avatar title={fullName(item.name)} size={32} presence={PRESENCE[item.presence]} />
                      <span className={css.text}>
                        <span className={css.teamRow}>
                          <span>{fullName(item.name)}</span>
                          <span className={css.hint}>{item.calls === null ? 'En congé' : `${item.calls} / ${item.target}`}</span>
                        </span>
                        <Progression
                          value={item.calls === null ? 0 : (item.calls / item.target) * 100}
                          tone={item.calls !== null && item.calls / item.target >= 0.75 ? 'success' : 'marine'}
                          label={`Appels de ${fullName(item.name)}`}
                        />
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function MonthlyChart({ data }: { data: Dashboard }) {
  const thousands = (value: number) => `${Math.round(value / 100_000)} k€`;
  const last = data.months.at(-1);
  // Without a goal in the settings, none is drawn (question 97).
  const ratio = last && data.monthlyTarget ? Math.round((last.amount / data.monthlyTarget) * 100) : null;
  return (
    <section aria-labelledby="mois-titre" className={css.card}>
      <div className={css.head}>
        <div className={css.heading}>
          <h2 id="mois-titre">Montants recouvrés</h2>
          <span className={css.sub}>
            6 derniers mois{data.monthlyTarget ? ` · objectif mensuel ${formatCents(data.monthlyTarget, { decimals: 'never' })}` : ''}
          </span>
        </div>
        {ratio !== null && (
          // Beyond the goal, the arc goes on and a line marks where it was reached.
          <Jauge value={ratio} max={Math.max(100, ratio)} target={ratio > 100 ? 100 : undefined} label={`Objectif mensuel atteint à ${ratio} %`}>
            <span className={css.target}>
              {last?.label} : {ratio} % de l&apos;objectif
            </span>
          </Jauge>
        )}
      </div>
      <div className={css.body}>
        <HistogrammeMensuel label="Recouvré par mois" data={data.months} target={data.monthlyTarget} valueFormatter={thousands} />
      </div>
    </section>
  );
}
