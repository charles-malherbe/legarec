import {
  BATCH_TEMPLATE_LABELS,
  batchTemplate,
  reminderPreview,
  sendingOutcome,
  skippedText,
  type CaseListItem,
  type ReminderPreview,
} from '@legarec/contracts';
import { api } from '../../lib/api';
import { debtorName, euros } from '../../lib/cases';
import { useChange } from '../../lib/data';
import { counted, isBigGroup, namesOf } from '../../lib/groups';
import { failureText, useConfirm, useToast } from '../../ui/feedback';

/** The group actions of « Débiteurs »: only what is on the screen and chosen is acted upon. */
export function useGroupActions(chosen: CaseListItem[], select: (ids: string[]) => void) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const ids = chosen.map((item) => item.id);
  const total = chosen.reduce((sum, item) => sum + item.amount, 0);
  const plural = chosen.length > 1 ? 's' : '';

  /** What the API would send to each case now, then the confirmation of exactly that (question 220). */
  const remind = async () => {
    let preview: ReminderPreview;
    try {
      preview = await api(reminderPreview, '/cases/reminders/preview', { method: 'POST', body: { ids } });
    } catch {
      return toast({ message: 'Les relances n’ont pas pu être préparées. Réessayez.', tone: 'danger' });
    }
    const items = preview.items.flatMap(({ id, template }) => (template ? [{ id, template }] : []));
    const out = preview.items.flatMap(({ id, reason }) => (reason ? [{ id, reason }] : []));
    const leftOut = skippedText({ queued: 0, skipped: out });
    if (!items.length) return toast({ message: `Aucune relance ne peut partir. ${leftOut}.`, tone: 'danger' });
    const levels = batchTemplate.options
      .map((template) => [template, items.filter((item) => item.template === template).length] as const)
      .filter(([, count]) => count > 0)
      .map(([template, count]) => `${count} ${BATCH_TEMPLATE_LABELS[template][count > 1 ? 1 : 0]}`)
      .join(', ');
    confirm({
      title: `Envoyer une relance à ${counted(items.length, 'débiteur')} ?`,
      body: 'Chaque débiteur reçoit par e-mail la relance indiquée ci-dessous, à l’adresse e-mail principale de son dossier (à défaut, sa première adresse non invalidée). Si un dossier a changé entre-temps, sa relance ne part pas et le motif est donné.',
      details: [
        {
          k: 'Débiteurs',
          v: chosen
            .filter((item) => items.some(({ id }) => id === item.id))
            .map(debtorName)
            .join(', '),
        },
        { k: 'Relances', v: levels },
        ...(leftOut ? [{ k: 'Laissés de côté', v: leftOut }] : []),
      ],
      confirmLabel: 'Envoyer les relances',
      onConfirm: async () => {
        const outcome = await change('/cases/reminders', { body: { items }, schema: sendingOutcome });
        const skipped = [...out, ...outcome.skipped];
        const left = skippedText({ queued: outcome.queued, skipped });
        const queued = outcome.queued > 0 ? `${counted(outcome.queued, 'relance')} en cours d’envoi.` : 'Aucune relance n’est partie.';
        toast({ message: left ? `${queued} ${left}.` : queued, tone: outcome.queued > 0 ? 'success' : 'danger' });
        // The cases left out stay selected: the colleague sees which ones.
        select(skipped.map((item) => item.id));
      },
    });
  };

  const litigate = () =>
    confirm({
      tone: 'danger',
      title: `Passer ${counted(chosen.length, 'dossier')} en contentieux ?`,
      body: 'Les relances amiables s’arrêtent. Quand le mandat du créancier exige son accord écrit, aucune étape qui engage des frais n’est possible avant que cet accord soit noté.',
      details: [
        { k: 'Débiteurs', v: chosen.map(debtorName).join(', ') },
        { k: 'Montant total', v: euros(total) },
      ],
      reasonLabel: 'Motif du passage en contentieux',
      confirmLabel: 'Passer en contentieux',
      check: {
        label: 'Accord écrit du créancier reçu',
        description: 'Pour les créanciers dont le mandat exige un accord écrit. Sans cette case, l’accord reste à noter dans Contentieux.',
      },
      onConfirm: async (reason, consentReceived) => {
        await change('/cases/litigation', { body: { ids, reason, consentReceived } });
        toast({ message: `${counted(chosen.length, 'dossier')} transmis au contentieux.` });
        select([]);
      },
    });

  /** Small, at once and undone by « Annuler »; a big group, after a confirmation. */
  const assign = (officerId: string, name: string) => {
    const before = chosen.map((item) => ({ id: item.id, officerId: item.officerId }));
    const giveBack = async () => {
      const groups = new Map<string, string[]>();
      for (const item of before) groups.set(item.officerId!, [...(groups.get(item.officerId!) ?? []), item.id]);
      try {
        for (const [previous, back] of groups) await change('/cases/assign', { body: { ids: back, officerId: previous } });
      } catch {
        toast({ tone: 'danger', message: 'L’attribution n’a pas pu être annulée. Vérifiez les dossiers.' });
      }
    };
    const run = async () => {
      await change('/cases/assign', { body: { ids, officerId } });
      select([]);
      toast({
        message: `${counted(before.length, 'dossier')} attribué${plural} à ${name}.`,
        // A case held by nobody cannot be given back to nobody.
        undo: before.every((item) => item.officerId) ? () => void giveBack() : undefined,
      });
    };
    if (!isBigGroup(before.length)) return void run().catch((error: unknown) => toast({ tone: 'danger', message: failureText(error) }));
    confirm({
      title: `Attribuer ${counted(chosen.length, 'dossier')} à ${name} ?`,
      body: 'Le changement de gestionnaire est noté dans l’historique de chaque dossier.',
      details: [
        { k: 'Débiteurs', v: namesOf(chosen.map(debtorName)) },
        { k: 'Nouveau gestionnaire', v: name },
      ],
      confirmLabel: 'Attribuer',
      onConfirm: run,
    });
  };
  return { remind, litigate, assign, total };
}
