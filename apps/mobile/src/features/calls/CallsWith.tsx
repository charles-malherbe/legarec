import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { callsWith, chooseCallsWith, hasTcx, installTcx, knowsTcx, openTcx, type CallsWith } from '../../lib/links';
import { failureText, useToast } from '../../ui/feedback';
import { Select } from '../../ui/forms';
import { Button, Card, Notice, Txt } from '../../ui/kit';

const WAYS = [
  { value: 'tcx' as const, label: '3CX', hint: 'Votre ligne professionnelle' },
  { value: 'phone' as const, label: 'Téléphone de l’appareil', hint: 'Votre correspondant voit le numéro de ce téléphone' },
];

/** Whether 3CX is on the phone, asked again on the way back from the Play Store. */
export function useTcx() {
  const [there, setThere] = useState(hasTcx);
  useEffect(() => {
    const watch = AppState.addEventListener('change', (state) => {
      if (state === 'active') setThere(hasTcx());
    });
    return () => watch.remove();
  }, []);
  return there;
}

/** « Mon compte » › Préférences: which application calls, on this phone. */
export function CallsWithCard() {
  const toast = useToast();
  const there = useTcx();
  const [choice, setChoice] = useState<CallsWith | ''>('');
  useEffect(() => void callsWith().then(setChoice), []);
  if (!knowsTcx) return null;
  const choose = async (next: CallsWith) => {
    try {
      await chooseCallsWith(next);
      setChoice(next);
      toast({ message: 'Préférence enregistrée sur ce téléphone.' });
    } catch (error) {
      toast({ tone: 'danger', message: failureText(error) });
    }
  };
  return (
    <Card title="Appels">
      <Select label="Appeler avec" value={choice} options={WAYS} onChange={(next) => void choose(next)} />
      {choice === 'phone' ? (
        <Notice tone="warning" text="Vos appels partent de votre propre ligne : votre correspondant voit votre numéro, et 3CX n’en garde aucune trace." />
      ) : there ? (
        <Txt color="text-2">Le numéro s’affiche dans 3CX ; l’appel part quand vous l’y confirmez.</Txt>
      ) : (
        <Notice tone="warning" text="3CX n’est pas installé sur ce téléphone. Installez-le, puis connectez-y votre poste." />
      )}
      {there ? (
        <Button look="secondary" icon="external" label="Ouvrir 3CX" onPress={() => void openTcx()} />
      ) : (
        <Button look="secondary" icon="external" label="Installer 3CX" onPress={() => void installTcx()} />
      )}
    </Card>
  );
}
