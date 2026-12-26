import { useEffect, useState } from 'react';
import { askWith, type WithoutTcxAnswer } from '../../lib/links';
import { Sheet } from '../../ui/feedback';
import { Button, Txt } from '../../ui/kit';

/** The call cannot leave from 3CX: the line of the colleague is never taken without their answer. */
export function WithoutTcx() {
  const [asked, setAsked] = useState<{ installed: boolean; answer: (answer: WithoutTcxAnswer) => void } | null>(null);
  useEffect(
    () =>
      askWith(
        (installed) =>
          new Promise((answer) => {
            // A second call while the window is open: the first one is given up.
            setAsked((last) => {
              last?.answer('cancel');
              return { installed, answer };
            });
          }),
      ),
    [],
  );
  if (!asked) return null;
  const { installed, answer } = asked;
  const say = (chosen: WithoutTcxAnswer) => {
    setAsked(null);
    answer(chosen);
  };
  return (
    <Sheet
      title={installed ? '3CX n’a pas pris le numéro' : '3CX n’est pas installé'}
      onClose={() => say('cancel')}
      foot={
        <>
          <Button icon="external" label={installed ? 'Ouvrir 3CX' : 'Installer 3CX'} onPress={() => say('tcx')} />
          <Button look="secondary" icon="phone" label="Utiliser le téléphone" onPress={() => say('phone')} />
          <Button look="link" label="Annuler" onPress={() => say('cancel')} />
        </>
      }
    >
      <Txt color="text-2">
        Avec le téléphone, l’appel part de votre propre ligne : votre correspondant voit votre numéro, et 3CX ne garde aucune trace de l’appel.
      </Txt>
    </Sheet>
  );
}
