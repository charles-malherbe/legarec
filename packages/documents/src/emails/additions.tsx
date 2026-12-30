import {
  contactMessageEmail,
  creditorRequestContactEmail,
  creditorRequestEmail,
  planSignatureCodeEmail,
  planSignedEmail,
  reportNoticeEmail,
  scheduledReportEmail,
  staffMessage,
  type ContactMessageEmailData,
  type CreditorRequestContactEmailData,
  type CreditorRequestEmailData,
  type MessageRun,
  type PlanSignatureCodeEmailData,
  type PlanSignedEmailData,
  type ReportNoticeEmailData,
  type ScheduledReportEmailData,
  type StaffMessageData,
} from '@legarec/contracts';
import { Fragment, type ReactNode } from 'react';
import { defineEmail, type EmailProps } from './define';
import { AppEmail } from './firm/components/app-email';
import { BigCode, Button, DetailsTable } from './firm/components/blocks';
import { FirmHeader } from './firm/components/header';
import { Block, EmailLayout, presentation } from './firm/components/layout';
import { FooterIdentity, RecoveryFooter, TeamSignature } from './firm/components/signoffs';
import { A, H1, P, Small } from './firm/components/text';
import { greeting, has } from './firm/components/utils';
import { colors, font, margin, padding } from './firm/theme';
import { Mentions } from './mentions';
import { Signature } from './Signature';

/**
 * The e-mails Legarec added to the kit (`staff-message` and seven others), absent from the firm's templates: their words as
 * they were, on the firm's layout and blocks (17/12/2026), so that every e-mail looks alike.
 */

/** A framed panel on the grey of the firm, a navy rule on its left: a plan, a request. */
function Panel({ children }: { children: ReactNode }) {
  return (
    <table {...presentation} width="100%" style={{ borderCollapse: 'collapse', ...margin(0, 0, 24, 0) }}>
      <tbody>
        <tr>
          <td bgcolor={colors.panel} style={{ ...padding(14, 18, 14, 18), borderLeft: `3px solid ${colors.navy}`, backgroundColor: colors.panel }}>
            {children}
          </td>
        </tr>
      </tbody>
    </table>
  );
}
const panelText = (bold: boolean) =>
  ({ ...margin(0, 0, bold ? 8 : 0, 0), fontFamily: font, fontSize: 15, lineHeight: bold ? 1.5 : 1.65, color: bold ? colors.ink : colors.text }) as const;
const PhoneLink = ({ href, phone }: { href: string; phone: string }) => (
  <A href={`tel:${href}`} variant="phone">
    {phone}
  </A>
);

function PlanSignatureCode({ data, config, subject }: EmailProps<PlanSignatureCodeEmailData>) {
  return (
    <AppEmail config={config} subject={subject} preview={`Code de signature de votre échéancier · dossier ${data.case.reference}`} barColor={colors.navy}>
      <Block top={28} bottom={8}>
        <H1>Votre code de signature</H1>
        <P>Bonjour,</P>
        <P>
          Vous avez demandé un code pour signer l&apos;échéancier proposé sur le dossier <strong>{data.case.reference}</strong>. Saisissez ce code dans votre
          espace de paiement :
        </P>
        <BigCode>{data.code}</BigCode>
        <P>Ce code est valable {data.minutes} minutes et ne sert qu&apos;une fois. Ne le communiquez à personne : le cabinet ne vous le demandera jamais.</P>
        <P>
          Si vous n&apos;avez rien demandé, ignorez ce message ou appelez le <PhoneLink href={config.phone_href} phone={config.phone} />.
        </P>
      </Block>
      <Block top={8} bottom={36}>
        <TeamSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}

function PlanSigned({ data, config, subject }: EmailProps<PlanSignedEmailData>) {
  const { plan, signature } = data;
  return (
    <AppEmail config={config} subject={subject} preview={`Votre échéancier est signé · dossier ${data.case.reference}`} barColor={colors.navy}>
      <Block top={28} bottom={8}>
        <H1>Votre échéancier est signé</H1>
        <P>Bonjour,</P>
        <P>
          Nous confirmons la signature de l&apos;échéancier du dossier <strong>{data.case.reference}</strong> (créancier : {data.creditor.name}) par{' '}
          {signature.signer}, le {signature.signed_at}, avec un code reçu {signature.channel_label}.
        </P>
        <Panel>
          <p style={panelText(false)}>
            <strong>{plan.total}</strong> en {plan.count} mensualités, la première le {plan.first_due}.
          </p>
        </Panel>
        <P>
          Vous trouverez en pièce jointe l&apos;échéancier signé ({data.attachment_name}) et son certificat de signature. Il reste disponible dans votre espace
          de paiement.
        </P>
        <P>
          <A href={data.action_url} variant="bold">
            Ouvrir mon espace de paiement
          </A>
        </P>
        <P>
          Si vous n&apos;êtes pas à l&apos;origine de cette signature, appelez-nous sans attendre au <PhoneLink href={config.phone_href} phone={config.phone} />
          .
        </P>
      </Block>
      <Block top={8} bottom={36}>
        <TeamSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}

function CreditorReportAvailable({ data, config, subject }: EmailProps<ReportNoticeEmailData>) {
  return (
    <AppEmail config={config} subject={subject} preview={`Le rapport de ${data.report.month_label} vous attend dans votre espace.`} barColor={colors.navy}>
      <Block top={28} bottom={8}>
        <H1>Votre rapport mensuel est disponible</H1>
        <P>{greeting(data.recipient?.first_name)}</P>
        <P>
          Le rapport de <strong>{data.report.month_label}</strong> ({data.report.period_label}) est disponible dans votre espace créancier, en PDF et en CSV :
          dossiers ouverts, encaissements reçus et reversements du mois.
        </P>
        <P mb={20}>Pour des raisons de confidentialité, il n&apos;est consultable que dans votre espace.</P>
        <Button href={data.action_url}>Ouvrir les rapports</Button>
      </Block>
      <Block top={24} bottom={36}>
        <TeamSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}

function CreditorRequest({ data, config, subject }: EmailProps<CreditorRequestEmailData>) {
  return (
    <AppEmail config={config} subject={subject} preview="Une demande vous attend dans l'onglet « Demandes » de votre espace créancier." barColor={colors.navy}>
      <Block top={28} bottom={8}>
        <H1>Une demande du cabinet vous attend</H1>
        <P>{greeting(data.recipient?.first_name)}</P>
        <P>Le cabinet {config.firm_name} a besoin de vous sur l&apos;un de vos dossiers : une pièce, un accord ou une précision.</P>
        <P mb={24}>
          Par confidentialité, la demande ne figure pas dans cet e-mail : vous la lisez et y répondez dans l&apos;onglet « Demandes » de votre espace créancier.
        </P>
        <Button href={data.action_url}>Voir la demande</Button>
      </Block>
      <Block top={24} bottom={36}>
        <TeamSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}

function CreditorRequestContact({ data, config, subject }: EmailProps<CreditorRequestContactEmailData>) {
  const { request } = data;
  return (
    <AppEmail config={config} subject={subject} preview={`${request.topic} · dossier ${request.reference}`} barColor={colors.navy}>
      <Block top={28} bottom={8}>
        <H1>Une demande du cabinet sur votre dossier</H1>
        <P>{greeting(data.recipient?.name)}</P>
        <P>
          Le cabinet {config.firm_name} a besoin de vous sur le dossier <strong>{request.reference}</strong>
          {request.client_reference ? ` (votre référence : ${request.client_reference})` : null}.
        </P>
        <Panel>
          <p style={{ ...panelText(true), fontWeight: 'bold' }}>{request.topic}</p>
          <p style={{ ...panelText(false), whiteSpace: 'pre-line' }}>{request.text}</p>
        </Panel>
        <P>
          Pour répondre, écrivez à <A href={`mailto:${config.collection_email}`}>{config.collection_email}</A> en rappelant la référence {request.reference}, ou
          appelez le <PhoneLink href={config.phone_href} phone={config.phone} />. Joignez à votre e-mail les pièces demandées, s&apos;il y en a.
        </P>
      </Block>
      <Block top={8} bottom={36}>
        <TeamSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}

/** To the firm itself: the answer goes to the visitor, so the footer does not ask not to answer. */
function ContactMessage({ data, config, subject }: EmailProps<ContactMessageEmailData>) {
  const { contact } = data;
  const rows: [string, string | undefined][] = [
    ['Nom', contact.name],
    ['Société', contact.company],
    ['Téléphone', contact.phone],
    ['Montant à recouvrer', contact.amount],
    ['Plus ancienne échéance', contact.claim_age],
    ['Débiteur', contact.debtor],
    ['Demande', contact.reason],
    ['SIREN ou référence du dossier', contact.reference],
    ['Reçu le', contact.received_at],
  ];
  return (
    <EmailLayout
      subject={subject}
      preview="Message envoyé depuis www.legarec.fr"
      barColor={colors.navy}
      header={<FirmHeader config={config} />}
      footer={<FooterIdentity name={config.firm_name} siren={config.firm_siren} phone={config.phone} />}
      darkLogo={has(config.logo_dark_url)}
    >
      <Block top={28} bottom={36}>
        <H1>Site internet : {contact.title}</H1>
        <DetailsTable
          wrap
          rows={[
            ...rows.slice(0, 2).map(([label, value]) => ({ label, value, show: has(value) })),
            { label: 'E-mail', value: <A href={`mailto:${contact.email}`}>{contact.email}</A> },
            ...rows.slice(2).map(([label, value]) => ({ label, value, show: has(value) })),
          ]}
        />
        <Panel>
          <p style={{ ...panelText(false), whiteSpace: 'pre-line' }}>{contact.message}</p>
        </Panel>
        <Small>Répondre à cet e-mail écrit directement à cette personne. Rien n&apos;a été vérifié : ni son identité, ni ce qu&apos;elle déclare.</Small>
      </Block>
    </EmailLayout>
  );
}

function ScheduledReport({ data, config, subject }: EmailProps<ScheduledReportEmailData>) {
  const { report } = data;
  return (
    <AppEmail config={config} subject={subject} preview={`${report.title} : ${report.period_label}.`} barColor={colors.navy}>
      <Block top={28} bottom={8}>
        <H1>{report.title}</H1>
        <Small>{report.period_label}</Small>
        <P>{greeting(data.recipient?.first_name)}</P>
        <P mb={4}>Voici les chiffres de la période, calculés sur les dossiers que vous suivez dans l&apos;espace :</P>
        <DetailsTable
          rows={report.items.map((item) => ({
            label: has(item.sub) ? (
              <>
                {item.label}
                <br />
                <span style={{ fontSize: 12 }}>{item.sub}</span>
              </>
            ) : (
              item.label
            ),
            value: item.value,
          }))}
        />
        <Small mb={20}>
          Le rapport est joint en PDF ({report.pdf_name}), et le détail au format CSV ({report.attachment_name}), lisible dans un tableur.
        </Small>
        <Button href={data.action_url}>Ouvrir les rapports</Button>
      </Block>
      <Block top={24} bottom={36}>
        <TeamSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}

/** The words of a run: bold and italic from the marks of the typed text, every word escaped by React. */
/** A table written in a message (22/12/2026): real rows and headers for a screen reader, its widths left to the reader's screen. */
function MessageTable({ rows }: { rows: MessageRun[][][] }) {
  const [head = [], ...body] = rows;
  // Five columns and more, as « Tableau récapitulatif »: closer, so that a phone shows the amounts whole.
  const wide = head.length >= 5;
  const cell = {
    ...(wide ? padding(6, 5, 6, 5) : padding(8, 10, 8, 10)),
    border: `1px solid ${colors.border}`,
    fontFamily: font,
    fontSize: wide ? 12 : 14,
    lineHeight: 1.4,
    wordBreak: 'break-word',
  } as const;
  return (
    <table width="100%" cellPadding={0} cellSpacing={0} style={{ borderCollapse: 'collapse', ...margin(0, 0, 20, 0) }}>
      <thead>
        <tr>
          {head.map((runs, at) =>
            // A header without a word names nothing: a plain cell.
            runs.length === 0 ? (
              <td key={at} style={{ ...cell, backgroundColor: colors.panel }} />
            ) : (
              <th key={at} scope="col" align="left" style={{ ...cell, backgroundColor: colors.panel, color: colors.ink, fontWeight: 'bold' }}>
                <Runs runs={runs} />
              </th>
            ),
          )}
        </tr>
      </thead>
      <tbody>
        {body.map((row, index) => (
          <tr key={index}>
            {row.map((runs, at) => (
              <td key={at} valign="top" style={{ ...cell, color: colors.text }}>
                <Runs runs={runs} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
function Runs({ runs }: { runs: MessageRun[] }) {
  return runs.map((run, index) => {
    const words = run.italic ? <em>{run.text}</em> : run.text;
    // Underlined: a colour alone does not tell a link (WCAG 1.4.1).
    const text = run.href ? (
      <a href={run.href} target="_blank" style={{ color: colors.navy, textDecoration: 'underline' }}>
        {words}
      </a>
    ) : (
      words
    );
    return <Fragment key={index}>{run.bold ? <strong>{text}</strong> : text}</Fragment>;
  });
}

const footerLine = { ...margin(0, 0, 8, 0), fontFamily: font, fontSize: 12, lineHeight: 1.65, color: colors.footerText, textAlign: 'center' } as const;

/**
 * A message written by a colleague in the espace (addition `staff-message`), with their signature: to a debtor, the firm's
 * footer of the reminders (legal reminder, line of the case); to anyone else, replies welcome.
 */
function StaffMessage({ data, config, subject }: EmailProps<StaffMessageData>) {
  const list = { ...margin(0, 0, 16, 0), ...padding(0, 0, 0, 24), fontFamily: font, fontSize: 15, lineHeight: 1.65, color: colors.text };
  const item = margin(0, 0, 4, 0);
  const identity = { name: config.firm_name, siren: config.firm_siren, phone: config.phone };
  return (
    <EmailLayout
      subject={subject}
      preview={data.message.preview ?? ''}
      barColor={colors.navy}
      header={<FirmHeader config={config} />}
      darkLogo={has(config.logo_dark_url)}
      footer={
        data.debtor_recipient ? (
          <RecoveryFooter mentions={<Mentions />} reference={data.case?.reference ?? ''} {...identity} />
        ) : (
          <>
            <p style={footerLine}>Vous pouvez répondre directement à ce message.</p>
            <FooterIdentity {...identity} />
          </>
        )
      }
    >
      {!data.debtor_recipient && data.case?.reference ? (
        <tr>
          <td style={padding(24, 40, 0, 40)}>
            <p style={{ ...margin(0, 0, 0, 0), fontFamily: font, fontSize: 13, lineHeight: 1.5, color: colors.muted }}>
              {`Dossier n° ${data.case.reference}${data.creditor?.name ? ` · ${data.creditor.name}` : ''}`}
            </p>
          </td>
        </tr>
      ) : null}
      <Block top={24} bottom={8}>
        {data.message.blocks.map((block, index) => {
          if ('paragraph' in block)
            return (
              <P key={index}>
                <Runs runs={block.paragraph} />
              </P>
            );
          if ('table' in block) return <MessageTable key={index} rows={block.table} />;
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
        <P mb={0}>{data.message.closing || 'Bien cordialement,'}</P>
      </Block>
      <tr>
        <td style={padding(8, 30, 28, 30)}>
          <Signature sender={data.sender} config={config} />
        </td>
      </tr>
    </EmailLayout>
  );
}

export const ADDITION_EMAILS = {
  'plan-signature-code': defineEmail(planSignatureCodeEmail, (data) => `Votre code de signature : dossier ${data.case.reference}`, PlanSignatureCode),
  'plan-signed': defineEmail(planSignedEmail, (data) => `Échéancier signé : dossier ${data.case.reference}`, PlanSigned),
  'creditor-report-available': defineEmail(
    reportNoticeEmail,
    ({ report }) => `Votre rapport mensuel est disponible : ${report.month_label}`,
    CreditorReportAvailable,
  ),
  'creditor-request': defineEmail(creditorRequestEmail, () => 'Une demande du cabinet vous attend dans votre espace', CreditorRequest),
  'creditor-request-contact': defineEmail(
    creditorRequestContactEmail,
    ({ request }) => `Une demande du cabinet sur votre dossier ${request.reference}`,
    CreditorRequestContact,
  ),
  'contact-message': defineEmail(contactMessageEmail, ({ contact }) => `Site internet : ${contact.title}`, ContactMessage),
  'scheduled-report': defineEmail(scheduledReportEmail, ({ report }) => `Rapport programmé : ${report.title}`, ScheduledReport),
  'staff-message': defineEmail(staffMessage, ({ message }) => message.subject, StaffMessage),
};
