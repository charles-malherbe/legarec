import { emailSchemas, type AutomaticEmailData, type EmailConfig } from '@legarec/contracts';
import type { ReactNode } from 'react';
import {
  A,
  Badge,
  Block,
  Button,
  Callout,
  COLORS,
  Facts,
  font,
  Label,
  MailLink,
  margin,
  P,
  padding,
  PaymentMeans,
  PhoneLink,
  PortalLink,
  Signed,
  Table,
  TONES,
  Title,
  TotalBar,
  type Tone,
} from './blocks';
import { defineEmail, type EmailProps } from './define';
import { Layout, MentionsRecouvrement } from './Layout';

/** The three reminders of a case (reminder-1 to reminder-3): the only e-mails that accept a reply and carry the access code. */
type Data = AutomaticEmailData<'reminder-1'>;

/** « a, b et c »: the numbers of the invoices in a subject. */
const numbers = (invoices: Data['invoices']) => {
  const list = invoices.map((invoice) => invoice.number);
  return list.length > 1 ? `${list.slice(0, -1).join(', ')} et ${list.at(-1)}` : list.join('');
};
const plural = (invoices: Data['invoices'], mark: string) => (invoices.length > 1 ? mark : '');
const deadline = (data: Data, otherwise: ReactNode) =>
  data.case.deadline ? (
    <>
      avant le <strong>{data.case.deadline}</strong>
    </>
  ) : (
    otherwise
  );

function InvoiceCard({ invoice }: { invoice: Data['invoices'][number] }) {
  const line = (label: string, value: string | undefined, total = false) => {
    const rule = total ? { ...padding('8px', '0', '0', '0'), borderTop: '1px solid #D5DCE6' } : padding('4px', '0', '4px', '0');
    const look = { ...font('14px', 1.5, total ? COLORS.ink : COLORS.muted), ...(total ? { fontWeight: 'bold' } : {}) };
    return (
      <tr key={label}>
        <td width="60%" style={{ ...rule, ...look }}>
          {label}
        </td>
        <td width="40%" align="right" style={{ ...rule, ...look, color: COLORS.ink, textAlign: 'right' }}>
          {value}
        </td>
      </tr>
    );
  };
  return (
    <Table width="100%" style={margin('0', '0', '12px', '0')}>
      <tr>
        <td bgcolor={COLORS.panel} style={{ ...padding('18px', '20px', '18px', '20px'), borderRadius: '8px', backgroundColor: COLORS.panel }}>
          <Table width="100%">
            <tr>
              <td colSpan={2} style={{ ...padding('0', '0', '10px', '0'), ...font('15px', 1.4, COLORS.navy), fontWeight: 'bold' }}>
                Facture n° {invoice.number}
              </td>
            </tr>
            {line("Date d'émission", invoice.issue_date)}
            {line("Date d'échéance", invoice.due_date)}
            {line('Montant initial', invoice.principal)}
            {invoice.late_fees ? line('Pénalités de retard', invoice.late_fees) : null}
            {invoice.interest ? line('Intérêts légaux', invoice.interest) : null}
            {line('Total facture', invoice.total, true)}
          </Table>
        </td>
      </tr>
    </Table>
  );
}

/** What changes from one reminder to the next: its colour, its words, its deadline, who signs. */
interface Level {
  accent: string;
  tone: Tone;
  badge: { text: string; tone: Tone };
  preheader: (data: Data) => string;
  title: (data: Data) => ReactNode;
  owed: (data: Data) => ReactNode;
  callout: (data: Data) => { title: ReactNode; text: ReactNode };
  contact: (config: EmailConfig) => ReactNode;
  signed: string;
}

function Reminder({ level, data, config, subject }: EmailProps<Data> & { level: Level }) {
  const { case: file, creditor, debtor, invoices } = data;
  const { main } = TONES[level.tone];
  const callout = level.callout(data);
  return (
    <Layout
      config={config}
      subject={subject}
      accent={level.accent}
      preheader={level.preheader(data)}
      mentions={<MentionsRecouvrement reference={file.reference} />}
    >
      <Block top="28px" bottom="4px">
        <Badge color={TONES[level.badge.tone].main}>{level.badge.text}</Badge>
        {level.title(data)}
        <P>Madame, Monsieur,</P>
        <P>
          Nous intervenons en qualité de mandataire de la société <strong>{creditor.name}</strong>
          {creditor.establishment ? (
            <>
              {' '}
              pour l&apos;établissement <strong>{creditor.establishment}</strong>
            </>
          ) : null}
          .
        </P>
        <P>{level.owed(data)}</P>
      </Block>
      <Block top="16px" bottom="8px">
        <Label>RÉFÉRENCES DU DOSSIER</Label>
        <Facts
          mb="0"
          rows={[
            ['Débiteur', debtor.company_name],
            Boolean(debtor.contact_name) && ["À l'attention de", debtor.contact_name],
            ['Référence dossier', file.reference],
            ['Créancier', creditor.name],
            Boolean(creditor.establishment) && ['Établissement', creditor.establishment],
          ]}
        />
        <Label mt="24px">DÉTAIL DE LA CRÉANCE</Label>
        {invoices.map((invoice, index) => (
          <InvoiceCard key={index} invoice={invoice} />
        ))}
        <TotalBar label="Total à régler" value={file.total_due} color={main} />
      </Block>
      <Block top="24px" bottom="8px">
        <Callout tone={level.tone} title={callout.title}>
          {callout.text}
        </Callout>
      </Block>
      <Block top="32px" bottom="8px">
        <PaymentMeans reference={file.reference} config={config} />
      </Block>
      <Block top="28px" bottom="8px">
        <Label>VOTRE DOSSIER EN LIGNE</Label>
        {file.access_code ? (
          <P>
            Consultez votre dossier sur <PortalLink config={config} /> en vous identifiant avec votre SIREN et votre code de paiement :
          </P>
        ) : (
          <P>
            Consultez votre dossier sur <PortalLink config={config} /> en vous identifiant avec votre SIREN. Votre code de paiement vous est communiqué sur
            simple demande au <PhoneLink config={config} /> ou à <MailLink email={config.collection_email} />.
          </P>
        )}
        <Facts rows={[['SIREN', debtor.siren], Boolean(file.access_code) && ['Code de paiement', file.access_code]]} />
        <Button href={config.portal_url} color={main}>
          Accéder à mon dossier
        </Button>
      </Block>
      <Block top="28px" bottom="36px">
        {level.contact(config)}
        <P>Vous avez déjà réglé ? Répondez simplement à ce message en joignant votre justificatif : nous clôturerons le dossier.</P>
        <P mb="20px">Veuillez agréer, Madame, Monsieur, l&apos;expression de nos salutations distinguées.</P>
        <Signed by={level.signed}>
          <br />
          <span style={{ color: COLORS.muted }}>
            {config.firm_name}
            <br />
            <A href={`tel:${config.phone_href}`} kind="mutedPhone">
              {config.phone}
            </A>{' '}
            | {config.collection_email}
          </span>
        </Signed>
      </Block>
    </Layout>
  );
}

const owes = (data: Data) => (
  <>
    <strong>{data.debtor.company_name}</strong> reste redevable de la somme de <strong>{data.case.total_due}</strong>
  </>
);

const LEVELS: Record<'reminder-1' | 'reminder-2' | 'reminder-3', Level> = {
  'reminder-1': {
    accent: COLORS.gold,
    tone: 'navy',
    badge: { text: 'RELANCE DE PAIEMENT', tone: 'navy' },
    preheader: (data) =>
      `Dossier ${data.case.reference} : ${data.case.total_due} à régler ${data.case.deadline ? `avant le ${data.case.deadline}` : 'sous 8 jours'}. Règlement par virement ou par chèque.`,
    title: ({ invoices }) => <Title>Facture{plural(invoices, 's')} en attente de règlement</Title>,
    owed: (data) => <>Sauf erreur ou omission de notre part, {owes(data)}, dont le détail figure ci-dessous.</>,
    callout: (data) => ({
      title: (
        <>
          À régler{' '}
          {deadline(
            data,
            <>
              sous <strong>8 jours</strong>
            </>,
          )}
        </>
      ),
      text: (
        <>
          Les pénalités de retard et les intérêts légaux continuent de courir jusqu&apos;au paiement complet. Une indemnité forfaitaire de 40 € pour frais de
          recouvrement est due par facture (article L441-10 du Code de commerce). À défaut de règlement ou de contact dans ce délai, nous serons contraints de
          poursuivre le recouvrement de cette créance, y compris par voie judiciaire.
        </>
      ),
    }),
    contact: (config) => (
      <P>
        En cas de difficulté, contactez-nous au <PhoneLink config={config} /> ou à <MailLink email={config.collection_email} /> afin de convenir d&apos;un
        échéancier.
      </P>
    ),
    signed: 'Le département recouvrement',
  },
  'reminder-2': {
    accent: TONES.orange.main,
    tone: 'orange',
    badge: { text: 'DEUXIÈME RAPPEL : DOSSIER EN VOIE DE CONTENTIEUX', tone: 'orange' },
    preheader: (data) =>
      `Deuxième rappel pour le dossier ${data.case.reference} : réglez ${data.case.deadline ? `avant le ${data.case.deadline}` : 'sous 5 jours'} pour éviter le contentieux.`,
    title: ({ invoices }) => (
      <Title color={TONES.orange.main}>
        Facture{plural(invoices, 's')} impayée{plural(invoices, 's')} : dernier délai avant contentieux
      </Title>
    ),
    owed: (data) => (
      <>
        Notre première relance est restée sans réponse. {owes(data)}. Le retard de paiement est constitué et le dossier est en voie de transmission à notre
        service contentieux.
      </>
    ),
    callout: (data) => ({
      title: (
        <>
          Dernier délai amiable : règlement{' '}
          {deadline(
            data,
            <>
              sous <strong>5 jours</strong>
            </>,
          )}
        </>
      ),
      text: (
        <>
          À défaut de règlement ou d&apos;accord écrit sur un échéancier dans ce délai, votre dossier sera transmis à notre service contentieux pour le dépôt
          d&apos;une requête en injonction de payer devant la juridiction compétente. Les frais de procédure pourront alors être mis à votre charge, en plus des
          pénalités de retard et des intérêts légaux qui continuent de courir. Régler maintenant est le seul moyen d&apos;éviter ces frais et d&apos;arrêter le
          cours des intérêts.
        </>
      ),
    }),
    contact: (config) => (
      <P>
        Un échéancier reste possible si vous nous contactez avant l&apos;expiration du délai, au <PhoneLink config={config} /> ou à{' '}
        <MailLink email={config.collection_email} />. Passé ce délai, cette possibilité ne sera plus offerte.
      </P>
    ),
    signed: 'Le service contentieux',
  },
  'reminder-3': {
    accent: TONES.red.main,
    tone: 'red',
    badge: { text: 'DERNIER AVIS AVANT PROCÉDURE JUDICIAIRE', tone: 'red' },
    preheader: (data) =>
      `Dernier avis : sans règlement ${data.case.deadline ? `avant le ${data.case.deadline}` : 'sous 48 heures'}, le dossier ${data.case.reference} sera transmis au tribunal.`,
    title: (data) => (
      <Title color={TONES.red.main}>
        Sans règlement {data.case.deadline ? `avant le ${data.case.deadline}` : 'sous 48 heures'}, votre dossier sera transmis au tribunal
      </Title>
    ),
    owed: (data) => (
      <>
        Malgré nos précédentes relances, restées sans effet, {owes(data)}. Cette créance est certaine, liquide et exigible. Le présent message constitue notre{' '}
        <strong>dernier avis</strong> avant l&apos;engagement d&apos;une procédure judiciaire.
      </>
    ),
    callout: (data) => ({
      title: (
        <>
          Délai impératif : règlement{' '}
          {deadline(
            data,
            <>
              sous <strong>48 heures</strong>
            </>,
          )}
        </>
      ),
      text: (
        <>
          Passé ce délai, sans règlement ni prise de contact de votre part, nous déposerons <strong>sans autre avis</strong> une requête en injonction de payer
          devant la juridiction compétente. Une fois l&apos;ordonnance rendue exécutoire, son exécution forcée sera confiée à un commissaire de justice :{' '}
          <strong>saisie sur vos comptes bancaires</strong> ou saisie de vos biens, les frais d&apos;exécution étant à la charge du débiteur. Les pénalités de
          retard et les intérêts légaux continuent de courir jusqu&apos;au paiement complet. <strong>Aucun nouveau délai ne sera accordé.</strong>
        </>
      ),
    }),
    contact: (config) => (
      <P>
        Si un règlement partiel immédiat accompagné d&apos;une proposition d&apos;échéancier nous parvient dans le délai, nous suspendrons la procédure.
        Contactez-nous sans attendre au <PhoneLink config={config} /> ou à <MailLink email={config.collection_email} />.
      </P>
    ),
    signed: 'Le service contentieux',
  },
};

const reminder = (name: keyof typeof LEVELS) =>
  function ReminderEmail(props: EmailProps<Data>) {
    return <Reminder level={LEVELS[name]} {...props} />;
  };

export const REMINDER_EMAILS = {
  'reminder-1': defineEmail(
    emailSchemas['reminder-1'],
    ({ invoices }) => `Relance : ${invoices.length > 1 ? 'factures' : 'facture'} ${numbers(invoices)} impayée${plural(invoices, 's')}`,
    reminder('reminder-1'),
  ),
  'reminder-2': defineEmail(
    emailSchemas['reminder-2'],
    ({ invoices }) => `Important : ${invoices.length > 1 ? 'factures' : 'facture'} ${numbers(invoices)} toujours impayée${plural(invoices, 's')}`,
    reminder('reminder-2'),
  ),
  'reminder-3': defineEmail(
    emailSchemas['reminder-3'],
    ({ invoices }) => `DERNIER AVIS avant procédure : ${invoices.length > 1 ? 'factures' : 'facture'} ${numbers(invoices)}`,
    reminder('reminder-3'),
  ),
};
