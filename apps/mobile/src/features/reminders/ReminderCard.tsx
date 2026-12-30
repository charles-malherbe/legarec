import { companyName, daysLater, formatDate, REMINDER_LABELS, type Reminder } from '@legarec/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useChange } from '../../lib/data';
import { Sheet, useConfirm, useToast } from '../../ui/feedback';
import { Choices, type Choice } from '../../ui/Choices';
import { Badge, Button, Card, css, Icon, Txt } from '../../ui/kit';
import { SwipeRow } from '../../ui/SwipeRow';
import { CaseName } from '../CaseName';
import { openCase } from '../cases/open';
import { useAct } from '../useAct';
import { isLate, isOwn, REMINDER_TONE, statusOf } from './agenda';

/**
 * One reminder of the agenda: the one thing to do with it as a button, the rest in a list (27/12/2026), where there
 * were up to five buttons. Pulled to the left, it shows « Reporter », which moves it by a day and can be undone.
 */
export function ReminderCard({ item, today, onEdit }: { item: Reminder; today: string; onEdit: (item: Reminder) => void }) {
  const [listed, setListed] = useState(false);
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { act, busy } = useAct();
  const debtor = companyName(item.debtor);
  const put = (body: object) => change(`/reminders/${item.id}`, { method: 'PUT', body });

  const postpone = () => {
    const next = daysLater(item.date, 1);
    void act(
      () => put({ date: next }),
      `Relance reportée au ${formatDate(next)}.`,
      () => put({ date: item.date }),
    );
  };
  const point = () =>
    void act(
      () => put({ done: true }),
      'Échéance pointée.',
      () => put({ done: false }),
    );
  /** The agenda sends nothing itself: a reminder already made is only noted as done (27/12/2026). */
  const finish = () =>
    confirm({
      title: `Marquer comme faite la relance de ${debtor} ?`,
      body: 'Rien n’est envoyé : la relance est notée comme faite dans l’historique du dossier. Elle ne pourra plus être modifiée.',
      confirmLabel: 'Marquer comme faite',
      details: [
        { k: 'Débiteur', v: debtor },
        { k: 'Créancier', v: companyName(item.creditor) },
        { k: 'Canal', v: REMINDER_LABELS[item.type] },
        { k: 'Objet', v: item.title },
      ],
      onConfirm: async () => {
        await put({ done: true });
        toast({ message: 'Relance marquée comme faite.' });
      },
    });
  const remove = () =>
    confirm({
      title: `Supprimer cette relance de ${debtor} ?`,
      body: 'Elle sort de l’agenda ; l’historique du dossier garde la trace de sa suppression.',
      tone: 'danger',
      confirmLabel: 'Supprimer',
      details: [
        { k: 'Débiteur', v: debtor },
        { k: 'Canal', v: REMINDER_LABELS[item.type] },
        { k: 'Date', v: `${formatDate(item.date)}${item.time ? ` à ${item.time}` : ''}` },
        { k: 'Objet', v: item.title },
      ],
      onConfirm: async () => {
        await change(`/reminders/${item.id}`, { method: 'DELETE' });
        toast({ message: 'Relance supprimée.' });
      },
    });
  const written = item.type === 'EMAIL' || item.type === 'SMS' || item.type === 'LETTER';
  const { caseId } = item;
  /** Where it really leaves: the window of a reminder on its case, or the letter page on its debtor. */
  const send = (channel: 'EMAIL' | 'SMS') => () => caseId && openCase(caseId, { remind: channel });
  const write = () => caseId && router.push({ pathname: '/documents/rediger', params: { dossier: caseId } });
  const [label, run] = {
    CALL: ['Appeler', () => router.push('/appels')] as const,
    COURT_DEADLINE: ['Ouvrir', () => router.push('/contentieux')] as const,
    INSTALLMENT: ['Pointer', point] as const,
    EMAIL: ['Envoyer', send('EMAIL')] as const,
    SMS: ['Envoyer', send('SMS')] as const,
    LETTER: ['Rédiger', write] as const,
  }[item.type];

  const open = !item.done && item.canAct;
  const then = (act: () => void) => () => {
    setListed(false);
    act();
  };
  const others: (Choice | false)[] = [
    written && { label: 'Marquer comme faite', icon: 'check', onPress: then(finish) },
    { label: 'Reporter au lendemain', icon: 'clock', onPress: then(postpone) },
    isOwn(item) && { label: 'Modifier', icon: 'edit', onPress: then(() => onEdit(item)) },
    isOwn(item) && { label: 'Supprimer', icon: 'trash', danger: true, onPress: then(remove) },
  ];
  const card = (
    <Card style={{ gap: 8 }}>
      <View style={css.between}>
        <View style={[css.wrap, css.grow]}>
          <Badge label={REMINDER_LABELS[item.type]} tone={REMINDER_TONE[item.type]} />
          <Badge label={statusOf(item, today)} tone={item.done ? 'success' : isLate(item, today) ? 'danger' : 'neutral'} />
        </View>
        {!!item.time && <Txt kind="strong">{item.time}</Txt>}
      </View>
      <CaseName caseId={item.caseId} name={item.debtor} text={`${item.title} · ${companyName(item.creditor)}`} />
      {!!item.limit && !item.done && (
        <Txt kind="label" color="danger-fg">
          {item.limit}
        </Txt>
      )}
      {open && (
        <View style={css.between}>
          {/* Without a case, an e-mail, an SMS or a letter has nowhere to be written. */}
          {!written || !!caseId ? <Button label={label} spoken={`${label} : ${debtor}`} busy={busy} style={{ minWidth: 128 }} onPress={run} /> : <View />}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Autres actions : ${debtor}`}
            disabled={busy}
            onPress={() => setListed(true)}
            style={css.eye}
          >
            <Icon name="more" />
          </Pressable>
        </View>
      )}
    </Card>
  );
  return (
    <>
      {open ? <SwipeRow shortcut={{ label: 'Reporter', onPress: postpone }}>{card}</SwipeRow> : card}
      {listed && (
        <Sheet title={debtor} description={`${REMINDER_LABELS[item.type]} · ${item.title}`} onClose={() => setListed(false)}>
          <Choices items={others} />
        </Sheet>
      )}
    </>
  );
}
