import { formatDate, formatTime } from '@legarec/contracts';
import { FocusTrap } from '@mantine/core';
import { useEffect, useId, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { titreDePage } from './AnnonceDePage';
import { Avatar } from './Avatar';
import { Bouton } from './Bouton';
import { Icone } from './Icone';
import { Marque } from './Marque';
import { PORTAILS } from './PageConnexion';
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
const dayText = (time: number) => {
  const day = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' }).format(time);
  return day.charAt(0).toUpperCase() + day.slice(1);
};
/** « il y a moins d’une minute », « il y a 27 min », « il y a 1 h 05 »: how long ago the espace was locked. */
const sinceText = (from: string, now: number) => {
  const minutes = Math.max(0, Math.floor((now - Date.parse(from)) / 60_000));
  if (minutes < 1) return 'il y a moins d’une minute';
  if (minutes < 60) return `il y a ${minutes}\u00a0min`;
  const rest = minutes % 60;
  return `il y a ${Math.floor(minutes / 60)}\u00a0h${rest ? `\u00a0${String(rest).padStart(2, '0')}` : ''}`;
};

/**
 * The time, again at each new minute and when the tab is shown again (a hidden tab slows its timers): the clock and
 * « il y a 27 min » follow it, without a word to screen readers.
 */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let timer = 0;
    const tick = () => {
      setNow(Date.now());
      timer = window.setTimeout(tick, 60_000 - (Date.now() % 60_000));
    };
    timer = window.setTimeout(tick, 60_000 - (Date.now() % 60_000));
    const shown = () => {
      if (document.visibilityState === 'visible') setNow(Date.now());
    };
    document.addEventListener('visibilitychange', shown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', shown);
    };
  }, []);
  return now;
}

/**
 * Lock screen of the espace (12/12/2026): shown in place of the whole page, which is unmounted and whose data are
 * forgotten, down to the title of the tab. Four digits open the session again; they never stand for a proof of identity.
 * Laid out as the brand screens (13/12/2026; 14/12/2026, `lot/ecran-verrouille-14-12`): the navy of the sign-in all
 * around and, on a wide screen, the brand, the time and the date on the left as on the sign-in page, the card on the
 * right; on a phone, the brand and the time in a thin band, the card at once under it, so that the four boxes stay in view
 * above the keyboard. The card: the person, the time of the lock and how long ago, the four digits, the ways out.
 */
export function EcranVerrouillage({ firstName, initials, lockedAt, onUnlock, onSignOut }: EcranVerrouillageProps) {
  const id = useId();
  const ids = {
    title: `${id}-titre`,
    intro: `${id}-intro`,
    label: `${id}-code`,
    hint: `${id}-aide`,
    busy: `${id}-verification`,
    error: `${id}-erreur`,
  };
  const [shownAt] = useState(() => new Date().toISOString());
  const at = lockedAt ?? shownAt;
  const now = useNow();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What is typed, read by the events at once, before the screen is drawn again.
  const typed = useRef('');
  const sending = useRef(false);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  // The box that takes the next digit: the first empty one, the last one once the four are typed.
  const next = (length: number) => Math.min(length, LENGTH - 1);
  const focus = (index: number) => boxes.current[index]?.focus();
  const write = (value: string) => {
    typed.current = value;
    setCode(value);
  };
  // The tab keeps no title of the page left behind the lock (a debtor's name, for one).
  useEffect(() => {
    document.title = titreDePage('Espace verrouillé');
  }, []);
  const unlock = async (value: string) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    let answer: ReponseDeverrouillage;
    try {
      answer = await onUnlock(value);
    } catch {
      answer = { ok: false };
    }
    sending.current = false;
    setBusy(false);
    if (answer.ok) return;
    setError(answer.closed ? 'Trop de codes incorrects : votre session est fermée. Reconnectez-vous.' : refusal(answer));
    // The digits typed are not left on screen; the first box takes the next try.
    write('');
    focus(0);
  };
  /** Digits typed or pasted, after those already there: the fourth sends the code. */
  const add = (text: string) => {
    const digits = text.replace(/\D/gu, '');
    if (!digits || sending.current) return;
    const value = (typed.current + digits).slice(0, LENGTH);
    write(value);
    focus(next(value.length));
    if (value.length === LENGTH) void unlock(value);
  };
  /** Retour arrière: the last digit goes, and its box takes the focus again. */
  const removeLast = () => {
    if (!typed.current || sending.current) return;
    const value = typed.current.slice(0, -1);
    write(value);
    focus(next(value.length));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Backspace' || event.key === 'Delete') {
      event.preventDefault();
      removeLast();
    }
  };
  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    // A code copied with its spaces or in a sentence (« 25 80 », « Code : 2580 »): its digits only.
    add(event.clipboardData.getData('text'));
  };
  const describedBy = error ? ids.error : `${ids.intro} ${busy ? ids.busy : ids.hint}`;
  return (
    <div data-brand className={css.root}>
      <header className={css.side} data-dark>
        <Marque size="lg" />
        <div className={css.moment}>
          <span className={css.kicker}>{PORTAILS.espace.kicker}</span>
          <p className={css.clock}>
            <time dateTime={new Date(now).toISOString()}>{timeText(new Date(now).toISOString())}</time>
          </p>
          <p className={css.today}>{dayText(now)}</p>
        </div>
      </header>
      {/* Nothing else is left on the page: Tab goes round the card, from the code to « Se déconnecter ». */}
      <FocusTrap active>
        <main className={css.panel} aria-labelledby={ids.title}>
          <div className={css.intro}>
            <div className={css.head}>
              <span className={css.avatar}>
                <Avatar title={firstName} initials={initials} size={48} />
                <span aria-hidden className={css.badge}>
                  <Icone icon="lock" size={12} stroke={2.5} />
                </span>
              </span>
              <div className={css.titles}>
                <h1 id={ids.title}>Espace verrouillé</h1>
                <p className={css.when}>
                  Verrouillé le <time dateTime={at}>{`${formatDate(at)} à ${timeText(at)}`}</time>, <span className={css.since}>{sinceText(at, now)}</span>
                </p>
              </div>
            </div>
            <p id={ids.intro} className={css.greeting}>
              Bonjour {firstName}. Saisissez votre code de verrouillage à <span className={css.nowrap}>4 chiffres</span> pour reprendre là où vous en étiez.
            </p>
          </div>
          <form
            className={css.form}
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (sending.current) return;
              if (typed.current.length === LENGTH) {
                void unlock(typed.current);
                return;
              }
              // Not four digits yet: said, and the first empty box takes the focus.
              setError(`Saisissez les ${LENGTH} chiffres de votre code.`);
              focus(next(typed.current.length));
            }}
          >
            <span id={ids.label} className={css.label}>
              Code de verrouillage
            </span>
            {/* Four boxes, a single stop for Tab: the one that takes the next digit. Typing goes to the next box, Retour
                arrière back to the one before, a paste fills them; the fourth digit sends the code. */}
            <div role="group" aria-labelledby={ids.label} aria-describedby={describedBy} className={css.pin} data-busy={busy || undefined}>
              {Array.from({ length: LENGTH }, (_, index) => (
                <span key={index} className={css.cell} data-filled={code[index] ? true : undefined}>
                  <input
                    ref={(element) => {
                      boxes.current[index] = element;
                    }}
                    className={css.digit}
                    // Never shown, never kept by the browser, the keypad of the digits on a phone.
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    aria-label={`Chiffre ${index + 1} du code de verrouillage`}
                    aria-invalid={error ? true : undefined}
                    tabIndex={index === next(code.length) ? 0 : -1}
                    // The screen is there for this field alone.
                    autoFocus={index === 0}
                    readOnly={busy}
                    value={code[index] ?? ''}
                    onFocus={(event) => {
                      // A box chosen out of turn gives the focus to the one that takes the next digit.
                      const turn = next(typed.current.length);
                      if (index !== turn) focus(turn);
                      else event.currentTarget.select();
                    }}
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      // Emptied by the keyboard of a phone, which may send no « Retour arrière »: as one.
                      if (!value) removeLast();
                      else add(value.replace(typed.current[index] ?? '', ''));
                    }}
                    onKeyDown={onKeyDown}
                    onPaste={onPaste}
                  />
                </span>
              ))}
            </div>
            {/* Under the boxes, the line that goes with them: the rule before a refusal, the check under way (said in a
                region that stays on the page, so that it is read each time), then the refusal and the attempts left. */}
            <div className={css.message}>
              <div aria-live="polite">
                {error ? null : busy ? (
                  <p id={ids.busy} className={css.hint}>
                    <Icone icon="clock" size={14} />
                    <span>Vérification du code…</span>
                  </p>
                ) : (
                  <p id={ids.hint} className={css.hint}>
                    <Icone icon="info" size={14} />
                    <span>Après {ATTEMPTS} codes incorrects, la session se ferme.</span>
                  </p>
                )}
              </div>
              {error && (
                <p id={ids.error} role="alert" className={css.error}>
                  <Icone icon="x-circle" size={16} />
                  <span>{error}</span>
                </p>
              )}
            </div>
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
