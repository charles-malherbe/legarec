import { Text } from '@react-email/components';
import { Fragment } from 'react';
import {
  emailSchemas,
  scheduledReportEmail,
  staffMessage,
  type AutomaticEmailData,
  type MessageRun,
  type ScheduledReportEmailData,
  type StaffMessageData,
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
  shown,
  Spacer,
  Table,
  TeamClosing,
  Title,
  TONES,
} from './blocks';
import { PasswordReset } from './creditor';
import { defineEmail, type EmailProps } from './define';
import { Layout, MentionsRecouvrement } from './Layout';
import { Signature } from './Signature';

/** The e-mails to the team: accounts, delegations, notifications, reports, alerts, and the messages of a colleague. */

const { navy, green, orange, red } = TONES;

function DelegationChanged({ data, config, subject }: EmailProps<AutomaticEmailData<'delegation-changed'>>) {
  const { delegation } = data;
  return (
    <Layout config={config} subject={subject} accent={navy.main} preheader={`Délégation ${delegation.status_label} : ${delegation.scope_label}.`}>
      <Block top="28px" bottom="8px">
        <Title>Délégation {delegation.status_label}</Title>
        <Hello name={data.recipient?.first_name} />
        <P>
          Une délégation vous concernant a été {delegation.status_label}
          {delegation.changed_by ? ` par ${delegation.changed_by}` : null}
          {delegation.changed_at ? ` le ${delegation.changed_at}` : null}.
        </P>
        <Facts
          rows={[
            ['Délégant', delegation.from_name],
            ['Délégataire', delegation.to_name],
            ['Périmètre', delegation.scope_label],
            shown(delegation.start_date) && ['Début', delegation.start_date],
            ['Fin', delegation.end_date || 'Sans date de fin'],
          ]}
        />
        <Button href={data.action_url}>Voir mes délégations</Button>
      </Block>
      <Block top="24px" bottom="36px">
        <TeamClosing config={config} />
      </Block>
    </Layout>
  );
}

function EmailVerification({ data, config, subject }: EmailProps<AutomaticEmailData<'email-verification'>>) {
  return (
    <Layout config={config} subject={subject} accent={navy.main} preheader="Confirmez votre adresse e-mail pour finaliser votre accès.">
      <Block top="28px" bottom="8px">
        <Title>Confirmez votre adresse e-mail</Title>
        <Hello name={data.recipient.first_name} />
        <P>
          Pour confirmer que l&apos;adresse <strong>{data.recipient.email}</strong> vous appartient, cliquez sur le bouton ci-dessous.
        </P>
        <Button href={data.verification_url}>Confirmer mon adresse</Button>
        <Spacer />
        {data.expires_in ? <Note center>Ce lien est valable {data.expires_in}.</Note> : null}
        {data.verification_code ? (
          <>
            <P mb="8px">Vous pouvez aussi saisir ce code de vérification :</P>
            <Table width="100%" style={margin('0', '0', '16px', '0')}>
              <tr>
                <td
                  align="center"
                  bgcolor={COLORS.panel}
                  style={{
                    ...padding('16px', '20px', '16px', '20px'),
                    borderRadius: '8px',
                    ...font('28px', 1.2, COLORS.ink),
                    fontWeight: 'bold',
                    letterSpacing: '6px',
                    textAlign: 'center',
                    backgroundColor: COLORS.panel,
                  }}
                >
                  {data.verification_code}
                </td>
              </tr>
            </Table>
          </>
        ) : null}
        <FallbackLink href={data.verification_url} />
        <Note>Si vous n&apos;êtes pas à l&apos;origine de cette demande, ignorez simplement ce message.</Note>
      </Block>
      <Block top="8px" bottom="36px">
        <TeamClosing config={config} />
      </Block>
    </Layout>
  );
}

function NotificationsDigest({ data, config, subject }: EmailProps<AutomaticEmailData<'notifications-digest'>>) {
  const { digest } = data;
  return (
    <Layout
      config={config}
      subject={subject}
      accent={navy.main}
      preheader={`${digest.count_label ? `${digest.count_label} sur vos dossiers` : 'Les dernières notifications sur vos dossiers'}.`}
    >
      <Block top="28px" bottom="8px">
        <Title>Récapitulatif de vos notifications</Title>
        {digest.period_label ? (
          <Note>
            {digest.period_label}
            {digest.count_label ? ` | ${digest.count_label}` : null}
          </Note>
        ) : null}
        <Hello name={data.recipient?.first_name} />
        <P mb="4px">Voici les événements survenus sur vos dossiers :</P>
        <Table width="100%" style={margin('0', '0', '8px', '0')}>
          {digest.items.map((item, index) => (
            <tr key={index}>
              <td style={{ ...padding('14px', '0', '14px', '0'), ...(index === 0 ? {} : { borderTop: `1px solid ${COLORS.border}` }) }}>
                <Text style={{ ...margin('0', '0', '4px', '0'), ...font('15px', 1.4, COLORS.ink), fontWeight: 'bold' }}>
                  {item.url ? <A href={item.url}>{item.title}</A> : item.title}
                </Text>
                <Text style={{ ...margin('0', '0', '4px', '0'), ...font('12px', 1.4, COLORS.muted) }}>
                  {item.case_reference ? `Dossier ${item.case_reference}` : null}
                  {item.date ? ` | ${item.date}` : null}
                </Text>
                {item.description ? <Text style={{ ...margin('0', '0', '0', '0'), ...font('14px', 1.55, COLORS.body) }}>{item.description}</Text> : null}
              </td>
            </tr>
          ))}
        </Table>
        {shown(digest.more_count) ? <Note>Et {digest.more_count} autre(s) notification(s) dans votre espace.</Note> : null}
        <Spacer />
        <Button href={data.action_url}>Voir mes notifications</Button>
        {data.settings_url ? (
          <>
            <Spacer />
            <Note mb="0px" center>
              Vous recevez ce récapitulatif selon vos préférences de notification. <A href={data.settings_url}>Modifier mes préférences</A>
            </Note>
          </>
        ) : null}
      </Block>
      <Block top="24px" bottom="36px">
        <TeamClosing config={config} />
      </Block>
    </Layout>
  );
}

function OpsAlert({ data, config, subject }: EmailProps<AutomaticEmailData<'ops-alert'>>) {
  const { alert } = data;
  const color = alert.is_critical ? red.main : orange.main;
  return (
    <Layout config={config} subject={subject} accent={color} preheader={`${alert.severity_label} : ${alert.title} (${alert.service}).`}>
      <Block top="28px" bottom="8px">
        <Badge color={color}>{alert.severity_label}</Badge>
        <Title color={color}>{alert.title}</Title>
        <Facts
          rows={[
            ['Service', alert.service],
            shown(alert.environment) && ['Environnement', alert.environment],
            ['Début', alert.started_at],
            shown(alert.resolved_at) && ['Résolution', alert.resolved_at],
          ]}
        />
        <P>{alert.description}</P>
        {alert.metrics && shown(alert.metrics) ? (
          <>
            <Label mt="8px">MESURES</Label>
            <Grid
              head={[{ label: 'INDICATEUR' }, { label: 'VALEUR', right: true }]}
              rows={alert.metrics.map((metric, index) => ({ key: String(index), cells: [metric.label, metric.value] }))}
            />
            <Spacer />
          </>
        ) : null}
        {alert.details ? (
          <>
            <Label mt="8px">DÉTAILS</Label>
            <Table width="100%" style={margin('0', '0', '8px', '0')}>
              <tr>
                <td
                  bgcolor={COLORS.panel}
                  style={{
                    ...padding('14px', '16px', '14px', '16px'),
                    borderRadius: '6px',
                    ...font('12px', 1.5, COLORS.ink),
                    fontFamily: "Consolas, 'Courier New', monospace",
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-all',
                    backgroundColor: COLORS.panel,
                  }}
                >
                  {alert.details}
                </td>
              </tr>
            </Table>
            <Spacer />
          </>
        ) : null}
        {alert.dashboard_url ? (
          <>
            <Button href={alert.dashboard_url}>Ouvrir le tableau de bord</Button>
            <Spacer />
          </>
        ) : null}
        {alert.runbook_url ? (
          <Text style={{ ...margin('0', '0', '0px', '0'), ...font('14px', 1.65, COLORS.body), textAlign: 'center' }}>
            <A href={alert.runbook_url}>Consulter la procédure d&apos;intervention</A>
          </Text>
        ) : null}
      </Block>
      <Block top="24px" bottom="36px">
        <Text style={{ ...margin('0', '0', '0px', '0'), ...font('15px', 1.65, COLORS.body) }}>
          <strong>Supervision</strong>
          <br />
          <span style={{ color: COLORS.muted }}>{config.firm_name}</span>
        </Text>
      </Block>
    </Layout>
  );
}

function ScheduledReport({ data, config, subject }: EmailProps<ScheduledReportEmailData>) {
  const { report } = data;
  return (
    <Layout config={config} subject={subject} accent={navy.main} preheader={`${report.title} : ${report.period_label}.`}>
      <Block top="28px" bottom="8px">
        <Title>{report.title}</Title>
        <Note>{report.period_label}</Note>
        <Hello name={data.recipient?.first_name} />
        <P mb="4px">Voici les chiffres de la période, calculés sur les dossiers que vous suivez dans l&apos;espace :</P>
        <Table width="100%" style={margin('0', '0', '8px', '0')}>
          {report.items.map((item, index) => {
            const rule = index === 0 ? {} : { borderTop: `1px solid ${COLORS.border}` };
            return (
              <tr key={index}>
                <td style={{ ...padding('12px', '0', '12px', '0'), ...rule, ...font('14px', 1.4, COLORS.body) }}>
                  {item.label}
                  {item.sub ? (
                    <>
                      <br />
                      <span style={{ fontSize: '12px', color: COLORS.muted }}>{item.sub}</span>
                    </>
                  ) : null}
                </td>
                <td
                  align="right"
                  style={{ ...padding('12px', '0', '12px', '12px'), ...rule, ...font('15px', 1.4, COLORS.ink), fontWeight: 'bold', whiteSpace: 'nowrap' }}
                >
                  {item.value}
                </td>
              </tr>
            );
          })}
        </Table>
        <Note mb="20px">
          Le rapport est joint en PDF ({report.pdf_name}), et le détail au format CSV ({report.attachment_name}), lisible dans un tableur.
        </Note>
        <Button href={data.action_url}>Ouvrir les rapports</Button>
      </Block>
      <Block top="24px" bottom="36px">
        <TeamClosing config={config} />
      </Block>
    </Layout>
  );
}

function Staff2faEnabled({ data, config, subject }: EmailProps<AutomaticEmailData<'staff-2fa-enabled'>>) {
  const { event } = data;
  return (
    <Layout config={config} subject={subject} accent={green.main} preheader="La double authentification est activée sur votre compte.">
      <Block top="28px" bottom="8px">
        <Title color={green.main}>Double authentification activée</Title>
        <Hello name={data.recipient?.first_name} />
        <P>
          La double authentification a été activée sur votre compte collaborateur. Un code vous sera désormais demandé à chaque connexion, en plus de votre mot
          de passe.
        </P>
        <Facts rows={[['Date', event.date], shown(event.method_label) && ['Méthode', event.method_label], shown(event.ip) && ['Adresse IP', event.ip]]} />
        <Callout tone="red" title="Ce n'est pas vous ?">
          Prévenez immédiatement <MailLink email={config.support_email} /> : une autre personne a peut-être accès à votre compte.
        </Callout>
      </Block>
      <Block top="24px" bottom="36px">
        <TeamClosing config={config} />
      </Block>
    </Layout>
  );
}

function StaffInvitation({ data, config, subject }: EmailProps<AutomaticEmailData<'staff-invitation'>>) {
  return (
    <Layout config={config} subject={subject} accent={navy.main} preheader={`${data.inviter.name} vous invite à rejoindre l'espace collaborateurs.`}>
      <Block top="28px" bottom="8px">
        <Title>Invitation à rejoindre l&apos;espace collaborateurs</Title>
        <Hello name={data.recipient?.first_name} />
        <P>
          {data.inviter.name} vous invite à rejoindre l&apos;espace collaborateurs de {config.firm_name}
          {data.role_label ? (
            <>
              {' '}
              en tant que <strong>{data.role_label}</strong>
            </>
          ) : null}
          .
        </P>
        {data.requires_2fa ? (
          <P>Pour protéger les données des dossiers, la double authentification vous sera demandée lors de votre première connexion.</P>
        ) : null}
        <Button href={data.invitation_url}>Activer mon compte</Button>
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

function StaffNewDevice({ data, config, subject }: EmailProps<AutomaticEmailData<'staff-new-device'>>) {
  const { device } = data;
  return (
    <Layout config={config} subject={subject} accent={orange.main} preheader={`Connexion à votre compte depuis un nouvel appareil le ${device.login_at}.`}>
      <Block top="28px" bottom="8px">
        <Title color={orange.main}>Nouvelle connexion à votre compte</Title>
        <Hello name={data.recipient?.first_name} />
        <P>Une connexion à votre compte collaborateur a été effectuée depuis un appareil inconnu.</P>
        <Facts
          rows={[
            ['Date', device.login_at],
            shown(device.name) && ['Appareil', device.name],
            shown(device.browser) && ['Navigateur', device.browser],
            shown(device.location) && ['Localisation approximative', device.location],
            shown(device.ip) && ['Adresse IP', device.ip],
          ]}
        />
        <P>Si c&apos;est bien vous, aucune action n&apos;est nécessaire.</P>
        <Callout tone="red" title="Ce n'est pas vous ?">
          Changez immédiatement votre mot de passe et prévenez <MailLink email={config.support_email} />.
        </Callout>
        {data.secure_url ? (
          <>
            <Spacer />
            <Button href={data.secure_url} color={red.main}>
              Sécuriser mon compte
            </Button>
          </>
        ) : null}
      </Block>
      <Block top="24px" bottom="36px">
        <TeamClosing config={config} />
      </Block>
    </Layout>
  );
}

const StaffPasswordReset = (props: EmailProps<AutomaticEmailData<'staff-password-reset'>>) => <PasswordReset {...props} account="votre compte collaborateur" />;

/** The words of a run: bold and italic from the marks of the typed text, every word escaped by React. */
function Runs({ runs }: { runs: MessageRun[] }) {
  return runs.map((run, index) => {
    const text = run.italic ? <em>{run.text}</em> : run.text;
    return <Fragment key={index}>{run.bold ? <strong>{text}</strong> : text}</Fragment>;
  });
}

/** A message written by a colleague in the espace (addition `staff-message`), with their signature. */
function StaffMessage({ data, config, subject }: EmailProps<StaffMessageData>) {
  const list = { ...margin('0', '0', '16px', '0'), ...padding('0', '0', '0', '24px'), ...font('15px', 1.65, COLORS.body) };
  const item = margin('0', '0', '4px', '0');
  return (
    <Layout
      config={config}
      subject={subject}
      accent={navy.main}
      preheader={data.message.preview ?? ''}
      mentions={
        data.debtor_recipient ? (
          <MentionsRecouvrement reference={data.case?.reference ?? ''} />
        ) : (
          <Text style={{ ...margin('0', '0', '8px', '0'), ...font('12px', 1.65, COLORS.footer), textAlign: 'center' }}>
            Vous pouvez répondre directement à ce message.
          </Text>
        )
      }
    >
      {!data.debtor_recipient && data.case?.reference ? (
        <tr>
          <td style={padding('24px', '40px', '0px', '40px')}>
            <Text style={{ ...margin('0', '0', '0', '0'), ...font('13px', 1.5, COLORS.muted) }}>
              {`Dossier n° ${data.case.reference}${data.creditor?.name ? ` · ${data.creditor.name}` : ''}`}
            </Text>
          </td>
        </tr>
      ) : null}
      <Block top="24px" bottom="8px">
        {data.message.blocks.map((block, index) => {
          if ('paragraph' in block)
            return (
              <P key={index}>
                <Runs runs={block.paragraph} />
              </P>
            );
          const items = 'bullets' in block ? block.bullets : block.numbers;
          const children = items.map((runs, at) => (
            <li key={at} style={item}>
              <Runs runs={runs} />
            </li>
          ));
          return 'bullets' in block ? (
            <ul key={index} style={list}>
              {children}
            </ul>
          ) : (
            <ol key={index} style={list}>
              {children}
            </ol>
          );
        })}
        <P mt="8px" mb="0">
          {data.message.closing || 'Bien cordialement,'}
        </P>
      </Block>
      <tr>
        <td style={padding('8px', '22px', '28px', '22px')}>
          <Signature sender={data.sender} config={config} />
        </td>
      </tr>
    </Layout>
  );
}

export const STAFF_EMAILS = {
  'delegation-changed': defineEmail(
    emailSchemas['delegation-changed'],
    ({ delegation }) => `Délégation ${delegation.status_label} : ${delegation.scope_label}`,
    DelegationChanged,
  ),
  'email-verification': defineEmail(emailSchemas['email-verification'], () => 'Confirmez votre adresse e-mail', EmailVerification),
  'notifications-digest': defineEmail(
    emailSchemas['notifications-digest'],
    ({ digest }) => `Récapitulatif de vos notifications${digest.period_label ? ` (${digest.period_label})` : ''}`,
    NotificationsDigest,
  ),
  'ops-alert': defineEmail(
    emailSchemas['ops-alert'],
    ({ alert }) => `[${alert.severity_label}] ${alert.title}${alert.environment ? ` (${alert.environment})` : ''}`,
    OpsAlert,
  ),
  'scheduled-report': defineEmail(scheduledReportEmail, ({ report }) => `Rapport programmé : ${report.title}`, ScheduledReport),
  'staff-2fa-enabled': defineEmail(emailSchemas['staff-2fa-enabled'], () => 'Double authentification activée sur votre compte', Staff2faEnabled),
  'staff-invitation': defineEmail(
    emailSchemas['staff-invitation'],
    (_data, config) => `Invitation à rejoindre l'espace collaborateurs ${config.firm_name}`,
    StaffInvitation,
  ),
  'staff-new-device': defineEmail(emailSchemas['staff-new-device'], () => 'Nouvelle connexion à votre compte', StaffNewDevice),
  'staff-password-reset': defineEmail(emailSchemas['staff-password-reset'], () => 'Réinitialisation de votre mot de passe', StaffPasswordReset),
  'staff-message': defineEmail(staffMessage, ({ message }) => message.subject, StaffMessage),
};
