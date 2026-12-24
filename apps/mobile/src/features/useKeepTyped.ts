import { router, usePreventRemove } from 'expo-router';
import { useState } from 'react';
import { useConfirm } from '../ui/feedback';

/** « Retour » asks before it loses what was typed. Gives the way out once it is sent or saved: nothing is asked then. */
export function useKeepTyped(typed: boolean): () => void {
  const confirm = useConfirm();
  const [left, setLeft] = useState(false);
  const release = usePreventRemove(typed && !left, ({ repeat }) =>
    confirm({
      title: 'Quitter sans terminer ?',
      body: 'Ce que vous avez saisi n’est pas enregistré et sera perdu.',
      tone: 'danger',
      confirmLabel: 'Quitter',
      cancelLabel: 'Continuer la saisie',
      onConfirm: () => {
        setLeft(true);
        repeat();
      },
    }),
  );
  return () => {
    setLeft(true);
    release();
    router.back();
  };
}
