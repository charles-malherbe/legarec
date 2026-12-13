import { formatDate, formatTime } from '@legarec/contracts';
import { FocusTrap, PinInput } from '@mantine/core';
import { useEffect, useId, useRef, useState } from 'react';
import { Alerte } from './Alerte';
import { titreDePage } from './AnnonceDePage';
import { Avatar } from './Avatar';
import { Bouton } from './Bouton';
import { Icone } from './Icone';
import { Marque } from './Marque';
import css from './EcranVerrouillage.module.css';

/** What the API answered to a code: opened, refused with the attempts left, or closed by the fifth wrong code. */
export type ReponseDeverrouillage = { ok: true } | { ok: false; attemptsLeft?: number; closed?: boolean };

export interface EcranVerrouillageProps {
  firstName: string;
  initials: string;
  /** When the session was locked (ISO 8601); by default, when this screen appeared. */
  lockedAt?: string;
  /** Sends the code; the session is opened again by the API alone. */
  onUnlock: (code: string) => Promise<ReponseDeverrouillage>;
  /** « Se déconnecter », and « Code oublié ? »: a real sign-out, back to the sign-in with the password. */
  onSignOut: () => void;
}

const LENGTH = 4;
/** Wrong codes before the session is closed (`docs/api.md`, « Écran de verrouillage »). */
const ATTEMPTS = 5;
const refusal = (answer: Exclude<ReponseDeverrouillage, { ok: true }>) =>
  answer.attemptsLeft === undefined
    ? 'Le code n’a pas pu être vérifié. Réessayez.'
    : `Code incorrect. ${answer.attemptsLeft} essai${answer.attemptsLeft > 1 ? 's' : ''} restant${answer.attemptsLeft > 1 ? 's' : ''} avant la déconnexion.`;
/** « 03 h 05 », as the other sentences of the portals write a time, never cut between its figures. */
const timeText = (iso: string) => formatTime(iso).replace(':', '\u00a0h\u00a0');

/**
 * Lock screen of the espace (12/12/2026): shown in place of the whole page, which is unmounted and whose data are
 * forgotten, down to the title of the tab. Four digits open the session again; they never stand for a proof of identity.
 * Laid out as the brand screens (13/12/2026): the navy of the sign-in, the brand in negative, a card with the person, the
 * time of the lock and the four digits. Aspect reworked on 13/12/2026 (`lot/ecran-verrouille-aspect`): the attempts told
 * before the first refusal, « Code oublié ? » as a link, « Se déconnecter » as a secondary button, the focus kept in the card.
 */
export function EcranVerrouillage({ firstName, initials, lockedAt, onUnlock, onSignOut }: EcranVerrouillageProps) {
  const id = useId();
  const ids = { title: `${id}-titre`, intro: `${id}-intro`, label: `${id}-code`, hint: `${id}-aide`, error: `${id}-erreur` };
  const [shownAt] = useState(() => new Date().toISOString());
  const at = lockedAt ?? shownAt;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A new field after each refusal: the digits typed are not left on screen.
  const [tries, setTries] = useState(0);
  const digits = useRef<HTMLDivElement>(null);
  // The tab keeps no title of the page left behind the lock (a debtor's name, for one).
  useEffect(() => {
    document.title = titreDePage('Espace verrouillé');
  }, []);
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
      <header className={css.brand} data-dark>
        <Marque size="lg" />
      </header>
      {/* Nothing else is left on the page: Tab goes round the card, from the code to « Se déconnecter ». */}
      <FocusTrap active>
        <main className={css.panel} aria-labelledby={ids.title}>
          <div className={css.intro}>
            <span className={css.avatar}>
              <Avatar title={firstName} initials={initials} size={48} />
              <span aria-hidden className={css.badge}>
                <Icone icon="lock" size={12} stroke={2.5} />
              </span>
            </span>
            <h1 id={ids.title}>Espace verrouillé</h1>
            <p id={ids.intro} className={css.greeting}>
              Bonjour {firstName}. Saisissez votre code de verrouillage à 4 chiffres pour reprendre là où vous en étiez.
            </p>
            <p className={css.when}>
              <Icone icon="clock" size={14} />
              <span>
                Verrouillé le <time dateTime={at}>{`${formatDate(at)} à ${timeText(at)}`}</time>
              </span>
            </p>
          </div>
          <form
            className={css.form}
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              const code = String(new FormData(event.currentTarget).get('code') ?? '');
              if (code.length === LENGTH) {
                void unlock(code);
                return;
              }
              // Not four digits yet: said, and the first empty box takes the focus.
              setError(`Saisissez les ${LENGTH} chiffres de votre code.`);
              [...(digits.current?.querySelectorAll('input') ?? [])].find((input) => !input.value)?.focus();
            }}
          >
            <span id={ids.label} className={css.label}>
              Code de verrouillage
            </span>
            <PinInput
              key={tries}
              unstyled
              length={LENGTH}
              type="number"
              mask
              oneTimeCode={false}
              autoFocus
              name="code"
              // An empty box shows nothing: no « ○ » read aloud four times.
              placeholder=""
              rootRef={digits}
              aria-labelledby={ids.label}
              aria-describedby={error ? ids.error : `${ids.intro} ${ids.hint}`}
              error={!!error}
              classNames={{ root: css.pin, pinInput: css.cell, input: css.digit }}
              disabled={busy}
              onComplete={(code) => void unlock(code)}
              getInputProps={(index) => ({ 'aria-label': `Chiffre ${index + 1} du code de verrouillage` })}
            />
            {error ? (
              <div id={ids.error} className={css.error}>
                <Alerte tone="danger" text={error} />
              </div>
            ) : (
              <p id={ids.hint} className={css.hint}>
                <Icone icon="info" size={14} />
                <span>Après {ATTEMPTS} codes incorrects, la session se ferme.</span>
              </p>
            )}
            <Bouton type="submit" size="lg" full label="Déverrouiller" loading={busy} />
          </form>
          <div className={css.other}>
            <p>
              Code oublié ? <Bouton variant="link" size="sm" label="Reconnectez-vous avec votre mot de passe" onPress={onSignOut} />
            </p>
            <Bouton variant="secondary" full icon="logout" label="Se déconnecter" onPress={onSignOut} />
          </div>
        </main>
      </FocusTrap>
    </div>
  );
}
