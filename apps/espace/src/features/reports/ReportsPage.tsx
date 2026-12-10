import { companyName, formatCents, fullName, REPORT_FREQUENCY_LABELS, reportFrequency, reportsData, SCHEDULED_TITLE_MAX, shellData } from '@legarec/contracts';
import { Avatar, Bouton, Carte, Case, Champ, EtatListe, Interrupteur, PageHeader, Progression, Tableau, Toolbar, useConfirm, useToast } from '@legarec/ui';
import { BarChart } from '@mantine/charts';
import '@mantine/charts/styles.css';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useCreditorScope } from '../../app/creditorScope';
import { api } from '../../app/api';
import { useApi, useChange } from '../../app/data';
import { useExport } from '../../app/exportFile';
import { useTabParam } from '../../app/tabs';
import { useReportPdf } from '../billing/billingPdf';
import { ReportComment } from './ReportComment';
import { CreditorReport } from './CreditorReport';
import { useCurrentUser } from '../../app/session';
import layout from '@legarec/ui/layout.module.css';
import { z } from 'zod';

const PERIODS = [
  ['month', 'Mois'],
  ['quarter', 'Trimestre'],
  ['year', 'Année'],
] as const;
/** The period in the address (`?onglet=`), as the tabs of the other pages: a reload or a shared link keeps it. */
const PERIOD_SLUGS = { month: 'mois', quarter: 'trimestre', year: 'annee' } as const;
const OUTCOME = { success: 'success', teal: 'teal', warning: 'warning', neutral: 'neutral', danger: 'danger' } as const;

export function ReportsPage() {
  const scope = useCreditorScope();
  const user = useCurrentUser();
  const change = useChange();
  const toast = useToast();
  const { data, isPending, error, refetch } = useApi(reportsData, `/reports?creditor=${scope.id}`);
  // Already read by the shell: the name of the creditor that is picked.
  const { data: shell } = useQuery({ queryKey: ['shell'], queryFn: () => api(shellData, '/shell'), enabled: false });
  const [period, setPeriod] = useTabParam(PERIOD_SLUGS, 'year');
  const current = data?.periods[period];
  const { exporting, exportFile } = useExport();
  const report = useReportPdf();
  /** The scheduled report being written: `new`, one of the list, or none. */
  const [editing, setEditing] = useState<string | null>(null);
  const bars = current?.bars.filter((item) => item.entrusted > 0) ?? [];
  const creditorName = companyName(shell?.creditors.find((item) => item.id === scope.id)?.name) || 'Créancier';
  // Whose figures: the creditor that is picked, rather than « tous créanciers » whatever the choice.
  const portfolio = data?.scope === 'PERSONAL' ? 'vos dossiers' : scope.id === 'all' ? 'tous créanciers' : creditorName;
  const thousands = (value: number) => `${Math.round(value / 100_000)} k€`;
  const toggle = async (id: string, active: boolean) => {
    await change(`/reports/scheduled/${id}`, { method: 'PUT', body: { active } });
    toast({
      message: active ? 'Rapport programmé activé.' : 'Rapport programmé désactivé.',
      undo: () => void change(`/reports/scheduled/${id}`, { method: 'PUT', body: { active: !active } }),
    });
  };
  return (
    <>
      <PageHeader
        title="Rapports"
        loading={isPending}
        description={current ? `${current.text} · ${portfolio}` : ' '}
        statsLabel="Indicateurs de la période"
        stats={(current?.kpis ?? []).map((item) => ({
          label: item.label,
          value: item.value,
          sub: item.delta,
          tone: item.tone === 'bad' ? 'danger' : 'default',
        }))}
        actions={[
          { label: 'Exporter Excel', loading: exporting, onPress: () => void exportFile(`/reports/export?creditor=${scope.id}&period=${period}`) },
          { label: 'Générer le PDF', primary: true, kbd: 'N', loading: report.pending, onPress: () => void report.fetchReport(scope.id, period) },
        ]}
      />
      <Toolbar
        label="Période et créancier"
        tabsLabel="Période"
        noSearch
        tabs={PERIODS.map(([id, label]) => ({ label, selected: id === period, pick: () => setPeriod(id) }))}
        scope={{
          name: scope.id === 'all' ? 'Tous les créanciers' : creditorName,
          onReset: scope.id === 'all' ? undefined : () => scope.setId('all'),
        }}
      />
      {error || !data ? (
        <div className={layout.card}>
          <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
        </div>
      ) : (
        <>
          <div className={layout.columns}>
            <div className={layout.wide}>
              <Carte title="Créances confiées et montants recouvrés">
                <div
                  role="img"
                  aria-label={`Confié et recouvré en milliers d’euros : ${bars.map((item) => `${item.label} ${thousands(item.entrusted)} et ${thousands(item.recovered)}`).join(', ')}`}
                >
                  <BarChart
                    h={240}
                    data={(current?.bars ?? []).map((item) => ({ label: item.label, Confié: item.entrusted / 100, Recouvré: item.recovered / 100 }))}
                    dataKey="label"
                    series={[
                      { name: 'Confié', color: 'var(--data-1)' },
                      { name: 'Recouvré', color: 'var(--marine)' },
                    ]}
                    withLegend
                    legendProps={{ verticalAlign: 'top' }}
                    gridAxis="y"
                    tickLine="none"
                    valueFormatter={(value) => `${Math.round(value / 1000)} k€`}
                    barProps={{ radius: [4, 4, 0, 0], isAnimationActive: false }}
                    textColor="var(--text-2)"
                    gridColor="var(--border)"
                  />
                </div>
                {/* The same figures as a table, which can be enlarged and read without the colours (DECISIONS.md, 04/12/2026). */}
                <details className={layout.details}>
                  <summary>Voir les données</summary>
                  <Tableau
                    caption="Créances confiées et montants recouvrés"
                    hideCaption
                    sticky={false}
                    dense
                    columns={[
                      { key: 'label', label: 'Période', value: (row: (typeof bars)[number]) => row.label },
                      { key: 'entrusted', label: 'Confié', align: 'right', value: (row) => formatCents(row.entrusted, { decimals: 'never' }) },
                      { key: 'recovered', label: 'Recouvré', align: 'right', value: (row) => formatCents(row.recovered, { decimals: 'never' }) },
                    ]}
                    rows={current?.bars ?? []}
                    rowId={(row) => row.label}
                  />
                </details>
              </Carte>
            </div>
            <aside className={layout.aside} aria-label="Issue des dossiers">
              <Carte title="Issue des dossiers clos">
                <div className={layout.stack}>
                  {data.outcomes.map((item) => (
                    <div key={item.label} className={layout.tightStack}>
                      <span className={layout.between}>
                        <span>{item.label}</span>
                        <strong className={layout.num}>{item.percent} %</strong>
                      </span>
                      <Progression value={item.percent} tone={OUTCOME[item.tone]} size="md" label={item.label} />
                    </div>
                  ))}
                  {data.promisesKept !== null && (
                    <p className={layout.body}>
                      Promesses de paiement tenues : <strong>{data.promisesKept} %</strong>
                    </p>
                  )}
                </div>
              </Carte>
            </aside>
          </div>
          <ReportComment creditor={scope.id} period={period} />
          {/* Question 313: the Director writes the report of a month to the creditor picked. */}
          {user.role === 'DIRECTOR' && scope.id !== 'all' && <CreditorReport key={scope.id} creditor={scope.id} creditorName={creditorName} />}
          <div className={layout.columns}>
            {data.team.length > 0 && (
              <div className={layout.wide}>
                <Carte title={data.scope === 'PERSONAL' ? 'Vos résultats' : 'Performance des gestionnaires'} padding="none">
                  <Tableau
                    caption="Performance des gestionnaires"
                    hideCaption
                    bordered={false}
                    // One card per manager on a phone: the amount recovered stays in sight instead of being scrolled away.
                    narrowCards
                    rows={data.team}
                    rowId={(row) => row.id}
                    columns={[
                      {
                        key: 'name',
                        label: 'Gestionnaire',
                        render: (row) => (
                          <span className={layout.inline}>
                            <Avatar title={fullName(row.name)} size={32} />
                            <strong>{fullName(row.name)}</strong>
                          </span>
                        ),
                      },
                      { key: 'cases', label: 'Dossiers', align: 'right', sortValue: (row) => row.cases, value: (row) => String(row.cases) },
                      // Unknown while the telephony is not connected: a dash, not a zero.
                      {
                        key: 'calls',
                        label: 'Appels',
                        align: 'right',
                        sortValue: (row) => row.calls ?? -1,
                        value: (row) => (row.calls === null ? '—' : String(row.calls)),
                      },
                      {
                        key: 'promises',
                        label: 'Promesses',
                        align: 'right',
                        sortValue: (row) => row.promises ?? -1,
                        value: (row) => (row.promises === null ? '—' : String(row.promises)),
                      },
                      {
                        key: 'recovered',
                        label: 'Recouvré',
                        align: 'right',
                        sortValue: (row) => row.recovered,
                        value: (row) => ({ text: formatCents(row.recovered, { decimals: 'never' }), strong: true }),
                      },
                      { key: 'rate', label: 'Taux', align: 'right', sortValue: (row) => row.rate, value: (row) => `${row.rate} %` },
                    ]}
                  />
                </Carte>
              </div>
            )}
            {data.scheduledRecipients && (
              <aside className={layout.aside} aria-label="Rapports programmés">
                <Carte
                  title="Rapports programmés"
                  padding="none"
                  actionLabel={editing === null ? '+ Ajouter' : undefined}
                  actionVariant="secondary"
                  onAction={() => setEditing('new')}
                >
                  {editing === 'new' && <ScheduledForm recipients={data.scheduledRecipients} onDone={() => setEditing(null)} />}
                  {data.scheduled.length === 0 && editing !== 'new' && (
                    <p className={layout.hint} style={{ padding: 'var(--sp-3) var(--sp-4)', margin: 0 }}>
                      Aucun rapport programmé. Un rapport part par e-mail aux collaborateurs choisis, avec ses chiffres en CSV.
                    </p>
                  )}
                  <ul className={layout.list}>
                    {data.scheduled.map((item) =>
                      editing === item.id && item.frequency && item.recipients ? (
                        <li key={item.id}>
                          <ScheduledForm recipients={data.scheduledRecipients ?? []} item={item} onDone={() => setEditing(null)} />
                        </li>
                      ) : (
                        <li key={item.id}>
                          <span className={`${layout.text} ${layout.grow}`}>
                            <strong className={layout.strong}>{item.title}</strong>
                            <span className={layout.hint}>{item.meta}</span>
                          </span>
                          {item.frequency && editing === null && (
                            <Bouton
                              size="sm"
                              variant="ghost"
                              label="Modifier"
                              ariaLabel={`Modifier le rapport ${item.title}`}
                              onPress={() => setEditing(item.id)}
                            />
                          )}
                          <Interrupteur label={`Activer le rapport ${item.title}`} checked={item.active} onToggle={(next) => void toggle(item.id, next)} />
                        </li>
                      ),
                    )}
                  </ul>
                </Carte>
              </aside>
            )}
          </div>
        </>
      )}
    </>
  );
}

type Scheduled = z.infer<typeof reportsData>['scheduled'][number];
type Recipient = NonNullable<z.infer<typeof reportsData>['scheduledRecipients']>[number];

/**
 * A scheduled report, new or changed: a title, when it leaves, and the members of the team it goes to. Each receives the
 * figures their own rights read, with the CSV of the screen. Confirmed with its summary, as every sending.
 */
function ScheduledForm({ recipients, item, onDone }: { recipients: Recipient[]; item?: Scheduled; onDone: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [title, setTitle] = useState(item?.title ?? '');
  const [frequency, setFrequency] = useState<z.infer<typeof reportFrequency>>(item?.frequency ?? 'WEEKLY');
  const [chosen, setChosen] = useState<string[]>(item?.recipients ?? []);
  const valid = title.trim().length > 0 && chosen.length > 0;
  const names = recipients.filter((person) => chosen.includes(person.id)).map((person) => fullName(person.name));
  const submit = () =>
    confirm({
      title: item ? 'Enregistrer ce rapport programmé ?' : 'Programmer ce rapport ?',
      body: 'Il part par e-mail à chaque destinataire, avec les chiffres que ses droits lui donnent à voir et leur détail en CSV.',
      confirmLabel: item ? 'Enregistrer' : 'Programmer',
      details: [
        { k: 'Rapport', v: title.trim() },
        { k: 'Envoi', v: REPORT_FREQUENCY_LABELS[frequency] },
        { k: 'Destinataires', v: names.join(', ') },
      ],
      onConfirm: async () => {
        const body = { title: title.trim(), frequency, recipients: chosen };
        if (item) await change(`/reports/scheduled/${item.id}/settings`, { method: 'PUT', body });
        else await change('/reports/scheduled', { body, schema: z.object({ id: z.string() }) });
        toast({ message: item ? 'Rapport programmé enregistré.' : 'Rapport programmé.' });
        onDone();
      },
    });
  return (
    <div className={layout.stack} style={{ padding: 'var(--sp-3) var(--sp-4)', borderBottom: '1px solid var(--border)' }}>
      <Champ label="Nom du rapport" required value={title} maxLength={SCHEDULED_TITLE_MAX} onChange={setTitle} />
      <Champ
        label="Envoi"
        type="select"
        value={frequency}
        options={reportFrequency.options.map((value) => ({ value, label: REPORT_FREQUENCY_LABELS[value] }))}
        onChange={(value) => setFrequency(reportFrequency.parse(value))}
      />
      <fieldset className={layout.tightStack} style={{ border: 0, margin: 0, padding: 0 }}>
        <legend className={layout.strong}>Destinataires</legend>
        <span className={layout.hint}>Collaborateurs du cabinet seulement.</span>
        {recipients.map((person) => (
          <Case
            key={person.id}
            label={fullName(person.name)}
            description={person.role}
            checked={chosen.includes(person.id)}
            onToggle={(next) => setChosen((list) => (next ? [...list, person.id] : list.filter((id) => id !== person.id)))}
          />
        ))}
      </fieldset>
      <div className={layout.end}>
        <Bouton variant="secondary" label="Annuler" onPress={onDone} />
        <Bouton label={item ? 'Enregistrer' : 'Programmer'} disabled={!valid} onPress={submit} />
      </div>
    </div>
  );
}
