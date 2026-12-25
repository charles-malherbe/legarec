import { companyName, formatCents, smsData, type SmsThread } from '@legarec/contracts';
import { useLocalSearchParams } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { CaseName } from '../../features/CaseName';
import { CaseLink } from '../../features/sms/CaseLink';
import { SmsComposer } from '../../features/sms/SmsComposer';
import { STATUS } from '../../features/sms/threads';
import { useApi, useChange } from '../../lib/data';
import { useConfirm, useToast } from '../../ui/feedback';
import { Badge, Button, Card, css, Empty, Fact, Failure, Notice, PageOutline, Txt } from '../../ui/kit';
import { useColors } from '../../ui/theme';

export default function SmsConversation() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, isPending, refetch } = useApi(smsData, '/sms');
  if (isPending) return <PageOutline />;
  if (!data) return <Failure error={error} onRetry={() => void refetch()} />;
  const thread = data.threads.find((item) => item.id === id);
  if (!thread) return <Empty title="Conversation introuvable" text="Elle ne fait plus partie des conversations récentes." />;
  return <Conversation key={thread.id} thread={thread} portalLink={data.portalLink} stopNotice={data.stopNotice} />;
}

/** A conversation is short: only its last messages are drawn, the older ones when they are asked for. */
const SHOWN = 30;
function Conversation({ thread, portalLink, stopNotice }: { thread: SmsThread; portalLink: string; stopNotice: string }) {
  const [all, setAll] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const placed = useRef(false);
  const hidden = all ? 0 : Math.max(0, thread.messages.length - SHOWN);
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={css.grow}>
      <ScrollView
        ref={scroll}
        contentContainerStyle={css.page}
        keyboardShouldPersistTaps="handled"
        // Opens on the last message, with the answer under it.
        onContentSizeChange={() => {
          if (!placed.current) scroll.current?.scrollToEnd({ animated: false });
          placed.current = true;
        }}
      >
        <Context thread={thread} />
        {hidden > 0 && <Button look="link" label={`Afficher les ${hidden} messages plus anciens`} onPress={() => setAll(true)} />}
        {thread.messages.slice(hidden).map((item) => (
          <Message key={item.id} item={item} />
        ))}
        {thread.canAct === false ? (
          <Notice tone="info" text="Lecture seule : ce dossier est suivi par un autre collaborateur." />
        ) : thread.linked ? (
          <SmsComposer thread={thread} portalLink={portalLink} stopNotice={stopNotice} />
        ) : (
          <CaseLink thread={thread} />
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Message({ item }: { item: SmsThread['messages'][number] }) {
  const colors = useColors();
  const out = item.direction === 'OUT';
  return (
    <View
      accessible
      accessibilityLabel={[out ? 'Envoyé' : 'Reçu', item.automatic, item.text, item.meta].filter(Boolean).join('. ')}
      style={{
        alignSelf: out ? 'flex-end' : 'flex-start',
        maxWidth: '88%',
        gap: 4,
        padding: 12,
        borderRadius: 12,
        backgroundColor: colors[out ? 'info-bg' : 'surface'],
        borderWidth: 1,
        borderColor: colors.border,
      }}
    >
      {!!item.automatic && <Txt kind="small">{item.automatic}</Txt>}
      <Txt selectable>{item.text}</Txt>
      <Txt kind="small" color={item.failed ? 'danger-fg' : 'text-2'}>
        {item.meta}
      </Txt>
    </View>
  );
}

/** Whose number it is (masked by the API: it is called from the case), the case it belongs to, and the STOP, lifted by the manager once the debtor asked for it. */
function Context({ thread }: { thread: SmsThread }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const lift = () =>
    confirm({
      title: `Lever le STOP de ${thread.contact} ?`,
      body: 'Les SMS, automatiques et de l’équipe, pourront de nouveau partir vers ce numéro. Un nouveau STOP les arrête aussitôt.',
      confirmLabel: 'Lever le STOP',
      details: [
        { k: 'Débiteur', v: companyName(thread.name) },
        { k: 'Numéro', v: thread.phone },
      ],
      check: { label: 'Le débiteur a demandé à recevoir de nouveau des SMS', required: true },
      onConfirm: async () => {
        await change(`/sms/${thread.id}/stop-lift`, { body: { debtorAsked: true } });
        toast({ message: 'STOP levé : les SMS peuvent de nouveau partir vers ce numéro.' });
      },
    });
  return (
    <View style={{ gap: 16 }}>
      <Card>
        {thread.linked ? <CaseName caseId={thread.caseId} name={thread.name} text={companyName(thread.creditor)} /> : <Txt kind="heading">{thread.name}</Txt>}
        <Txt color="text-2" selectable>
          {thread.contact === thread.name ? thread.phone : `${thread.contact} · ${thread.phone}`}
        </Txt>
        {thread.linked && (
          <View style={{ gap: 6 }}>
            {thread.due !== null && <Fact label="Montant dû" value={formatCents(thread.due)} strong />}
            <Fact label="Retard" value={thread.late} />
            <Fact label="Consentement SMS" value={thread.stopped ? 'Retiré (STOP)' : 'Actif'} />
            <Fact label="Prochain SMS automatique" value={thread.next} />
            {thread.status && <Badge label={STATUS[thread.status][0]} tone={STATUS[thread.status][1]} />}
          </View>
        )}
      </Card>
      {thread.stopped && (
        <Notice tone="warning" text="Ce numéro a répondu STOP : les SMS automatiques sont arrêtés et le gestionnaire du dossier est prévenu." />
      )}
      {thread.stopped && thread.canLift && <Button look="secondary" label="Lever le STOP" onPress={lift} />}
    </View>
  );
}
