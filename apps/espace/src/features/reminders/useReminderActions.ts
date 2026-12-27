import { companyName, REMINDER_LABELS, type Reminder } from '@legarec/contracts';
import { nativeHost } from '@legarec/platform';
import { useConfirm, useToast } from '@legarec/ui';
import { useNavigate } from 'react-router';
import { useChange } from '../../app/data';
import { soonAt } from '../../app/features';
import { addDays, frShort } from './days';
import { ctaOf, ownedBy } from './kinds';

/** What can be done with a reminder, the same from the day beside the calendar, from the calendar and from a right click. */
export function useReminderActions({ today, onEdit }: { today: string; onEdit: (item: Reminder) => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const navigate = useNavigate();
  const put = (item: Reminder, body: Partial<Pick<Reminder, 'date' | 'done'> & { time: string }>) => change(`/reminders/${item.id}`, { method: 'PUT', body });

  const postpone = async (item: Reminder) => {
    const next = addDays(item.date, 1);
    await put(item, { date: next });
    toast({ message: `Relance reportée au ${frShort(next)}.`, undo: () => void put(item, { date: item.date }) });
  };
  /** Dragged to another day or hour in the calendar: the same change as « Reporter », with « Annuler ». */
  const move = async (item: Reminder, date: string, time: string | null | undefined, revert: () => void) => {
    if (date < today) {
      revert();
      toast({ message: 'Choisissez aujourd’hui ou une date à venir.' });
      return;
    }
    try {
      await put(item, { date, ...(time ? { time } : {}) });
    } catch {
      revert();
      toast({ message: 'La relance n’a pas pu être déplacée.' });
      return;
    }
    toast({
      message: `Relance déplacée au ${frShort(date)}${time ? ` à ${time}` : ''}.`,
      undo: () => void put(item, { date: item.date, ...(item.time ? { time: item.time } : {}) }),
    });
  };
  const send = (item: Reminder) =>
    confirm({
      title: `Envoyer cette relance à ${companyName(item.debtor)} ?`,
      body: item.limit ?? 'L’envoi part immédiatement et est ajouté à l’historique du dossier.',
      tone: item.limit ? 'danger' : 'primary',
      confirmLabel: 'Envoyer',
      details: [
        { k: 'Débiteur', v: companyName(item.debtor) },
        { k: 'Créancier', v: companyName(item.creditor) },
        { k: 'Canal', v: REMINDER_LABELS[item.type] },
        { k: 'Objet', v: item.title },
      ],
      onConfirm: async () => {
        await put(item, { done: true });
        toast({ message: 'Relance envoyée.' });
      },
    });
  const remove = (item: Reminder) =>
    confirm({
      title: `Supprimer cette relance de ${companyName(item.debtor)} ?`,
      body: 'Elle sort de l’agenda ; l’historique du dossier garde la trace de sa suppression.',
      tone: 'danger',
      confirmLabel: 'Supprimer',
      details: [
        { k: 'Débiteur', v: companyName(item.debtor) },
        { k: 'Canal', v: REMINDER_LABELS[item.type] },
        { k: 'Date', v: `${frShort(item.date)}${item.time ? ` à ${item.time}` : ''}` },
        { k: 'Objet', v: item.title },
      ],
      onConfirm: async () => {
        await change(`/reminders/${item.id}`, { method: 'DELETE' });
        toast({ message: 'Relance supprimée.' });
      },
    });
  const point = async (item: Reminder) => {
    await put(item, { done: true });
    toast({ message: 'Échéance pointée.', undo: () => void put(item, { done: false }) });
  };
  /** « Appeler » and « Ouvrir » lead to a page; the others act here. */
  const pageOf = (item: Reminder) => ({ CALL: '/appels', COURT_DEADLINE: '/contentieux' })[item.type as string];
  const act = (item: Reminder) => (item.type === 'INSTALLMENT' ? void point(item) : send(item));
  const open = (item: Reminder) => item.caseId && void navigate(`/debiteurs/${item.caseId}`);

  const host = nativeHost();
  const line = { id: '', label: '' };
  /** A right click in the application: the menu of Windows or macOS. */
  const menu =
    host &&
    (async (item: Reminder) => {
      const free = !item.done && item.canAct;
      const page = pageOf(item);
      const asks = !page && item.type !== 'INSTALLMENT';
      const picked = await host.menu([
        { id: 'open', label: 'Ouvrir le dossier', off: !item.caseId },
        {
          id: 'act',
          label: item.type === 'COURT_DEADLINE' ? 'Ouvrir Contentieux' : `${ctaOf(item)}${asks ? '…' : ''}`,
          off: !free || (!!page && !!soonAt(page)),
        },
        line,
        { id: 'postpone', label: 'Reporter au lendemain', off: !free },
        { id: 'edit', label: 'Modifier', off: !ownedBy(item) },
        { id: 'remove', label: 'Supprimer…', off: !ownedBy(item) },
      ]);
      if (picked === 'open') open(item);
      else if (picked === 'act') {
        if (page) void navigate(page);
        else act(item);
      } else if (picked === 'postpone') await postpone(item);
      else if (picked === 'edit') onEdit(item);
      else if (picked === 'remove') remove(item);
    });
  /** The same on a day of the calendar. */
  const dayMenu =
    host &&
    (async (day: string, pick: { plan: () => void; hours: () => void }) => {
      const picked = await host.menu([
        { id: 'plan', label: 'Planifier une relance', off: day < today },
        { id: 'hours', label: 'Voir la journée heure par heure' },
      ]);
      if (picked === 'plan') pick.plan();
      else if (picked === 'hours') pick.hours();
    });
  return { postpone, move, remove, act, open, pageOf, menu, dayMenu, edit: onEdit };
}
export type ReminderActions = ReturnType<typeof useReminderActions>;
