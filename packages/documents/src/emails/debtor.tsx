import { Text } from '@react-email/components';
import {
  emailSchemas,
  planSignatureCodeEmail,
  planSignedEmail,
  type AutomaticEmailData,
  type PlanSignatureCodeEmailData,
  type PlanSignedEmailData,
} from '@legarec/contracts';
import {
  Badge,
  Block,
  Button,
  Callout,
  COLORS,
  Facts,
  font,
  FormalClosing,
  Grid,
  Label,
  margin,
  P,
  Panel,
  PaymentMeans,
  PhoneLink,
  PortalLink,
  QuestionsLine,
  QuietLink,
  shown,
  Spacer,
  TeamClosing,
  Title,
  TONES,
  TotalBar,
} from './blocks';
import { defineEmail, type EmailProps } from './define';
import { Layout } from './Layout';

/** The e-mails to a debtor: about their case, their payments and their plan. */

const { navy, green, orange, red } = TONES;

function CaseClosed({ data, config, subject }: EmailProps<AutomaticEmailData<'case-closed'>>) {
  const { case: file, creditor, certificate_url } = data;
  return (
    <Layout config={config} subject={subject} accent={green.main} preheader={`Le dossier ${file.reference} est soldé : aucune somme ne reste due.`}>
      <Block top="28px" bottom="8px">
        <Title color={green.main}>Votre dossier est soldé</Title>
        <P>Madame, Monsieur,</P>
        <P>
          Nous vous confirmons que le dossier n° <strong>{file.reference}</strong>, ouvert pour le compte de <strong>{creditor.name}</strong>, est soldé
          {file.closed_date ? ` depuis le ${file.closed_date}` : null}.
        </P>
        <Facts
          rows={[
            ['Dossier', file.reference],
            ['Créancier', creditor.name],
            shown(file.total_paid) && ['Total réglé', file.total_paid],
            shown(file.closed_date) && ['Date de clôture', file.closed_date],
          ]}
        />
        <P>
          Aucune somme ne reste due au titre de ce dossier et la procédure de recouvrement est arrêtée. Nous vous remercions de votre règlement et vous
          conseillons de conserver ce message.
        </P>
        {certificate_url ? (
          <Button href={certificate_url} color={green.main}>
            Télécharger l&apos;attestation
          </Button>
        ) : null}
      </Block>
      <Block top="24px" bottom="36px">
        <FormalClosing config={config} />
      </Block>
    </Layout>
  );
}

function ChequeBounced({ data, config, subject }: EmailProps<AutomaticEmailData<'cheque-bounced'>>) {
  const { case: file, cheque } = data;
  return (
    <Layout config={config} subject={subject} accent={red.main} preheader={`Chèque de ${cheque.amount} rejeté : la somme reste due, merci de régulariser.`}>
      <Block top="28px" bottom="8px">
        <Badge color={red.main}>CHÈQUE IMPAYÉ</Badge>
        <Title color={red.main}>Votre chèque nous a été retourné impayé</Title>
        <P>Madame, Monsieur,</P>
        <P>
          Le chèque n° <strong>{cheque.number}</strong> d&apos;un montant de <strong>{cheque.amount}</strong>
          {cheque.received_date ? `, reçu le ${cheque.received_date},` : null} nous a été retourné impayé par votre banque
          {cheque.rejection_reason ? ` (motif : ${cheque.rejection_reason})` : null}.
        </P>
        <P>
          Le règlement correspondant est annulé : la somme de <strong>{file.balance}</strong> reste due au titre du dossier n° <strong>{file.reference}</strong>
          .
        </P>
        <Callout
          tone="red"
          title={
            <>
              Régularisation{' '}
              {file.deadline ? (
                <>
                  avant le <strong>{file.deadline}</strong>
                </>
              ) : (
                <strong>sans délai</strong>
              )}
            </>
          }
        >
          Merci de régulariser de préférence par virement bancaire. À défaut, la procédure de recouvrement reprendra sans nouvel avis.
        </Callout>
      </Block>
      <Block top="32px" bottom="8px">
        <PaymentMeans reference={file.reference} config={config} />
      </Block>
      <Block top="28px" bottom="8px">
        <Button href={data.action_url || config.portal_url} color={red.main}>
          Accéder à mon dossier
        </Button>
      </Block>
      <Block top="24px" bottom="36px">
        <QuestionsLine config={config} />
        <FormalClosing config={config} />
      </Block>
    </Layout>
  );
}

function DebtorNewMessage({ data, config, subject }: EmailProps<AutomaticEmailData<'debtor-new-message'>>) {
  const { case: file, creditor, message } = data;
  return (
    <Layout config={config} subject={subject} accent={navy.main} preheader={`Un nouveau message vous attend dans votre espace, dossier ${file.reference}.`}>
      <Block top="28px" bottom="8px">
        <Title>Nouveau message concernant votre dossier</Title>
        <P>Madame, Monsieur,</P>
        <P>
          Un nouveau message de nos services concernant le dossier n° <strong>{file.reference}</strong>
          {creditor.name ? ` (créancier : ${creditor.name})` : null} est disponible dans votre espace en ligne
          {message?.sent_at ? ` depuis le ${message.sent_at}` : null}.
        </P>
        {message?.subject ? (
          <P>
            Objet : <strong>{message.subject}</strong>
          </P>
        ) : null}
        <P>
          Pour des raisons de confidentialité, son contenu n&apos;est consultable qu&apos;après identification sur <PortalLink config={config} />, avec votre
          SIREN et votre code de paiement.
        </P>
      </Block>
      <Block top="8px" bottom="8px">
        <Button href={data.action_url || config.portal_url}>Lire le message</Button>
      </Block>
      <Block top="24px" bottom="36px">
        <QuestionsLine config={config} />
        <FormalClosing config={config} />
      </Block>
    </Layout>
  );
}

function DebtorRequestReceived({ data, config, subject }: EmailProps<AutomaticEmailData<'debtor-request-received'>>) {
  const { case: file, request } = data;
  return (
    <Layout config={config} subject={subject} accent={navy.main} preheader={`Votre ${request.type_label} pour le dossier ${file.reference} a bien été reçue.`}>
      <Block top="28px" bottom="8px">
        <Title>Nous avons bien reçu votre demande</Title>
        <P>Madame, Monsieur,</P>
        <P>
          Nous accusons réception de votre {request.type_label}
          {request.submitted_at ? ` du ${request.submitted_at}` : null} concernant le dossier n° <strong>{file.reference}</strong>.
        </P>
        <Facts
          rows={[
            ['Demande', request.type_label],
            shown(request.reference) && ['Référence de la demande', request.reference],
            shown(request.submitted_at) && ['Date de réception', request.submitted_at],
            ['Dossier', file.reference],
          ]}
        />
        <P>
          Elle sera examinée par nos services{request.response_delay ? ` ${request.response_delay}` : null}. Vous serez informé par e-mail de la suite qui lui
          sera donnée.
        </P>
        <Callout tone="navy" title="Délais de paiement">
          Sauf accord écrit de notre part, cette demande ne suspend pas les délais de paiement en cours sur votre dossier.
        </Callout>
      </Block>
      <Block top="24px" bottom="8px">
        <Button href={data.action_url || config.portal_url}>Suivre ma demande</Button>
      </Block>
      <Block top="24px" bottom="36px">
        <QuestionsLine config={config} />
        <FormalClosing config={config} />
      </Block>
    </Layout>
  );
}

function InstallmentMissed({ data, config, subject }: EmailProps<AutomaticEmailData<'installment-missed'>>) {
  const { case: file, installment, plan } = data;
  return (
    <Layout
      config={config}
      subject={subject}
      accent={orange.main}
      preheader={`Échéance de ${installment.amount} non reçue : merci de régulariser pour maintenir votre échéancier.`}
    >
      <Block top="28px" bottom="8px">
        <Badge color={orange.main}>ÉCHÉANCE IMPAYÉE</Badge>
        <Title color={orange.main}>Votre échéance du {installment.due_date} n&apos;a pas été réglée</Title>
        <P>Madame, Monsieur,</P>
        <P>
          Nous n&apos;avons pas reçu le règlement de l&apos;échéance n° {installment.number}
          {shown(plan.installment_count) ? ` sur ${plan.installment_count}` : null} de votre échéancier, d&apos;un montant de{' '}
          <strong>{installment.amount}</strong>, prévue le {installment.due_date} (dossier n° <strong>{file.reference}</strong>).
        </P>
        <Callout
          tone="orange"
          title={
            <>
              Régularisation{' '}
              {installment.grace_deadline ? (
                <>
                  avant le <strong>{installment.grace_deadline}</strong>
                </>
              ) : (
                <strong>sans délai</strong>
              )}
            </>
          }
        >
          À défaut, l&apos;échéancier pourra être résilié : le solde de <strong>{file.balance}</strong> deviendrait alors immédiatement exigible et la procédure
          de recouvrement reprendrait.
        </Callout>
      </Block>
      <Block top="32px" bottom="8px">
        <PaymentMeans reference={file.reference} config={config} />
      </Block>
      <Block top="28px" bottom="8px">
        <Button href={data.action_url || config.portal_url} color={orange.main}>
          Accéder à mon dossier
        </Button>
      </Block>
      <Block top="24px" bottom="36px">
        <P>
          En cas de difficulté, contactez-nous sans attendre au <PhoneLink config={config} />.
        </P>
        <FormalClosing config={config} />
      </Block>
    </Layout>
  );
}

function InstallmentReminder({ data, config, subject }: EmailProps<AutomaticEmailData<'installment-reminder'>>) {
  const { case: file, installment, plan } = data;
  return (
    <Layout config={config} subject={subject} accent={navy.main} preheader={`Votre échéance de ${installment.amount} est attendue le ${installment.due_date}.`}>
      <Block top="28px" bottom="8px">
        <Title>Prochaine échéance le {installment.due_date}</Title>
        <P>Madame, Monsieur,</P>
        <P>
          Nous vous rappelons que l&apos;échéance n° {installment.number}
          {shown(plan.installment_count) ? ` sur ${plan.installment_count}` : null} de votre échéancier (dossier n° <strong>{file.reference}</strong>) arrive à
          échéance le <strong>{installment.due_date}</strong>.
        </P>
        <Facts
          rows={[
            ['Montant à régler', installment.amount],
            ['Date limite', installment.due_date],
            shown(installment.balance_after) && ['Solde restant après ce règlement', installment.balance_after],
          ]}
        />
        <P>Si votre règlement est déjà parti, merci de ne pas tenir compte de ce rappel.</P>
      </Block>
      <Block top="24px" bottom="8px">
        <PaymentMeans reference={file.reference} config={config} />
      </Block>
      <Block top="28px" bottom="8px">
        <Button href={data.action_url || config.portal_url}>Accéder à mon dossier</Button>
      </Block>
      <Block top="24px" bottom="36px">
        <QuestionsLine config={config} />
        <FormalClosing config={config} />
      </Block>
    </Layout>
  );
}

function PaymentPlanDecision({ data, config, subject }: EmailProps<AutomaticEmailData<'payment-plan-decision'>>) {
  const { case: file, plan } = data;
  const color = plan.approved ? green.main : orange.main;
  return (
    <Layout config={config} subject={subject} accent={color} preheader={`Décision sur votre demande d'échéancier, dossier ${file.reference}.`}>
      <Block top="28px" bottom="8px">
        <Title color={color}>{plan.approved ? 'Votre échéancier est accepté' : "Votre demande d'échéancier n'est pas acceptée"}</Title>
        <P>Madame, Monsieur,</P>
        {plan.approved ? (
          <>
            <P>
              Nous avons le plaisir de vous informer que votre demande d&apos;échéancier pour le dossier n° <strong>{file.reference}</strong> a été acceptée.
            </P>
            <Label mt="8px">CALENDRIER DES ÉCHÉANCES</Label>
            <Grid
              head={[{ label: 'N°' }, { label: 'DATE' }, { label: 'MONTANT', right: true }]}
              rows={plan.installments.map((installment, index) => ({
                key: String(index),
                cells: [installment.number, installment.due_date, installment.amount],
              }))}
            />
            {plan.total ? <TotalBar label="Total de l'échéancier" value={plan.total} color={green.main} /> : null}
            <Spacer />
            <Callout tone="green" title="Respect des échéances">
              Chaque échéance doit être réglée au plus tard à sa date, avec la référence <strong>{file.reference}</strong>. Une échéance non réglée peut mettre
              fin à l&apos;échéancier et rendre le solde immédiatement exigible.
            </Callout>
          </>
        ) : (
          <>
            <P>
              Après examen, votre demande d&apos;échéancier pour le dossier n° <strong>{file.reference}</strong> ne peut pas être acceptée
              {plan.refusal_reason ? `, pour le motif suivant : ${plan.refusal_reason}` : null}.
            </P>
            <Callout tone="orange" title="Somme exigible">
              La somme de <strong>{file.balance}</strong> reste due
              {file.deadline ? (
                <>
                  {' '}
                  et doit être réglée avant le <strong>{file.deadline}</strong>
                </>
              ) : null}
              . Vous pouvez nous soumettre une nouvelle proposition depuis votre espace en ligne.
            </Callout>
          </>
        )}
      </Block>
      <Block top="32px" bottom="8px">
        <PaymentMeans reference={file.reference} config={config} />
      </Block>
      <Block top="28px" bottom="8px">
        <Button href={data.action_url || config.portal_url} color={color}>
          Accéder à mon dossier
        </Button>
      </Block>
      <Block top="24px" bottom="36px">
        <QuestionsLine config={config} />
        <FormalClosing config={config} />
      </Block>
    </Layout>
  );
}

function Receipt({ data, config, subject }: EmailProps<AutomaticEmailData<'receipt'>>) {
  const { case: file, creditor, payment } = data;
  return (
    <Layout config={config} subject={subject} accent={green.main} preheader={`Règlement de ${payment.amount} bien reçu pour le dossier ${file.reference}.`}>
      <Block top="28px" bottom="8px">
        <Title color={green.main}>Quittance de règlement</Title>
        <P>Madame, Monsieur,</P>
        <P>
          Nous accusons réception de votre règlement pour le dossier n° <strong>{file.reference}</strong>
          {creditor.name ? ` (créancier : ${creditor.name})` : null}.
        </P>
        <Facts
          rows={[
            ['Montant reçu', payment.amount],
            ['Date de réception', payment.date],
            ['Mode de règlement', payment.method_label],
            shown(payment.reference) && ['Référence du règlement', payment.reference],
            ['Reste dû', file.fully_paid ? 'Néant' : file.balance],
          ]}
        />
        <P>
          Le présent message vaut quittance pour la somme de <strong>{payment.amount}</strong>
          {payment.subject_to_collection ? ", sous réserve de l'encaissement effectif du chèque" : null}.
        </P>
        {file.fully_paid ? (
          <P>Votre dossier ne présente plus de solde : vous recevrez prochainement la confirmation de sa clôture.</P>
        ) : (
          <P>
            Le solde de <strong>{file.balance}</strong> reste dû.
          </P>
        )}
        {data.receipt_url ? (
          <Button href={data.receipt_url} color={green.main}>
            Télécharger la quittance
          </Button>
        ) : null}
      </Block>
      {file.fully_paid ? null : (
        <Block top="24px" bottom="8px">
          <PaymentMeans reference={file.reference} config={config} />
        </Block>
      )}
      <Block top="24px" bottom="36px">
        <QuestionsLine config={config} />
        <FormalClosing config={config} />
      </Block>
    </Layout>
  );
}

function PlanSignatureCode({ data, config, subject }: EmailProps<PlanSignatureCodeEmailData>) {
  return (
    <Layout config={config} subject={subject} accent={navy.main} preheader={`Code de signature de votre échéancier · dossier ${data.case.reference}`}>
      <Block top="28px" bottom="8px">
        <Title>Votre code de signature</Title>
        <P>Bonjour,</P>
        <P>
          Vous avez demandé un code pour signer l&apos;échéancier proposé sur le dossier <strong>{data.case.reference}</strong>. Saisissez ce code dans votre
          espace de paiement :
        </P>
        <Panel>
          <Text style={{ ...margin('0', '0', '0', '0'), ...font('26px', 1.3, COLORS.ink), fontWeight: 'bold', letterSpacing: '4px' }}>{data.code}</Text>
        </Panel>
        <P>Ce code est valable {data.minutes} minutes et ne sert qu&apos;une fois. Ne le communiquez à personne : le cabinet ne vous le demandera jamais.</P>
        <P>
          Si vous n&apos;avez rien demandé, ignorez ce message ou appelez le{' '}
          <QuietLink href={`tel:${config.phone_href}`} kind="phone">
            {config.phone}
          </QuietLink>
          .
        </P>
      </Block>
      <Block top="8px" bottom="36px">
        <TeamClosing config={config} />
      </Block>
    </Layout>
  );
}

function PlanSigned({ data, config, subject }: EmailProps<PlanSignedEmailData>) {
  const { plan, signature } = data;
  return (
    <Layout config={config} subject={subject} accent={navy.main} preheader={`Votre échéancier est signé · dossier ${data.case.reference}`}>
      <Block top="28px" bottom="8px">
        <Title>Votre échéancier est signé</Title>
        <P>Bonjour,</P>
        <P>
          Nous confirmons la signature de l&apos;échéancier du dossier <strong>{data.case.reference}</strong> (créancier : {data.creditor.name}) par{' '}
          {signature.signer}, le {signature.signed_at}, avec un code reçu {signature.channel_label}.
        </P>
        <Panel>
          <Text style={{ ...margin('0', '0', '0', '0'), ...font('15px', 1.65, COLORS.ink) }}>
            <strong>{plan.total}</strong> en {plan.count} mensualités, la première le {plan.first_due}.
          </Text>
        </Panel>
        <P>
          Vous trouverez en pièce jointe l&apos;échéancier signé ({data.attachment_name}) et son certificat de signature. Il reste disponible dans votre espace
          de paiement.
        </P>
        <P>
          <QuietLink href={data.action_url} kind="bold">
            Ouvrir mon espace de paiement
          </QuietLink>
        </P>
        <P>
          Si vous n&apos;êtes pas à l&apos;origine de cette signature, appelez-nous sans attendre au{' '}
          <QuietLink href={`tel:${config.phone_href}`} kind="phone">
            {config.phone}
          </QuietLink>
          .
        </P>
      </Block>
      <Block top="8px" bottom="36px">
        <TeamClosing config={config} />
      </Block>
    </Layout>
  );
}

export const DEBTOR_EMAILS = {
  'case-closed': defineEmail(emailSchemas['case-closed'], (data) => `Dossier ${data.case.reference} soldé`, CaseClosed),
  'cheque-bounced': defineEmail(emailSchemas['cheque-bounced'], (data) => `Chèque impayé : dossier ${data.case.reference}`, ChequeBounced),
  'debtor-new-message': defineEmail(
    emailSchemas['debtor-new-message'],
    (data) => `Nouveau message concernant votre dossier ${data.case.reference}`,
    DebtorNewMessage,
  ),
  'debtor-request-received': defineEmail(
    emailSchemas['debtor-request-received'],
    (data) => `Accusé de réception de votre demande (dossier ${data.case.reference})`,
    DebtorRequestReceived,
  ),
  'installment-missed': defineEmail(emailSchemas['installment-missed'], (data) => `Échéance impayée : dossier ${data.case.reference}`, InstallmentMissed),
  'installment-reminder': defineEmail(
    emailSchemas['installment-reminder'],
    ({ installment }) => `Rappel : échéance de ${installment.amount} le ${installment.due_date}`,
    InstallmentReminder,
  ),
  'payment-plan-decision': defineEmail(
    emailSchemas['payment-plan-decision'],
    (data) => `${data.plan.approved ? 'Échéancier accepté' : "Demande d'échéancier refusée"} : dossier ${data.case.reference}`,
    PaymentPlanDecision,
  ),
  receipt: defineEmail(emailSchemas.receipt, ({ payment }) => `Quittance : règlement de ${payment.amount} reçu`, Receipt),
  'plan-signature-code': defineEmail(planSignatureCodeEmail, (data) => `Votre code de signature : dossier ${data.case.reference}`, PlanSignatureCode),
  'plan-signed': defineEmail(planSignedEmail, (data) => `Échéancier signé : dossier ${data.case.reference}`, PlanSigned),
};
