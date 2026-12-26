import { checkedPhone } from '@legarec/contracts';
import { useState } from 'react';
import { call } from '../../lib/links';
import { Button, Card, Field, Txt } from '../../ui/kit';

/** « Composer un numéro », once the queue is empty, as on the web portal: no case is attached to it, so nothing is noted. */
export function Dialler() {
  const [number, setNumber] = useState('');
  const [refused, setRefused] = useState(false);
  const dial = () => {
    const known = checkedPhone(number);
    setRefused(!known);
    if (known) void call(number);
  };
  return (
    <Card title="Composer un numéro">
      <Field
        label="Numéro à appeler"
        value={number}
        keyboardType="phone-pad"
        maxLength={24}
        error={refused ? 'Saisissez un numéro complet, par exemple 06 12 34 56 78.' : undefined}
        onChangeText={(next) => {
          setRefused(false);
          setNumber(next);
        }}
      />
      <Button icon="phone" label="Appeler" onPress={dial} />
      <Txt kind="small">Cet appel n’est noté dans aucun dossier. Pour garder une trace, utilisez « Ajouter une note » sur la page du débiteur.</Txt>
    </Card>
  );
}
