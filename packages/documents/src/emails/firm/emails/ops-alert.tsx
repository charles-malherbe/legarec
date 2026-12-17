import { exampleConfig, type FirmConfig } from '../config';
import {
  AppEmail,
  Badge,
  Block,
  Button,
  CenteredLink,
  CodeBox,
  DataTable,
  DetailsTable,
  Eyebrow,
  H1,
  has,
  OpsSignature,
  P,
  Spacer,
} from '../components';
import { colors } from '../theme';

/** Alerte d'exploitation. Destinataire : équipe technique. */
export interface OpsAlertProps {
  config: FirmConfig;
  alert: {
    /** Niveau affiché (ex. CRITIQUE). */
    severity_label: string;
    /** Rouge si vrai, orange sinon. */
    is_critical: boolean;
    title: string;
    service: string;
    environment?: string | null;
    started_at: string;
    resolved_at?: string | null;
    description: string;
    metrics?: { label: string; value: string | number }[] | null;
    /** Détails techniques, affichés en chasse fixe avec leurs retours à la ligne. */
    details?: string | null;
    dashboard_url?: string | null;
    runbook_url?: string | null;
  };
}

export const subject = (p: OpsAlertProps) =>
  `[${p.alert.severity_label}] ${p.alert.title}${has(p.alert.environment) ? ` (${p.alert.environment})` : ''}`;

export default function OpsAlert(props: OpsAlertProps) {
  const { config, alert } = props;
  const accent = alert.is_critical ? colors.red : colors.orange;
  return (
    <AppEmail
      config={config}
      subject={subject(props)}
      preview={`${alert.severity_label} : ${alert.title} (${alert.service}).`}
      barColor={accent}
    >
      <Block top={28} bottom={8}>
        <Badge color={accent}>{alert.severity_label}</Badge>
        <H1 color={accent}>{alert.title}</H1>
        <DetailsTable
          rows={[
            { label: 'Service', value: alert.service },
            { label: 'Environnement', value: alert.environment, show: has(alert.environment) },
            { label: 'Début', value: alert.started_at },
            { label: 'Résolution', value: alert.resolved_at, show: has(alert.resolved_at) },
          ]}
        />
        <P>{alert.description}</P>
        {has(alert.metrics) ? (
          <>
            <Eyebrow mt={8}>MESURES</Eyebrow>
            <DataTable
              columns={[{ label: 'INDICATEUR' }, { label: 'VALEUR', align: 'right' }]}
              rows={alert.metrics.map((metric) => [metric.label, metric.value])}
            />
            <Spacer />
          </>
        ) : null}
        {has(alert.details) ? (
          <>
            <Eyebrow mt={8}>DÉTAILS</Eyebrow>
            <CodeBox>{alert.details}</CodeBox>
            <Spacer />
          </>
        ) : null}
        {has(alert.dashboard_url) ? (
          <>
            <Button href={alert.dashboard_url}>Ouvrir le tableau de bord</Button>
            <Spacer />
          </>
        ) : null}
        {has(alert.runbook_url) ? <CenteredLink href={alert.runbook_url}>Consulter la procédure d'intervention</CenteredLink> : null}
      </Block>
      <Block top={24} bottom={36}>
        <OpsSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}

OpsAlert.PreviewProps = {
  config: exampleConfig,
  alert: {
    severity_label: 'CRITIQUE',
    is_critical: true,
    title: "Échec d'envoi des e-mails de relance",
    service: 'Envoi des e-mails',
    environment: 'Production',
    started_at: '24/11/2026 à 15:02',
    description: "Le prestataire d'envoi renvoie des erreurs : 37 relances sont en attente.",
    metrics: [
      { label: "Taux d'échec", value: '100 %' },
      { label: 'Messages en attente', value: '37' },
    ],
    details: 'POST /emails 403\n{"message": "The domain is not verified"}',
    dashboard_url: 'https://supervision.exemple.fr/emails',
    runbook_url: 'https://docs.exemple.fr/runbooks/envoi-emails',
  },
} satisfies OpsAlertProps;
