import { companyName, EMAIL_CATEGORIES, emailText, type EmailDraft, type EmailThread } from '@legarec/contracts';
import { router } from 'expo-router';
import { View } from 'react-native';
import { z } from 'zod';
import { useChange } from '../../lib/data';
import { Badge, Button, Card, css, Txt } from '../../ui/kit';
import { Line } from '../Line';
import { useAct } from '../useAct';
import { AUTO_STATUS, TONE, type AutomaticEmail } from './mailbox';

/** A conversation: opening it marks it as read, for whoever acts on its case. */
export function MailLine({ item }: { item: EmailThread }) {
  const change = useChange();
  const open = () => {
    if (item.unread && item.canAct !== false) void change(`/emails/${item.id}/read`).catch(() => undefined);
    router.push({ pathname: '/e-mails/[id]', params: { id: item.id } });
  };
  const { tag } = EMAIL_CATEGORIES[item.category];
  return (
    <Line label={[item.unread && 'Non lu', item.from, item.time, item.subject, tag].filter(Boolean).join(', ')} hint="Ouvre le message" onPress={open}>
      <View style={css.between}>
        <Txt kind={item.unread ? 'strong' : 'body'} short style={css.grow}>
          {item.from}
        </Txt>
        <Txt kind="small">{item.time}</Txt>
      </View>
      {/* Two lines: a subject often carries an amount or a reference. */}
      <Txt kind={item.unread ? 'strong' : 'body'} lines={2}>
        {item.subject}
      </Txt>
      <Txt kind="small" lines={2}>
        {item.body.replace(/\s+/gu, ' ')}
      </Txt>
      <View style={css.wrap}>
        {item.unread && <Badge label="Non lu" tone="info" />}
        <Badge label={tag} tone={TONE[item.category]} />
        {!!item.creditor && <Badge label={companyName(item.creditor)} tone="neutral" />}
        {item.source === 'DEBTOR_PORTAL' && <Badge label="Espace paiement" tone="info" />}
      </View>
    </Line>
  );
}

/** A message saved without being sent, seen by its author only. */
export function DraftLine({ item }: { item: EmailDraft }) {
  const change = useChange();
  const { act, busy } = useAct();
  const subject = item.subject || 'sans objet';
  const remove = () =>
    act(
      () => change(`/emails/drafts/${item.id}`, { method: 'DELETE' }),
      'Brouillon supprimé.',
      () =>
        change('/emails/drafts', {
          body: { to: item.to, subject: item.subject, text: item.text, caseId: item.caseId, creditorId: item.creditor?.id ?? null },
          schema: z.object({ id: z.string() }),
        }),
    );
  return (
    <Card>
      <View accessible>
        <Txt kind="strong">{item.subject || '(sans objet)'}</Txt>
        <Txt kind="small">
          {item.to ? emailText(item.to) : 'Sans destinataire'} · {item.updated}
        </Txt>
      </View>
      <View style={css.wrap}>
        <Button
          look="secondary"
          label="Reprendre"
          spoken={`Reprendre : ${subject}`}
          onPress={() => router.push({ pathname: '/e-mails/nouveau', params: { brouillon: item.id } })}
        />
        <Button look="link" label="Supprimer" spoken={`Supprimer : ${subject}`} disabled={busy} onPress={() => void remove()} />
      </View>
    </Card>
  );
}

/** A reminder sent by the scenarios, with what became of it. */
export function AutomaticLine({ item }: { item: AutomaticEmail }) {
  const [status, tone] = AUTO_STATUS[item.status];
  const debtor = companyName(item.debtor);
  return (
    <Line
      label={[debtor, item.subject, companyName(item.creditor), item.when, status].join(', ')}
      hint="Ouvre la fiche du débiteur"
      onPress={() => router.push({ pathname: '/debiteurs/[id]', params: { id: item.caseId } })}
    >
      <Txt kind="strong" short>
        {debtor}
      </Txt>
      <Txt lines={2}>{item.subject}</Txt>
      <Txt kind="small" short>
        {companyName(item.creditor)} · {item.when}
      </Txt>
      <Badge label={status} tone={tone} />
    </Line>
  );
}
