import { exampleConfig, type FirmConfig } from '../config';
import {
  AppEmail,
  Block,
  Button,
  DataTable,
  DetailsTable,
  Eyebrow,
  greeting,
  H1,
  has,
  P,
  Small,
  Spacer,
  SupportContactLine,
  TeamSignature,
} from '../components';
import { colors } from '../theme';

/** Rapport d'import. Destinataire : créancier. */
export interface ImportReportProps {
  config: FirmConfig;
  recipient?: { first_name?: string | null } | null;
  creditor?: { name?: string | null } | null;
  import: {
    file_name: string;
    date?: string | null;
    total_rows: number | string;
    created: number | string;
    updated: number | string;
    rejected: number | string;
    /** Vrai si des lignes ont été rejetées. */
    has_errors: boolean;
    /** Premières lignes rejetées. */
    errors?: { line: number | string; message: string }[] | null;
    /** Nombre de lignes rejetées non listées. */
    errors_more?: number | string | null;
  };
  report_url: string;
}

export const subject = (p: ImportReportProps) => `Rapport d'import : ${p.import.file_name}`;

export default function ImportReport(props: ImportReportProps) {
  const { config, recipient, creditor, import: report, report_url } = props;
  const accent = report.has_errors ? colors.orange : colors.green;
  return (
    <AppEmail
      config={config}
      subject={subject(props)}
      preview={`Import de ${report.file_name} : ${report.created} créé(s), ${report.updated} mis à jour, ${report.rejected} rejeté(s).`}
      barColor={accent}
    >
      <Block top={28} bottom={8}>
        <H1 color={accent}>{report.has_errors ? 'Import terminé avec des anomalies' : 'Import terminé'}</H1>
        <P>{greeting(recipient?.first_name)}</P>
        <P>
          L'import du fichier <strong>{report.file_name}</strong>
          {has(report.date) ? ` du ${report.date}` : null}
          {has(creditor?.name) ? ` pour ${creditor.name}` : null} est terminé.
        </P>
        {/* Les compteurs s'affichent toujours, même à 0. */}
        <DetailsTable
          mb={8}
          rows={[
            { label: 'Lignes traitées', value: report.total_rows },
            { label: 'Dossiers créés', value: report.created },
            { label: 'Dossiers mis à jour', value: report.updated },
            { label: 'Lignes rejetées', value: report.rejected },
          ]}
        />
        {has(report.errors) ? (
          <>
            <Eyebrow>LIGNES REJETÉES</Eyebrow>
            <DataTable
              columns={[{ label: 'LIGNE' }, { label: 'MOTIF' }]}
              rows={report.errors.map((error) => [error.line, error.message])}
            />
            {has(report.errors_more) ? (
              <Small mb={0}>
                Et {report.errors_more} autre(s) ligne(s) rejetée(s), détaillée(s) dans le rapport complet.
              </Small>
            ) : null}
            <Spacer />
          </>
        ) : null}
        {report.has_errors ? (
          <P>Les lignes rejetées n'ont pas été importées : corrigez-les puis importez-les de nouveau.</P>
        ) : null}
        <Button href={report_url}>Voir le rapport</Button>
      </Block>
      <Block top={24} bottom={36}>
        <SupportContactLine config={config} />
        <TeamSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}

ImportReport.PreviewProps = {
  config: exampleConfig,
  recipient: { first_name: 'Claire' },
  creditor: { name: 'OMNES EDUCATION' },
  import: {
    file_name: 'factures_novembre.csv',
    date: '24/11/2026',
    total_rows: 119,
    created: 105,
    updated: 7,
    rejected: 7,
    has_errors: true,
    errors: [
      { line: 14, message: 'SIRET absent' },
      { line: 52, message: 'Montant illisible : 1.234,5O' },
      { line: 87, message: "Date d'échéance antérieure à l'émission" },
    ],
    errors_more: 4,
  },
  report_url: 'https://app.exemple.fr/imports/42',
} satisfies ImportReportProps;
