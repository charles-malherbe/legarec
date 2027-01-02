import {
  companyName,
  formatCents,
  fullName,
  kpiChangeText,
  REPORT_FREQUENCY_LABELS,
  reportFrequency,
  reportsData,
  reportTemplatesData,
  SCHEDULED_TITLE_MAX,
  shellData,
  writesCreditorReports,
} from '@legarec/contracts';
import {
  ListeElements,
  ElementListe,
  Bouton,
  Carte,
  Case,
  Champ,
  EtatListe,
  HistogrammeGroupe,
  Interrupteur,
  Onglets,
  Repartition,
  Tableau,
  useConfirm,
  useToast,
  Depliant,
} from '@legarec/ui';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useCreditorScope } from '../../app/creditorScope';
import { api } from '../../app/api';
import { useApi, useChange } from '../../app/data';
import { useExport } from '../../app/exportFile';
import { useTabParam } from '../../app/tabs';
import { useReportPdf } from '../billing/billingPdf';
import { ReportComment } from './ReportComment';
import { ReportsFrame } from './ReportsFrame';
import { ReportTemplates } from './ReportTemplates';
import { CreditorReport } from './CreditorReport';
import { TEAM_FIGURES, TeamPerformance, teamFigures } from './TeamPerformance';
import { TeamPage } from '../team/TeamPage';
import { MembersCard } from '../team/MembersCard';
import { useCurrentUser } from '../../app/session';
import layout from '@legarec/ui/layout.module.css';
import { z } from 'zod';

const PERIODS = [
  ['month', 'Mois'],
  ['quarter', 'Trimestre'],
  ['year', 'Année'],
] as const;
/** The period in the address (`?periode=`, since `?onglet=` names the section): a reload or a shared link keeps it. */
const PERIOD_SLUGS = { month: 'mois', quarter: 'trimestre', year: 'annee' } as const;
/** Below this many months with an amount, the year looks empty. */
const FILLED_MONTHS = 3;
/**
 * The period « Rapports » opens on when the address names none: the year, or the month under way, week by week, while the
 * year has too little to show (22/12/2026). A period that was picked is always kept.
 */
function openingPeriod(data?: z.infer<typeof reportsData>): keyof typeof PERIOD_SLUGS {
  if (!data) return 'year';
  const filled = (period: keyof typeof PERIOD_SLUGS) => data.periods[period].bars.filter((bar) => bar.entrusted > 0 || bar.recovered > 0).length;
  if (filled('year') >= FILLED_MONTHS) return 'year';
  return filled('month') > 0 ? 'month' : 'year';
}
/** The colour of each issue in the ring, as their bars had: won, won in part, in progress, returned, lost. */
const OUTCOME = {
  success: 'var(--success)',
  teal: 'var(--teal)',
  warning: 'var(--warning)',
  neutral: 'var(--text-3)',
  danger: 'var(--danger)',
} as const;
/** Entrusted then recovered, as the mock-up and the PDF draw them: the pale bar, then the dark one. */
const AMOUNTS = [
  { name: 'Confié', color: 'var(--data-1)' },
  { name: 'Recouvré', color: 'var(--marine)' },
];
/** An amount under its bar: in thousands from 10 000 € (« 182 k€ »), whole below (« 1 250 € », never « 1 k€ »). */
const short = (cents: number) =>
  Math.abs(cents) >= 1_000_000 ? `${Math.round(cents / 100_000).toLocaleString('fr-FR')}\u00a0k€` : formatCents(cents, { decimals: 'never' });

/** The two sections of « Rapports » (13/12/2026: the page « Équipe » merged into it; « Statistiques » from 14 to 17/12/2026), in `?onglet=`. */
const SECTION_SLUGS = { recovery: 'recouvrement', performance: 'performances', team: 'equipe', members: 'collaborateurs' } as const;
/** 17/12/2026: the accounts leave « Activité de l’équipe » (« Performance » until 20/12/2026) for a section of their own, « Collaborateurs ». */
const SECTIONS = [
  ['recovery', 'Recouvrement'],
  // 20/12/2026: the results of the managers leave « Recouvrement » for a section of their own.
  ['performance', 'Performances'],
  ['team', 'Activité de l’équipe'],
  ['members', 'Collaborateurs'],
] as const;

/**
 * « Rapports », merged with « Équipe » at the user's request (13/12/2026): « Recouvrement » (the figures of the portfolio,
 * the comment, the report to a creditor, the scheduled reports) and « Équipe » (the activity of the managers, the calls,
 * the accounts). Each role keeps what it read before: the Gestionnaire, no team; the Developer, who reads no report,
 * keeps his own entry « Équipe » (`/equipe`, the accounts only). The API checks each answer again.
 */
export function ReportsPage() {
  const user = useCurrentUser();
  const [asked, setSection] = useTabParam(SECTION_SLUGS, 'recovery');
  const team = user.role !== 'CLAIMS_OFFICER';
  const section = team ? asked : 'recovery';
  const sections = team ? (
    <Onglets
      variant="underline"
      label="Sections des rapports"
      items={SECTIONS.map(([id, label]) => ({ label, selected: id === section, pick: () => setSection(id) }))}
    />
  ) : undefined;
  if (section === 'members') return <MembersSection sections={sections} />;
  return section === 'team' ? <TeamPage sections={sections} /> : <RecoveryReports sections={sections} performance={section === 'performance'} />;
}

/** « Collaborateurs » (17/12/2026): the accounts of the team and of the creditors, as « Activité de l’équipe » showed them under the calls. */
function MembersSection({ sections }: { sections?: ReactNode }) {
  return (
    <MembersCard>
      {({ content, ...frame }) => (
        <ReportsFrame description="Comptes des collaborateurs et des créanciers, postes 3CX" sections={sections} {...frame}>
          {content}
        </ReportsFrame>
      )}
    </MembersCard>
  );
}

/**
 * « Recouvrement », and « Performances » (20/12/2026), which reads the same answer: the same actions, period and creditor,
 * then the managers alone. A Gestionnaire, who has no section, keeps « Vos résultats » under the figures of the portfolio.
 */
function RecoveryReports({ sections, performance }: { sections?: ReactNode; performance: boolean }) {
  const scope = useCreditorScope();
  const user = useCurrentUser();
  const change = useChange();
  const toast = useToast();
  const { data, isPending, error, refetch } = useApi(reportsData, `/reports?creditor=${scope.id}`);
  // Already read by the shell: the name of the creditor that is picked.
  const { data: shell } = useQuery({ queryKey: ['shell'], queryFn: () => api(shellData, '/shell'), enabled: false });
  const [period, setPeriod] = useTabParam(PERIOD_SLUGS, openingPeriod(data), 'periode');
  const current = data?.periods[period];
  const { exporting, exportFile } = useExport();
  const report = useReportPdf();
  // Templates of the firm (17/12/2026): « Rapport standard », or one of them for the PDF and the Excel export.
  const { data: templates } = useApi(reportTemplatesData, '/report-templates');
  const [templateId, setTemplateId] = useState('standard');
  const chosen = templates?.templates.find((item) => item.id === templateId) ?? null;
  const withTemplate = chosen ? `&template=${chosen.id}` : '';
  /** The scheduled report being written: `new`, one of the list, or none. */
  const [editing, setEditing] = useState<string | null>(null);
  const bars = current?.bars ?? [];
  const creditorName = companyName(shell?.creditors.find((item) => item.id === scope.id)?.name) || 'Créancier';
  // Whose figures: the creditor that is picked, rather than « tous créanciers » whatever the choice.
  const portfolio = data?.scope === 'PERSONAL' ? 'vos dossiers' : scope.id === 'all' ? 'tous créanciers' : creditorName;
  const toggle = async (id: string, active: boolean) => {
    await change(`/reports/scheduled/${id}`, { method: 'PUT', body: { active } });
    toast({
      message: active ? 'Rapport programmé activé.' : 'Rapport programmé désactivé.',
      undo: () => void change(`/reports/scheduled/${id}`, { method: 'PUT', body: { active: !active } }),
    });
  };
  return (
    <ReportsFrame
      description={current ? `${current.text} · ${portfolio}` : ' '}
      sections={sections}
      figures={{
        label: performance ? 'Indicateurs de l’équipe' : 'Indicateurs de la période',
        loading: isPending,
        stats: performance
          ? data
            ? teamFigures(data, period)
            : TEAM_FIGURES.map((label) => ({ label, value: '' }))
          : (current?.kpis ?? []).map((item) => ({
              label: item.label,
              value: item.value,
              sub: item.delta,
              tone: item.tone === 'bad' ? 'danger' : 'default',
              // Against the previous period at the same day (22/12/2026): coloured for what the firm collects, never for what it is entrusted.
              trend: item.change && {
                text: kpiChangeText(item.change),
                tone: item.label === 'Nouvelles créances confiées' || item.change.percent === 0 ? 'default' : item.change.percent > 0 ? 'success' : 'danger',
              },
            })),
      }}
      actions={[
        {
          label: 'Exporter',
          icon: 'download',
          iconOnly: true,
          loading: exporting,
          onPress: () => void exportFile(`/reports/export?creditor=${scope.id}&period=${period}${withTemplate}`),
        },
        {
          label: 'Générer',
          primary: true,
          kbd: 'N',
          loading: report.pending,
          onPress: () => void report.fetchReport(scope.id, period, chosen?.id),
        },
      ]}
      toolbar={{
        label: 'Période et créancier',
        tabsLabel: 'Période',
        noSearch: true,
        tabs: PERIODS.map(([id, label]) => ({ label, selected: id === period, pick: () => setPeriod(id) })),
        filters: [
          {
            label: 'Modèle',
            value: chosen?.id ?? 'standard',
            options: [{ value: 'standard', label: 'Rapport standard' }, ...(templates?.templates ?? []).map((item) => ({ value: item.id, label: item.name }))],
            // A template brings its default period; the tabs still change it.
            onChange: (value) => {
              setTemplateId(value);
              const picked = templates?.templates.find((item) => item.id === value);
              if (picked) setPeriod(picked.period);
            },
          },
        ],
        scope: {
          name: scope.id === 'all' ? 'Tous les créanciers' : creditorName,
          onReset: scope.id === 'all' ? undefined : () => scope.setId('all'),
        },
      }}
    >
      {error || !data ? (
        <Carte padding="none">
          <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
        </Carte>
      ) : performance ? (
        <TeamPerformance data={data} period={period} description={current?.text ?? ''} />
      ) : (
        <>
          <div className={`${layout.columns} ${layout.even}`}>
            <div className={layout.wide}>
              <Carte title="Créances confiées et montants recouvrés" fill>
                {/* Each amount written under its bar (13/12/2026); a line a period when the columns lack room for them. */}
                <HistogrammeGroupe
                  label="Créances confiées et montants recouvrés"
                  series={AMOUNTS}
                  data={bars.map((item) => ({ label: item.label, values: [item.entrusted, item.recovered] }))}
                  valueFormatter={short}
                  // The main chart of the page: as tall as the ring and its legend beside it.
                  height={17}
                />
                {/* The same figures as a table, which can be enlarged and read without the colours (DECISIONS.md, 04/12/2026). */}
                <Depliant className={layout.details} title="Voir les données">
                  <Tableau
                    caption="Créances confiées et montants recouvrés"
                    hideCaption
                    sticky={false}
                    dense
                    columns={[
                      { key: 'label', label: 'Période', value: (row: (typeof bars)[number]) => row.label },
                      { key: 'entrusted', label: 'Confié', align: 'right', value: (row) => formatCents(row.entrusted, { decimals: 'never' }) },
                      { key: 'recovered', label: 'Recouvré', align: 'right', value: (row) => formatCents(row.recovered, { decimals: 'never' }) },
                      {
                        key: 'rate',
                        label: 'Taux',
                        align: 'right',
                        value: (row) => (row.entrusted > 0 ? `${Math.round((row.recovered / row.entrusted) * 100).toLocaleString('fr-FR')} %` : '—'),
                      },
                    ]}
                    rows={bars}
                    rowId={(row) => row.label}
                  />
                </Depliant>
              </Carte>
            </div>
            <aside className={layout.aside} aria-label="Issue des dossiers">
              <Carte title="Issue des dossiers clos" fill>
                <div className={layout.stack}>
                  {/* Shares of the closed cases (13/12/2026): a ring, each share written in its legend. */}
                  {data.outcomes.some((item) => item.percent > 0) ? (
                    <Repartition
                      label="Issue des dossiers clos"
                      data={data.outcomes.map((item) => ({ name: item.label, value: item.percent, color: OUTCOME[item.tone] }))}
                      valueFormatter={(value) => `${value.toLocaleString('fr-FR')}\u00a0%`}
                    />
                  ) : (
                    <p className={layout.body}>Aucun dossier clos sur ce périmètre.</p>
                  )}
                  {data.promisesKept !== null && (
                    <p className={layout.body}>
                      Promesses de paiement tenues (30 derniers jours) : <strong>{data.promisesKept} %</strong>
                    </p>
                  )}
                </div>
              </Carte>
            </aside>
          </div>
          {/* The results of the officer alone; those of the team have their section. */}
          {data.scope === 'PERSONAL' && <TeamPerformance data={data} period={period} description={current?.text ?? ''} />}
          <ReportComment creditor={scope.id} period={period} />
          {/* Question 313: the Director writes the report of a month to the creditor picked. */}
          {writesCreditorReports(user) && scope.id !== 'all' && <CreditorReport key={scope.id} creditor={scope.id} creditorName={creditorName} />}
          <div className={`${layout.columns} ${layout.even}`}>
            {templates && (
              <div className={layout.half}>
                <ReportTemplates templates={templates.templates} ai={templates.ai} />
              </div>
            )}
            {data.scheduledRecipients && (
              <aside className={layout.half} aria-label="Rapports programmés">
                <Carte
                  title="Rapports programmés"
                  description="Envoyés par e-mail aux collaborateurs choisis."
                  padding="none"
                  fill
                  actionLabel={editing === null ? 'Ajouter' : undefined}
                  actionVariant="secondary"
                  onAction={() => setEditing('new')}
                >
                  {editing === 'new' && (
                    <ScheduledForm recipients={data.scheduledRecipients} templates={templates?.templates ?? []} onDone={() => setEditing(null)} />
                  )}
                  {data.scheduled.length === 0 && editing !== 'new' && (
                    <p className={layout.text} style={{ padding: 'var(--sp-3) var(--sp-4)', margin: 0 }}>
                      <span className={layout.strong}>Aucun rapport programmé</span>
                      <span className={layout.hint}>Un rapport part par e-mail aux collaborateurs choisis, avec ses chiffres en CSV.</span>
                    </p>
                  )}
                  <ListeElements>
                    {data.scheduled.map((item) =>
                      editing === item.id && item.frequency && item.recipients ? (
                        <ElementListe key={item.id} title={item.title}>
                          <ScheduledForm
                            recipients={data.scheduledRecipients ?? []}
                            templates={templates?.templates ?? []}
                            item={item}
                            onDone={() => setEditing(null)}
                          />
                        </ElementListe>
                      ) : (
                        <ElementListe
                          key={item.id}
                          title={item.title}
                          description={item.meta}
                          actions={
                            <>
                              {item.frequency && editing === null && (
                                <Bouton
                                  size="sm"
                                  variant="ghost"
                                  icon="edit"
                                  iconOnly
                                  label="Modifier"
                                  ariaLabel={`Modifier le rapport ${item.title}`}
                                  onPress={() => setEditing(item.id)}
                                />
                              )}
                              <Interrupteur label={`Activer le rapport ${item.title}`} checked={item.active} onToggle={(next) => void toggle(item.id, next)} />
                            </>
                          }
                        />
                      ),
                    )}
                  </ListeElements>
                </Carte>
              </aside>
            )}
          </div>
        </>
      )}
    </ReportsFrame>
  );
}

type Scheduled = z.infer<typeof reportsData>['scheduled'][number];
type Recipient = NonNullable<z.infer<typeof reportsData>['scheduledRecipients']>[number];

/**
 * A scheduled report, new or changed: a title, when it leaves, and the members of the team it goes to. Each receives the
 * figures their own rights read, with the CSV of the screen. Confirmed with its summary, as every sending.
 */
function ScheduledForm({
  recipients,
  templates,
  item,
  onDone,
}: {
  recipients: Recipient[];
  templates: { id: string; name: string }[];
  item?: Scheduled;
  onDone: () => void;
}) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [title, setTitle] = useState(item?.title ?? '');
  const [frequency, setFrequency] = useState<z.infer<typeof reportFrequency>>(item?.frequency ?? 'WEEKLY');
  const [chosen, setChosen] = useState<string[]>(item?.recipients ?? []);
  // « Rapport standard », or a template of the firm (17/12/2026).
  const [template, setTemplate] = useState<string>(item?.template ?? 'standard');
  const templateName = templates.find((entry) => entry.id === template)?.name ?? 'Rapport standard';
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
        { k: 'Modèle', v: templateName },
        { k: 'Destinataires', v: names.join(', ') },
      ],
      onConfirm: async () => {
        const body = { title: title.trim(), frequency, recipients: chosen, template: template === 'standard' ? null : template };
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
      <Champ
        label="Modèle"
        type="select"
        value={template}
        options={[{ value: 'standard', label: 'Rapport standard' }, ...templates.map((entry) => ({ value: entry.id, label: entry.name }))]}
        onChange={setTemplate}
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
