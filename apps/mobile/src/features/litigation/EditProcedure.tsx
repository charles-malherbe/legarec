import type { LitigationCase } from '@legarec/contracts';
import { useState } from 'react';
import { useChange } from '../../lib/data';
import { explained } from '../../lib/refusals';
import { failureText, Sheet, useToast } from '../../ui/feedback';
import { Button, Field, Problem } from '../../ui/kit';
import { REFUSALS } from './procedure';

/** Court and partner, typed freely by whoever acts on the case. */
export function EditProcedure({ item, onClose }: { item: LitigationCase; onClose: () => void }) {
  const change = useChange();
  const toast = useToast();
  const [court, setCourt] = useState(item.court);
  const [partnerName, setPartnerName] = useState(item.partnerName);
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const next = { court: court.trim(), partnerName: partnerName.trim() };
  const put = (values: typeof next, version: number) => change(`/litigation/${item.id}`, { method: 'PUT', body: { ...values, version } });
  const save = async () => {
    setBusy(true);
    setFailed('');
    try {
      await explained(put(next, item.version), (reason) => `Rien n’a été enregistré : ${reason}.`, REFUSALS);
    } catch (error) {
      setFailed(failureText(error));
      return setBusy(false);
    }
    onClose();
    toast({
      message: 'Juridiction et intervenant enregistrés.',
      // Each save adds one to the version: undoing writes the former values on the next one.
      undo: () =>
        void put({ court: item.court, partnerName: item.partnerName }, item.version + 1).catch(() =>
          toast({ message: 'L’annulation n’a pas abouti : la fiche a changé entre-temps.', tone: 'danger' }),
        ),
    });
  };
  return (
    <Sheet
      title="Suivi de la procédure"
      busy={busy}
      onClose={onClose}
      foot={
        <Button label="Enregistrer" busy={busy} disabled={next.court === item.court && next.partnerName === item.partnerName} onPress={() => void save()} />
      }
    >
      <Field label="Juridiction (facultatif)" maxLength={200} value={court} onChangeText={setCourt} />
      <Field label="Intervenant (facultatif)" help="Avocat ou commissaire de justice" maxLength={200} value={partnerName} onChangeText={setPartnerName} />
      {!!failed && <Problem text={failed} />}
    </Sheet>
  );
}
