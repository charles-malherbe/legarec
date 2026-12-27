import { caseNote, companyName, DISPUTE_LIFT_REASONS, HOLD_REASONS, type CaseDetail, type DisputeLiftReason, type HoldReason } from '@legarec/contracts';
import { useState } from 'react';
import { useChange } from '../../lib/data';
import { Sheet, useConfirm, useToast } from '../../ui/feedback';
import { Select, Toggle } from '../../ui/forms';
import { Button, Field, Problem } from '../../ui/kit';
import { failureText } from '../../ui/feedback';
import { caseOf, type SheetProps } from './shared';

const choices = <T extends string>(values: readonly T[]) => values.map((value) => ({ value, label: value }));
/** The statuses a case is held from: a dispute of the whole case, a litigation, a procedure or a closed case holds it already. */
export const canHold = (data: CaseDetail) =>
  data.canAct &&
  (['NEW', 'OVERDUE', 'REMINDER', 'FORMAL_NOTICE', 'PROMISE', 'PLAN', 'UNREACHABLE'].includes(data.status) || (data.status === 'DISPUTE' && !data.disputeHeld));

export function HoldSheet({ data, onClose }: SheetProps) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [reason, setReason] = useState<HoldReason>(HOLD_REASONS[0]);
  const hold = () =>
    confirm({
      title: 'Suspendre ce dossier ?',
      body: 'Les relances, les rappels d’échéance, les liens de paiement et les campagnes d’appels s’arrêtent jusqu’à la reprise. La suspension et son motif sont ajoutés à l’historique du dossier, et le créancier voit « Suspendu » dans son espace.',
      confirmLabel: 'Suspendre le dossier',
      details: [
        { k: 'Dossier', v: caseOf(data) },
        { k: 'Créancier', v: companyName(data.creditor) },
        { k: 'Motif', v: reason },
        { k: 'Nouveau statut', v: 'Suspendu' },
      ],
      onConfirm: async () => {
        await change(`/cases/${data.id}/hold`, { body: { reason } });
        toast({ message: 'Dossier suspendu à la demande du créancier.' });
        onClose();
      },
    });
  return (
    <Sheet title="Suspendre à la demande du créancier" onClose={onClose} foot={<Button label="Suspendre le dossier" onPress={hold} />}>
      <Select label="Motif" value={reason} options={choices(HOLD_REASONS)} onChange={setReason} />
    </Sheet>
  );
}

/** « Reprendre le recouvrement » of a case held for its creditor. */
export function useResume(data: CaseDetail) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  return () =>
    confirm({
      title: 'Reprendre le recouvrement ?',
      body: 'Le dossier retrouve le statut qu’il avait avant la suspension : les relances reprennent selon le scénario.',
      confirmLabel: 'Reprendre le recouvrement',
      details: [
        { k: 'Dossier', v: caseOf(data) },
        { k: 'Créancier', v: companyName(data.creditor) },
      ],
      onConfirm: async () => {
        await change(`/cases/${data.id}/hold/lift`);
        toast({ message: 'Recouvrement repris.' });
      },
    });
}

export function DisputeSheet({ data, onClose }: SheetProps) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [reason, setReason] = useState<DisputeLiftReason>(DISPUTE_LIFT_REASONS[0]);
  const lift = () =>
    confirm({
      title: 'Lever la contestation ?',
      body: 'Le dossier revient « En relance » : les relances, les rappels d’échéance et les liens de paiement reprennent selon le scénario. La levée et son motif sont ajoutés à l’historique du dossier.',
      confirmLabel: 'Lever la contestation',
      details: [
        { k: 'Dossier', v: caseOf(data) },
        { k: 'Motif', v: reason },
        { k: 'Nouveau statut', v: 'En relance' },
      ],
      onConfirm: async () => {
        await change(`/cases/${data.id}/dispute/lift`, { body: { reason } });
        toast({ message: 'Contestation levée : le dossier est de nouveau en relance.' });
        onClose();
      },
    });
  return (
    <Sheet title="Lever la contestation" onClose={onClose} foot={<Button label="Lever la contestation" onPress={lift} />}>
      <Select label="Motif" value={reason} options={choices(DISPUTE_LIFT_REASONS)} onChange={setReason} />
    </Sheet>
  );
}

/** A line of the history is never taken back: one the creditor reads is confirmed. */
export function NoteSheet({ data, onClose }: SheetProps) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [text, setText] = useState('');
  const [visibleToCreditor, setVisible] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const parsed = caseNote.safeParse({ text, visibleToCreditor });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message);
    setError(undefined);
    const save = async () => {
      await change(`/cases/${data.id}/notes`, { body: parsed.data });
      toast({ message: visibleToCreditor ? 'Note ajoutée : le créancier peut la lire.' : 'Note ajoutée à l’historique.' });
      onClose();
    };
    if (visibleToCreditor)
      return confirm({
        title: 'Ajouter cette note visible du créancier ?',
        body: 'Le créancier la lit tout de suite dans son espace, puis dans son rapport mensuel. Elle ne peut plus être modifiée ni retirée.',
        details: [
          { k: 'Créancier', v: companyName(data.creditor) },
          { k: 'Note', v: parsed.data.text.length > 200 ? `${parsed.data.text.slice(0, 200)}…` : parsed.data.text },
        ],
        confirmLabel: 'Ajouter la note',
        onConfirm: save,
      });
    setBusy(true);
    setFailed('');
    try {
      await save();
    } catch (failure) {
      setFailed(failureText(failure));
      setBusy(false);
    }
  };
  return (
    <Sheet title="Ajouter une note" busy={busy} onClose={onClose} foot={<Button label="Ajouter la note" busy={busy} onPress={() => void submit()} />}>
      <Field
        label="Note"
        help={visibleToCreditor ? 'Visible de l’équipe et du créancier.' : 'Visible de l’équipe seulement, jamais du créancier.'}
        multiline
        autoFocus
        value={text}
        error={error}
        onChangeText={setText}
      />
      <Toggle
        label="Visible aussi du créancier"
        description="Affichée dans son espace et dans son rapport mensuel, avec la date et la référence du dossier, sans votre nom."
        value={visibleToCreditor}
        onChange={setVisible}
      />
      {!!failed && <Problem text={failed} />}
    </Sheet>
  );
}
