import { companyName, EMAIL_CATEGORIES, emailText, formatCents, mailboxData, type EmailThread } from '@legarec/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { CaseName } from '../../features/CaseName';
import { ForwardSheet } from '../../features/emails/ForwardSheet';
import { TONE } from '../../features/emails/mailbox';
import { ReplyPanel } from '../../features/emails/ReplyPanel';
import { useAct } from '../../features/useAct';
import { useApi, useChange } from '../../lib/data';
import { Badge, Button, Card, css, Empty, Fact, Failure, Icon, Notice, PageOutline, Txt } from '../../ui/kit';

export default function Email() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, isPending, refetch } = useApi(mailboxData, '/emails');
  const change = useChange();
  const { act, busy } = useAct();
  const [forwarding, setForwarding] = useState(false);
  if (isPending) return <PageOutline />;
  if (!data) return <Failure error={error} onRetry={() => void refetch()} />;
  const mail = data.threads.find((item) => item.id === id);
  if (!mail) return <Empty title="Message introuvable" text="Il ne fait plus partie des conversations récentes." />;
  const portal = mail.source === 'DEBTOR_PORTAL';
  const put = (archived: boolean) => change(`/emails/${mail.id}/archive`, { method: 'PUT', body: { archived } });
  const archive = () =>
    act(
      () => put(!mail.archived),
      mail.archived ? 'Message remis dans la boîte.' : 'Message archivé.',
      () => put(mail.archived),
    );
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={css.grow}>
      <ScrollView contentContainerStyle={css.page} keyboardShouldPersistTaps="handled">
        <Card>
          <Txt kind="heading">{mail.subject}</Txt>
          <View>
            <Txt kind="strong">{mail.from}</Txt>
            <Txt kind="small" selectable>
              {[mail.email && emailText(mail.email), portal && 'via l’espace paiement', mail.date].filter(Boolean).join(' · ')}
            </Txt>
          </View>
          {portal && !mail.verified && (
            <Notice tone="warning" text="Message envoyé sans code d’accès : « non vérifié ». Confirmez l’identité avant de répondre sur le dossier." />
          )}
          {/* Text only: nothing that was received is ever interpreted, nor loaded from elsewhere. */}
          <Txt selectable>{mail.body}</Txt>
          {!!mail.attachment && (
            <View accessible style={css.wrap}>
              <Icon name="file" size={20} />
              <Txt style={{ flexShrink: 1 }}>Pièce jointe : {mail.attachment}</Txt>
            </View>
          )}
          {/* The space of the debtor keeps its messages with the case: neither forwarded nor archived from here. */}
          {mail.canAct !== false && !portal && (
            <View style={css.wrap}>
              <Button look="secondary" icon="send" label="Transférer" onPress={() => setForwarding(true)} />
              <Button look="secondary" icon="archive" label={mail.archived ? 'Désarchiver' : 'Archiver'} disabled={busy} onPress={() => void archive()} />
            </View>
          )}
        </Card>
        <LinkedCase mail={mail} />
        <ReplyPanel mail={mail} sender={data.sender} templates={data.templates.filter((item) => item.use !== 'NEW')} />
        {forwarding && <ForwardSheet mail={mail} sender={data.sender} onClose={() => setForwarding(false)} />}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** The case of the message; or its creditor; or the reference the sender typed, never checked. */
function LinkedCase({ mail }: { mail: EmailThread }) {
  const category = <Badge label={EMAIL_CATEGORIES[mail.category].tag} tone={TONE[mail.category]} />;
  if (mail.caseId)
    return (
      <Card title="Dossier lié" action={category}>
        <CaseName caseId={mail.caseId} name={mail.debtor} text={mail.reference} />
        <Fact label="Créancier" value={companyName(mail.creditor)} />
        <Fact label="Montant dû" value={formatCents(mail.due)} strong />
      </Card>
    );
  if (mail.creditorId)
    return (
      <Card title="Créancier lié" action={category}>
        <Button
          look="secondary"
          icon="building"
          label={companyName(mail.creditor)}
          hint="Ouvre la fiche du créancier"
          onPress={() => router.push({ pathname: '/creanciers/[id]', params: { id: mail.creditorId } })}
        />
      </Card>
    );
  if (!mail.reference) return null;
  return <Notice tone="info" text={`Référence indiquée par l’expéditeur : ${mail.reference}`} />;
}
