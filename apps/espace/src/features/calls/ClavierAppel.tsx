import { checkedPhone, formatPhone } from '@legarec/contracts';
import { startCall } from '@legarec/platform';
import { Bouton, Carte, ChampTelephone, useShortcut } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useId, useState, type FormEvent } from 'react';
import css from './ClavierAppel.module.css';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '+', '0'];
const LONGEST = 24;
/** A whole number is written as the firm writes it (« 06 12 34 56 78 »), one still being typed is left as it is. */
const written = (value: string) => (checkedPhone(value) ? (formatPhone(value) ?? value) : value);

/**
 * A number to call that is in no case (22/12/2026): typed, or dialled on the keys, then handed to the 3CX app as every
 * call. No case is attached to it, so nothing is noted: the page of the debtor is the place for that, and the card says so.
 */
export function ClavierAppel({ down, bare }: { down: boolean; /** Within a card already. */ bare?: boolean }) {
  const fieldId = useId();
  const [number, setNumber] = useState('');
  const [refused, setRefused] = useState(false);
  const change = (next: string) => {
    setRefused(false);
    setNumber(next.replace(/[^\d+ ().-]/gu, '').slice(0, LONGEST));
  };
  const press = (key: string) => change(written(number + key));
  const erase = () => change(number.trimEnd().slice(0, -1).trimEnd());
  const call = (event: FormEvent) => {
    event.preventDefault();
    if (down) return;
    if (checkedPhone(number)) startCall(number);
    else setRefused(true);
  };
  // The keyboard dials from anywhere on the page; the field then takes the focus, and Enter calls.
  useShortcut((event) => {
    if (/^[\d+]$/u.test(event.key)) press(event.key);
    else if (event.key === 'Backspace' && number) erase();
    else return;
    event.preventDefault();
    document.getElementById(fieldId)?.focus();
  });
  const form = (
    <form className={layout.stack} onSubmit={call} noValidate>
      <ChampTelephone
        free
        fieldId={fieldId}
        label="Numéro à appeler"
        size="lg"
        autocomplete="off"
        value={number}
        onChange={change}
        error={refused ? 'Saisissez un numéro complet, par exemple 06 12 34 56 78.' : undefined}
      />
      <div role="group" aria-label="Clavier téléphonique" className={css.keys}>
        {KEYS.map((key) => (
          <Bouton key={key} variant="secondary" size="lg" label={key} onPress={() => press(key)} />
        ))}
        <Bouton variant="secondary" size="lg" icon="arrow-left" iconOnly label="Effacer le dernier chiffre" disabled={!number} onPress={erase} />
      </div>
      <Bouton type="submit" label="Appeler" icon="phone" disabled={down} title={down ? '3CX est injoignable : appelez depuis votre téléphone.' : undefined} />
      <span className={layout.hint}>
        Cet appel n’est noté dans aucun dossier. Pour garder une trace, utilisez « Ajouter une note » sur la page du débiteur.
      </span>
    </form>
  );
  if (bare) return form;
  return (
    <Carte title="Composer un numéro" description="L’appel part de votre application 3CX.">
      {form}
    </Carte>
  );
}
