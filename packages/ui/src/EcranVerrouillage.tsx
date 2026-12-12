import { PinInput } from '@mantine/core';
import { useState } from 'react';
import { Alerte } from './Alerte';
import { Avatar } from './Avatar';
import { Bouton } from './Bouton';
import { Embleme } from './Embleme';
import css from './EcranVerrouillage.module.css';
import page from './PageConnexion.module.css';

/** What the API answered to a code: opened, refused with the attempts left, or closed by the fifth wrong code. */
export type ReponseDeverrouillage = { ok: true } | { ok: false; attemptsLeft?: number; closed?: boolean };

export interface EcranVerrouillageProps {
  firstName: string;
  initials: string;
  /** Sends the code; the session is opened again by the API alone. */
  onUnlock: (code: string) => Promise<ReponseDeverrouillage>;
  /** « Changer d'utilisateur »: a real sign-out. */
  onSwitchUser: () => void;
}

const refusal = (answer: Exclude<ReponseDeverrouillage, { ok: true }>) =>
  answer.attemptsLeft === undefined
    ? 'Le code n’a pas pu être vérifié. Réessayez.'
    : `Code incorrect. ${answer.attemptsLeft} essai${answer.attemptsLeft > 1 ? 's' : ''} restant${answer.attemptsLeft > 1 ? 's' : ''} avant la déconnexion.`;

/**
 * Lock screen of the espace (12/12/2026): shown in place of the whole page, which is unmounted and whose data are
 * forgotten. Four digits open the session again; they never stand for a proof of identity.
 */
export function EcranVerrouillage({ firstName, initials, onUnlock, onSwitchUser }: EcranVerrouillageProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A new field after each refusal: the digits typed are not left on screen.
  const [tries, setTries] = useState(0);
  const unlock = async (code: string) => {
    setBusy(true);
    setError(null);
    try {
      const answer = await onUnlock(code);
      if (answer.ok) return;
      setError(answer.closed ? 'Trop de codes incorrects : votre session est fermée. Reconnectez-vous.' : refusal(answer));
      setTries((count) => count + 1);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div data-brand className={css.root}>
      <main className={css.panel} aria-labelledby="verrouillage-titre">
        <Embleme size={48} />
        <Avatar title={firstName} initials={initials} size={48} />
        <div className={page.heading}>
          <h1 id="verrouillage-titre">Espace verrouillé</h1>
          <p>Bonjour {firstName}. Saisissez votre code de verrouillage à 4 chiffres pour reprendre là où vous en étiez.</p>
        </div>
        <form
          className={css.form}
          onSubmit={(event) => {
            event.preventDefault();
            const code = String(new FormData(event.currentTarget).get('code') ?? '');
            if (code.length === 4) void unlock(code);
          }}
        >
          <PinInput
            key={tries}
            unstyled
            length={4}
            type="number"
            mask
            oneTimeCode={false}
            autoFocus
            name="code"
            aria-label="Code de verrouillage"
            classNames={{ root: css.pin, input: page.pinInput }}
            disabled={busy}
            onComplete={(code) => void unlock(code)}
            getInputProps={(index) => ({ 'aria-label': `Chiffre ${index + 1} du code de verrouillage` })}
          />
          <div role="status" aria-live="polite" className={css.live}>
            {error && <Alerte tone="danger" text={error} />}
          </div>
          <Bouton type="submit" size="lg" full label="Déverrouiller" loading={busy} />
        </form>
        <Bouton variant="link" size="sm" label="Changer d’utilisateur" onPress={onSwitchUser} />
      </main>
    </div>
  );
}
