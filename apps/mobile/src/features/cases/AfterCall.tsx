import { callsData, type CaseDetail } from '@legarec/contracts';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useApi } from '../../lib/data';
import { call } from '../../lib/links';
import { Sheet } from '../../ui/feedback';
import { Button } from '../../ui/kit';
import type { Panel } from './Actions';
import { nameOf } from './shared';

/** Hands the number to 3CX or to the phone, then tells when the person comes back from it: Android says nothing of the call itself. */
export function useCallBack() {
  const [back, setBack] = useState(false);
  const step = useRef<'none' | 'dialling' | 'away'>('none');
  useEffect(() => {
    const watch = AppState.addEventListener('change', (state) => {
      if (state === 'background' && step.current === 'dialling') step.current = 'away';
      if (state !== 'active' || step.current !== 'away') return;
      step.current = 'none';
      setBack(true);
    });
    return () => watch.remove();
  }, []);
  return {
    back,
    forget: () => setBack(false),
    dial: (phone: string) => {
      step.current = 'dialling';
      void call(phone).then((left) => {
        // Given up, or gone to install 3CX: coming back is not the end of a call.
        if (!left) step.current = 'none';
      });
    },
  };
}

/** Back from the call: its result is written while it is fresh. Closing the window writes nothing. */
export function AfterCall({ data, onClose, open }: { data: CaseDetail; onClose: () => void; open: (panel: Panel) => void }) {
  // The sheet of a call exists for the debtors to call today only.
  const listed = useApi(callsData, '/calls').data?.targets.some((item) => item.caseId === data.id && !item.doneOutcome);
  const choose = (then: () => void) => () => {
    onClose();
    then();
  };
  return (
    <Sheet title="Noter l’appel ?" description={nameOf(data)} onClose={onClose}>
      {listed && (
        <Button icon="phone" label="Remplir la fiche d’appel" onPress={choose(() => router.push({ pathname: '/appels/[id]', params: { id: data.id } }))} />
      )}
      <Button look={listed ? 'secondary' : 'primary'} icon="note" label="Ajouter une note" onPress={choose(() => open('note'))} />
      <Button look="secondary" icon="calendar" label="Proposer un échéancier" onPress={choose(() => open('plan'))} />
      <Button look="secondary" icon="euro" label="Enregistrer un paiement" onPress={choose(() => open('payment'))} />
      <Button look="link" label="Rien à noter" onPress={onClose} />
    </Sheet>
  );
}
