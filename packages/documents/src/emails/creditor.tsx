import { Text } from '@react-email/components';
import {
  creditorRequestContactEmail,
  creditorRequestEmail,
  emailSchemas,
  reportNoticeEmail,
  type AutomaticEmailData,
  type CreditorRequestContactEmailData,
  type CreditorRequestEmailData,
  type ReportNoticeEmailData,
} from '@legarec/contracts';
import {
  A,
  Badge,
  Block,
  Button,
  Callout,
  COLORS,
  Facts,
  FallbackLink,
  font,
  Grid,
  Hello,
  Label,
  MailLink,
  margin,
  Note,
  P,
  padding,
  Panel,
  QuietLink,
  shown,
  Spacer,
  Table,
  TeamClosing,
  Title,
  TONES,
} from './blocks';
import { defineEmail, type EmailProps } from './define';
import { Layout } from './Layout';

/** The e-mails to a creditor: its space, its cases, its imports, its remittances. */

const { navy, green, orange } = TONES;

function CreditorInvitation({ data, config, subject }: EmailProps<AutomaticEmailData<'creditor-invitation'>>) {
  return (
    <Layout config={config} subject={subject} accent={navy.main} preheader={`${data.inviter.name} vous invite à suivre les dossiers de ${data.creditor.name}.`}>
      <Block top="28px" bottom="8px">
        <Title>Invitation à rejoindre l&apos;espace créancier</Title>
        <Hello name={data.recipient?.first_name} />
        <P>
          {data.inviter.name} vous invite à accéder à l&apos;espace créancier de {config.firm_name} pour suivre les dossiers de{' '}
          <strong>{data.creditor.name}</strong>.
        </P>
        <P>
          Depuis cet espace, vous pourrez suivre l&apos;avancement des dossiers, échanger avec nos équipes, valider les demandes d&apos;échéancier et consulter
          vos reversements et factures.
        </P>
        <Button href={data.invitation_url}>Activer mon accès</Button>
        <Spacer />
        {data.expires_in ? <Note center>Ce lien est valable {data.expires_in}.</Note> : null}
        <FallbackLink href={data.invitation_url} />
        <Note>Si vous ne vous attendiez pas à cette invitation, vous pouvez ignorer ce message.</Note>
      </Block>
      <Block top="8px" bottom="36px">
        <TeamClosing config={config} />
      </Block>
    </Layout>
  );
}

function CreditorNewActivity({ data, config, subject }: EmailProps<AutomaticEmailData<'creditor-new-activity'>>) {
  const { activity } = data;
  return (
    <Layout
      config={config}
      subject={subject}
      accent={navy.main}
      preheader={`${activity.is_document ? 'Nouvelle pièce' : 'Nouveau message'} sur le dossier ${data.case.reference}.`}
    >
      <Block top="28px" bottom="8px">
        <Title>{activity.is_document ? 'Nouvelle pièce sur un dossier' : 'Nouveau message sur un dossier'}</Title>
        <Hello name={data.recipient?.first_name} />
        <P>
          {activity.is_document ? 'Une nouvelle pièce a été ajoutée' : 'Un nouveau message a été publié'} sur le dossier n°{' '}
          <strong>{data.case.reference}</strong>
          {activity.author ? ` par ${activity.author}` : null}
          {activity.date ? ` le ${activity.date}` : null}.
        </P>
        <Facts
          rows={[
            ['Dossier', data.case.reference],
            ['Débiteur', data.debtor.company_name],
            shown(activity.document_name) && ['Pièce', activity.document_name],
            shown(activity.subject) && ['Objet', activity.subject],
          ]}
        />
        <P>Pour des raisons de confidentialité, son contenu n&apos;est consultable que dans votre espace.</P>
        <Button href={data.action_url}>Ouvrir le dossier</Button>
      </Block>
      <Block top="24px" bottom="36px">
        <TeamClosing config={config} />
      </Block>
    </Layout>
  );
}

/** The link to choose a password: of the creditors' space, or of the account of a colleague. */
export function PasswordReset({ data, config, subject, account }: EmailProps<AutomaticEmailData<'creditor-password-reset'>> & { account: string }) {
  return (
    <Layout config={config} subject={subject} accent={navy.main} preheader="Lien de réinitialisation de votre mot de passe.">
      <Block top="28px" bottom="8px">
        <Title>Réinitialisation de votre mot de passe</Title>
        <Hello name={data.recipient?.first_name} />
        <P>
          Nous avons reçu une demande de réinitialisation du mot de passe de {account}
          {data.requested_at ? ` le ${data.requested_at}` : null}.
        </P>
        <Button href={data.reset_url}>Choisir un mot de passe</Button>
        <Spacer />
        {data.expires_in ? <Note center>Ce lien est valable {data.expires_in}.</Note> : null}
        <FallbackLink href={data.reset_url} />
        <Callout tone="orange" title="Vous n'êtes pas à l'origine de cette demande ?">
          Ignorez ce message : votre mot de passe actuel reste valable. Si ces demandes se répètent, prévenez <MailLink email={config.support_email} />.
        </Callout>
      </Block>
      <Block top="24px" bottom="36px">
        <TeamClosing config={config} />
      </Block>
    </Layout>
  );
}
const CreditorPasswordReset = (props: EmailProps<AutomaticEmailData<'creditor-password-reset'>>) => (
  <PasswordReset {...props} account="votre espace créancier" />
);

function CreditorReportAvailable({ data, config, subject }: EmailProps<ReportNoticeEmailData>) {
  return (
    <Layout config={config} subject={subject} accent={navy.main} preheader={`Le rapport de ${data.report.month_label} vous attend dans votre espace.`}>
      <Block top="28px" bottom="8px">
        <Title>Votre rapport mensuel est disponible</Title>
        <Hello name={data.recipient?.first_name} />
        <P>
          Le rapport de <strong>{data.report.month_label}</strong> ({data.report.period_label}) est disponible dans votre espace créancier, en PDF et en CSV :
          dossiers ouverts, encaissements reçus et reversements du mois.
        </P>
        <P mb="20px">Pour des raisons de confidentialité, il n&apos;est consultable que dans votre espace.</P>
        <Button href={data.action_url}>Ouvrir les rapports</Button>
      </Block>
      <Block top="24px" bottom="36px">
        <TeamClosing config={config} />
      </Block>
    </Layout>
  );
}

function CreditorRequest({ data, config, subject }: EmailProps<CreditorRequestEmailData>) {
  return (
    <Layout config={config} subject={subject} accent={navy.main} preheader="Une demande vous attend dans l'onglet « Demandes » de votre espace créancier.">
      <Block top="28px" bottom="8px">
        <Title>Une demande du cabinet vous attend</Title>
        <Hello name={data.recipient?.first_name} />
        <P>Le cabinet {config.firm_name} a besoin de vous sur l&apos;un de vos dossiers : une pièce, un accord ou une précision.</P>
        <P mb="24px">
          Par confidentialité, la demande ne figure pas dans cet e-mail : vous la lisez et y répondez dans l&apos;onglet « Demandes » de votre espace créancier.
        </P>
        <Button href={data.action_url}>Voir la demande</Button>
      </Block>
      <Block top="24px" bottom="36px">
        <TeamClosing config={config} />
      </Block>
    </Layout>
  );
}

function CreditorRequestContact({ data, config, subject }: EmailProps<CreditorRequestContactEmailData>) {
  const { request } = data;
  return (
    <Layout config={config} subject={subject} accent={navy.main} preheader={`${request.topic} · dossier ${request.reference}`}>
      <Block top="28px" bottom="8px">
        <Title>Une demande du cabinet sur votre dossier</Title>
        <Hello name={data.recipient?.name} />
        <P>
          Le cabinet {config.firm_name} a besoin de vous sur le dossier <strong>{request.reference}</strong>
          {request.client_reference ? ` (votre référence : ${request.client_reference})` : null}.
        </P>
        <Panel>
          <Text style={{ ...margin('0', '0', '8px', '0'), ...font('15px', 1.5, COLORS.ink), fontWeight: 'bold' }}>{request.topic}</Text>
          <Text style={{ ...margin('0', '0', '0', '0'), ...font('15px', 1.65, COLORS.body), whiteSpace: 'pre-line' }}>{request.text}</Text>
        </Panel>
        <P>
          Pour répondre, écrivez à <QuietLink href={`mailto:${config.collection_email}`}>{config.collection_email}</QuietLink> en rappelant la référence{' '}
          {request.reference}, ou appelez le{' '}
          <QuietLink href={`tel:${config.phone_href}`} kind="phone">
            {config.phone}
          </QuietLink>
          . Joignez à votre e-mail les pièces demandées, s&apos;il y en a.
        </P>
      </Block>
      <Block top="8px" bottom="36px">
        <TeamClosing config={config} />
      </Block>
    </Layout>
  );
}

function ImportReport({ data, config, subject }: EmailProps<AutomaticEmailData<'import-report'>>) {
  const { import: file } = data;
  const color = file.has_errors ? orange.main : green.main;
  return (
    <Layout
      config={config}
      subject={subject}
      accent={color}
      preheader={`Import de ${file.file_name} : ${file.created} créé(s), ${file.updated} mis à jour, ${file.rejected} rejeté(s).`}
    >
      <Block top="28px" bottom="8px">
        <Title color={color}>{file.has_errors ? 'Import terminé avec des anomalies' : 'Import terminé'}</Title>
        <Hello name={data.recipient?.first_name} />
        <P>
          L&apos;import du fichier <strong>{file.file_name}</strong>
          {file.date ? ` du ${file.date}` : null}
          {data.creditor.name ? ` pour ${data.creditor.name}` : null} est terminé.
        </P>
        <Facts
          mb="8px"
          rows={[
            ['Lignes traitées', file.total_rows],
            ['Dossiers créés', file.created],
            ['Dossiers mis à jour', file.updated],
            ['Lignes rejetées', file.rejected],
          ]}
        />
        {file.errors && shown(file.errors) ? (
          <>
            <Label mt="24px">LIGNES REJETÉES</Label>
            <Grid
              head={[{ label: 'LIGNE' }, { label: 'MOTIF' }]}
              rows={file.errors.map((error, index) => ({ key: String(index), cells: [error.line, error.message] }))}
            />
            {shown(file.errors_more) ? <Note mb="0px">Et {file.errors_more} autre(s) ligne(s) rejetée(s), détaillée(s) dans le rapport complet.</Note> : null}
            <Spacer />
          </>
        ) : null}
        {file.has_errors ? <P>Les lignes rejetées n&apos;ont pas été importées : corrigez-les puis importez-les de nouveau.</P> : null}
        <Button href={data.report_url}>Voir le rapport</Button>
      </Block>
      <Block top="24px" bottom="36px">
        <P>
          Pour toute question, écrivez-nous à <MailLink email={config.support_email} />.
        </P>
        <TeamClosing config={config} />
      </Block>
    </Layout>
  );
}

function PaymentPlanApprovalRequest({ data, config, subject }: EmailProps<AutomaticEmailData<'payment-plan-approval-request'>>) {
  const { plan } = data;
  return (
    <Layout
      config={config}
      subject={subject}
      accent={orange.main}
      preheader={`${data.debtor.company_name} propose un échéancier sur ${plan.duration_label} : votre accord est nécessaire.`}
    >
      <Block top="28px" bottom="8px">
        <Badge color={orange.main}>VOTRE ACCORD EST NÉCESSAIRE</Badge>
        <Title>Demande d&apos;échéancier à valider</Title>
        <Hello name={data.recipient?.first_name} />
        <P>
          Le débiteur <strong>{data.debtor.company_name}</strong> (dossier n° {data.case.reference}) propose un échéancier sur{' '}
          <strong>{plan.duration_label}</strong>. Au-delà de {config.plan_approval_threshold}, un échéancier nécessite votre accord.
        </P>
        <Facts
          mb="0"
          rows={[
            ['Montant restant dû', data.case.balance],
            ["Nombre d'échéances", plan.installment_count],
            ['Montant des échéances', plan.installment_amount],
            ['Première échéance', plan.first_due_date],
            ['Dernière échéance', plan.last_due_date],
          ]}
        />
        {plan.debtor_comment ? (
          <>
            <Label mt="24px">COMMENTAIRE DU DÉBITEUR</Label>
            <Table width="100%" style={margin('0', '0', '8px', '0')}>
              <tr>
                <td
                  bgcolor={COLORS.panel}
                  style={{
                    ...padding('14px', '18px', '14px', '18px'),
                    borderLeft: `3px solid ${COLORS.border}`,
                    ...font('14px', 1.6, COLORS.body),
                    fontStyle: 'italic',
                    backgroundColor: COLORS.panel,
                  }}
                >
                  « {plan.debtor_comment} »
                </td>
              </tr>
            </Table>
          </>
        ) : null}
        {plan.firm_opinion ? (
          <>
            <Label mt="24px">AVIS DU CABINET</Label>
            <P mb="8px">{plan.firm_opinion}</P>
          </>
        ) : null}
        <Spacer />
        <Callout
          tone="orange"
          title={
            <>
              Réponse attendue{' '}
              {data.response_deadline ? (
                <>
                  avant le <strong>{data.response_deadline}</strong>
                </>
              ) : (
                <strong>dès que possible</strong>
              )}
            </>
          }
        >
          Tant que vous ne vous êtes pas prononcé, l&apos;échéancier n&apos;est pas mis en place.
        </Callout>
      </Block>
      <Block top="24px" bottom="8px">
        <Button href={data.approval_url}>Examiner la demande</Button>
      </Block>
      <Block top="24px" bottom="36px">
        <TeamClosing config={config} />
      </Block>
    </Layout>
  );
}

function RemittanceInvoice({ data, config, subject }: EmailProps<AutomaticEmailData<'remittance-invoice'>>) {
  const { remittance, invoice, lines } = data;
  return (
    <Layout
      config={config}
      subject={subject}
      accent={green.main}
      preheader={`Reversement de ${remittance.net_amount} effectué le ${remittance.date}, facture ${invoice.number} disponible.`}
    >
      <Block top="28px" bottom="8px">
        <Title>Reversement du {remittance.date}</Title>
        <Hello name={data.recipient?.first_name} />
        <P>
          Nous avons procédé au reversement des sommes encaissées pour le compte de <strong>{data.creditor.name}</strong>
          {remittance.period ? ` sur la période ${remittance.period}` : null}.
        </P>
        <Label>REVERSEMENT</Label>
        <Facts
          mb="0"
          rows={[
            ['Sommes encaissées', remittance.collected],
            ['Honoraires du cabinet', remittance.fees],
            ['Montant reversé', remittance.net_amount],
            ['Date du virement', remittance.date],
            shown(remittance.bank_account) && ['Compte crédité', remittance.bank_account],
            ['Référence du virement', remittance.reference],
          ]}
        />
        <Label mt="24px">FACTURE</Label>
        <Facts
          mb="8px"
          rows={[
            ['Facture n°', invoice.number],
            ['Montant HT', invoice.amount_excl_tax],
            ['TVA', invoice.vat],
            ['Montant TTC', invoice.amount_incl_tax],
          ]}
        />
        {invoice.settled_by_offset ? <Note mb="0px">Cette facture est réglée par compensation : son montant a été déduit du présent reversement.</Note> : null}
        {lines && shown(lines) ? (
          <>
            <Label mt="24px">DÉTAIL PAR DOSSIER</Label>
            <Grid
              head={[{ label: 'DOSSIER' }, { label: 'ENCAISSÉ', right: true }, { label: 'REVERSÉ', right: true }]}
              rows={lines.map((line, index) => ({
                key: String(index),
                cells: [
                  <>
                    <strong>{line.case_reference}</strong>
                    <br />
                    <span style={{ color: COLORS.muted, fontSize: '13px' }}>{line.debtor_name}</span>
                  </>,
                  line.collected,
                  line.net,
                ],
              }))}
            />
            {shown(data.lines_more) ? <Note mb="0px">Et {data.lines_more} autre(s) dossier(s) dans le relevé détaillé.</Note> : null}
          </>
        ) : null}
        <Spacer />
        <Button href={data.invoice_url}>Télécharger la facture</Button>
        {data.statement_url ? (
          <Text style={{ ...margin('0', '0', '0px', '0'), ...font('14px', 1.65, COLORS.body), textAlign: 'center' }}>
            <A href={data.statement_url}>Voir le relevé détaillé</A>
          </Text>
        ) : null}
      </Block>
      <Block top="24px" bottom="36px">
        <P>
          Pour toute question, écrivez-nous à <MailLink email={config.support_email} />.
        </P>
        <TeamClosing config={config} />
      </Block>
    </Layout>
  );
}

export const CREDITOR_EMAILS = {
  'creditor-invitation': defineEmail(
    emailSchemas['creditor-invitation'],
    (_data, config) => `Invitation à rejoindre l'espace créancier ${config.firm_name}`,
    CreditorInvitation,
  ),
  'creditor-new-activity': defineEmail(
    emailSchemas['creditor-new-activity'],
    (data) => `${data.activity.is_document ? 'Nouvelle pièce' : 'Nouveau message'} : dossier ${data.case.reference}`,
    CreditorNewActivity,
  ),
  'creditor-password-reset': defineEmail(emailSchemas['creditor-password-reset'], () => 'Réinitialisation de votre mot de passe', CreditorPasswordReset),
  'creditor-report-available': defineEmail(
    reportNoticeEmail,
    (data) => `Votre rapport mensuel est disponible : ${data.report.month_label}`,
    CreditorReportAvailable,
  ),
  'creditor-request': defineEmail(creditorRequestEmail, () => 'Une demande du cabinet vous attend dans votre espace', CreditorRequest),
  'creditor-request-contact': defineEmail(
    creditorRequestContactEmail,
    (data) => `Une demande du cabinet sur votre dossier ${data.request.reference}`,
    CreditorRequestContact,
  ),
  'import-report': defineEmail(emailSchemas['import-report'], (data) => `Rapport d'import : ${data.import.file_name}`, ImportReport),
  'payment-plan-approval-request': defineEmail(
    emailSchemas['payment-plan-approval-request'],
    (data) => `Accord requis : échéancier sur ${data.plan.duration_label} pour ${data.debtor.company_name}`,
    PaymentPlanApprovalRequest,
  ),
  'remittance-invoice': defineEmail(
    emailSchemas['remittance-invoice'],
    (data) => `Reversement du ${data.remittance.date} et facture ${data.invoice.number}`,
    RemittanceInvoice,
  ),
};
