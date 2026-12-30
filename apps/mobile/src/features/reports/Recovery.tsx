import { companyName, reportsData, reportTemplatesData, shellData, statementPdfAsked, writesCreditorReports } from '@legarec/contracts';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { euros } from '../../lib/cases';
import { useApi } from '../../lib/data';
import { useUser } from '../../lib/session';
import { useExport } from '../../lib/useExport';
import { usePreparedPdf } from '../../lib/usePreparedPdf';
import { Bars } from '../../ui/charts';
import type { Color } from '../../ui/colors';
import { Select } from '../../ui/forms';
import { Button, Card, Chips, Failure, Loading, Stats, Txt } from '../../ui/kit';
import { Page } from '../Page';
import { CreditorReport } from './CreditorReport';
import { keyFigures, openingPeriod, PERIODS, rateText, teamFigures, type Period, type Reports } from './figures';
import { ReportComment } from './ReportComment';
import { ReportTemplates } from './ReportTemplates';
import { ScheduledReports } from './ScheduledReports';
import { TeamPerformance } from './TeamPerformance';

/** Won, won in part, in progress, returned, lost: the colours of the web portal. */
const OUTCOME: Record<Reports['outcomes'][number]['tone'], Color> = {
  success: 'success-fg',
  teal: 'teal-fg',
  warning: 'warning-fg',
  neutral: 'text-3',
  danger: 'danger-fg',
};
const AMOUNTS = [
  { name: 'Confié', color: 'border-strong' as const },
  { name: 'Recouvré', color: 'marine' as const },
];
const STANDARD = { value: 'standard', label: 'Rapport standard' };
/** What is picked stays while the sections change; `period`: null as long as nobody has picked one. */
export interface ReportChoice {
  creditor: string;
  period: Period | null;
  template: string;
}
export const NO_CHOICE: ReportChoice = { creditor: 'all', period: null, template: STANDARD.value };

/** « Recouvrement » and « Performances » read the same answer: the same period, creditor, template and actions. */
export function Recovery(props: {
  sections?: ReactNode;
  performance: boolean;
  onTeam: () => void;
  chosen: ReportChoice;
  onChoose: (choice: ReportChoice) => void;
}) {
  const { sections, performance, onTeam, chosen, onChoose } = props;
  const { creditor, template: templateId } = chosen;
  const user = useUser();
  const shell = useApi(shellData, '/shell');
  const { data, error, isRefetching, refetch } = useApi(reportsData, `/reports?creditor=${encodeURIComponent(creditor)}`);
  const templates = useApi(reportTemplatesData, '/report-templates').data;
  const { exporting, exportFile } = useExport();
  const pdf = usePreparedPdf();
  const period = chosen.period ?? openingPeriod(data);
  const setPeriod = (value: Period) => onChoose({ ...chosen, period: value });
  const current = data?.periods[period];
  const template = templates?.templates.find((item) => item.id === templateId);
  const creditorName = companyName(shell.data?.creditors.find((item) => item.id === creditor)?.name) || 'Créancier';
  const portfolio = data?.scope === 'PERSONAL' ? 'vos dossiers' : creditor === 'all' ? 'tous créanciers' : creditorName;
  const pickTemplate = (value: string) => {
    // A template brings its default period; the tabs still change it.
    const found = templates?.templates.find((item) => item.id === value);
    onChoose({ ...chosen, template: value, period: found?.period ?? chosen.period });
  };
  return (
    <Page
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      head={
        <View style={{ gap: 8 }}>
          {sections}
          <Chips label="Période" value={period} choices={PERIODS} onChange={setPeriod} />
        </View>
      }
    >
      <Select
        label="Créancier"
        value={creditor}
        options={[
          { value: 'all', label: 'Tous les créanciers' },
          ...(shell.data?.creditors ?? []).map((item) => ({ value: item.id, label: companyName(item.name) })),
        ]}
        onChange={(value) => onChoose({ ...chosen, creditor: value })}
      />
      {!data || !current ? (
        error ? (
          <Failure error={error} onRetry={() => void refetch()} />
        ) : (
          <Loading />
        )
      ) : (
        <>
          <Txt color="text-2">{`${current.text} · ${portfolio}`}</Txt>
          <Stats items={performance ? teamFigures(data, period) : keyFigures(data, period)} />
          {performance ? (
            <TeamPerformance data={data} period={period} onTeam={onTeam} />
          ) : (
            <>
              <Card title="Créances confiées et montants recouvrés">
                <Bars
                  series={AMOUNTS}
                  rows={current.bars.map((bar) => ({
                    label: bar.label,
                    values: [bar.entrusted, bar.recovered],
                    texts: [euros(bar.entrusted), euros(bar.recovered)],
                    sub: `Taux ${rateText(bar.recovered, bar.entrusted)}`,
                  }))}
                />
              </Card>
              <Outcomes data={data} />
              {data.scope === 'PERSONAL' && <TeamPerformance data={data} period={period} onTeam={onTeam} />}
            </>
          )}
          <Card title="PDF et export Excel">
            <Select
              label="Modèle"
              value={template?.id ?? STANDARD.value}
              options={[STANDARD, ...(templates?.templates ?? []).map((item) => ({ value: item.id, label: item.name }))]}
              onChange={pickTemplate}
            />
            <Button
              icon="file"
              label="Générer"
              busy={pdf.pending === 'report'}
              onPress={() =>
                void pdf.prepare(
                  'Rapport d’activité',
                  'report',
                  statementPdfAsked,
                  '/reports/pdf',
                  { creditor, period, ...(template ? { template: template.id } : {}) },
                  (id) => `/reports/pdfs/${id}/file`,
                )
              }
            />
            <Button
              look="secondary"
              icon="download"
              label="Exporter"
              busy={exporting}
              onPress={() =>
                void exportFile(`/reports/export?${new URLSearchParams({ creditor, period, ...(template ? { template: template.id } : {}) }).toString()}`)
              }
            />
          </Card>
          {!performance && (
            <>
              <ReportComment creditor={creditor} period={period} />
              {writesCreditorReports(user) && creditor !== 'all' && <CreditorReport key={creditor} creditor={creditor} creditorName={creditorName} />}
              {templates && <ReportTemplates templates={templates.templates} ai={templates.ai} />}
              {data.scheduledRecipients && (
                <ScheduledReports items={data.scheduled} recipients={data.scheduledRecipients} templates={templates?.templates ?? []} />
              )}
            </>
          )}
        </>
      )}
    </Page>
  );
}

const Outcomes = ({ data }: { data: Reports }) => (
  <Card title="Issue des dossiers clos">
    {data.outcomes.some((item) => item.percent > 0) ? (
      data.outcomes.map((item) => (
        <Bars
          key={item.label}
          max={100}
          series={[{ name: item.label, color: OUTCOME[item.tone] }]}
          rows={[{ label: item.label, values: [item.percent], texts: [`${item.percent.toLocaleString('fr-FR')}\u00a0%`] }]}
        />
      ))
    ) : (
      <Txt color="text-2">Aucun dossier clos sur ce périmètre.</Txt>
    )}
    {data.promisesKept !== null && <Txt>{`Promesses de paiement tenues (30 derniers jours) : ${data.promisesKept} %`}</Txt>}
  </Card>
);
