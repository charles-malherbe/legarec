import { formatDate } from '@legarec/contracts';
import { PiegeFocus } from './hooks';
import { Input } from './shadcn/input';
import { useEffect, useId, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react';
import { titreDePage } from './AnnonceDePage';
import { Avatar } from './Avatar';
import { Bouton } from './Bouton';
import { Icone } from './Icone';
import { CadreMarine, timeText, useNow } from './CadreMarine';
import cadre from './CadreMarine.module.css';
import css from './EcranVerrouillage.module.css';

/** What the API answered to a code: opened, refused with the attempts left, or closed by the fifth wrong code. */
export type ReponseDeverrouillage = { ok: true } | { ok: false; attemptsLeft?: number; closed?: boolean };

export interface EcranVerrouillageProps {
  firstName: string;
  initials: string;
  /** When the session was locked (ISO 8601); by default, when this screen appeared. */
  lockedAt?: string;
  /** Between the date and the card, on the navy: numbers alone, never a name nor an amount (27/12/2026, desktop application). */
  figures?: ReactNode;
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
/** The day of an instant in Paris, to tell a lock of today from an older one. */
const dayOf = (time: number | string) => formatDate(new Date(time).toISOString());
/**
 * The digit of a key: what it types, else its place on the keyboard. The top row of a French keyboard types « é » or « ( »
 * without Maj, and the keypad moves the caret without Verr. Num.: both hold a digit, the only thing asked here.
 */
const digitOf = (event: { key: string; code: string; ctrlKey: boolean; altKey: boolean; metaKey: boolean; repeat: boolean }) => {
  if (event.ctrlKey || event.altKey || event.metaKey || event.repeat) return null;
  return /^\d$/u.test(event.key) ? event.key : (/^(?:Digit|Numpad)(\d)$/u.exec(event.code)?.[1] ?? null);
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
 * Lock screen of the espace (12/12/2026): shown in place of the whole page, which is unmounted and whose data are
 * forgotten, down to the title of the tab. Four digits open the session again; they never stand for a proof of identity.
 * Laid out as the brand screens (13/12/2026): the navy of the sign-in all around and one column in the middle (26/12/2026):
 * the brand, the time and the date, the card, then the ways out; on a phone, the brand and the time in a thin band, the card
 * at once under it, so that the four boxes stay in view above the keyboard. The card: the person, the time of the lock and
 * how long ago, the four digits. No button (27/12/2026): the fourth digit sends the code, as the lock screen of a computer.
 */
export function EcranVerrouillage({ firstName, initials, lockedAt, figures, onUnlock, onSignOut }: EcranVerrouillageProps) {
  const id = useId();
  const ids = {
    title: `${id}-titre`,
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
    const digit = digitOf(event);
    if (digit) {
      event.preventDefault();
      add(digit);
    } else if (event.key === 'Backspace' || event.key === 'Delete') {
      event.preventDefault();
      removeLast();
    } else if (event.key === 'Enter' && !sending.current) {
      // Not four digits yet: said, and the first empty box keeps the focus.
      event.preventDefault();
      setError(`Saisissez les ${LENGTH} chiffres de votre code.`);
    }
  };
  // A click beside the boxes, or the window left and found again: the digits typed still go to the code.
  useEffect(() => {
    const type = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || boxes.current.some((box) => box === event.target)) return;
      const digit = digitOf(event);
      if (!digit) return;
      event.preventDefault();
      add(digit);
    };
    const back = () => {
      if (document.activeElement === document.body) focus(next(typed.current.length));
    };
    window.addEventListener('keydown', type);
    window.addEventListener('focus', back);
    return () => {
      window.removeEventListener('keydown', type);
      window.removeEventListener('focus', back);
    };
  });
  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    // A code copied with its spaces or in a sentence (« 25 80 », « Code : 2580 »): its digits only.
    add(event.clipboardData.getData('text'));
  };
  const describedBy = error ? ids.error : busy ? ids.busy : ids.hint;
  return (
    <CadreMarine clock>
      {/* Nothing else is left on the page: Tab goes round the card, from the code to « Se déconnecter ». */}
      <PiegeFocus>
        <div className={cadre.place}>
          {figures}
          <main className={cadre.panel} aria-labelledby={ids.title}>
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
                    {/* The day of today is already over the card. */}
                    Verrouillé <time dateTime={at}>{`${dayOf(at) === dayOf(now) ? '' : `le ${formatDate(at)} `}à ${timeText(at)}`}</time>,{' '}
                    <span className={css.since}>{sinceText(at, now)}</span>
                  </p>
                </div>
              </div>
            </div>
            <div className={css.form}>
              <p id={ids.label} className={css.greeting}>
                Bonjour {firstName}, tapez votre code à <span className={css.nowrap}>4 chiffres</span>.
              </p>
              {/* Four boxes, a single stop for Tab: the one that takes the next digit. Typing goes to the next box, Retour
                arrière back to the one before, a paste fills them; the fourth digit sends the code. */}
              <div
                role="group"
                aria-labelledby={ids.label}
                aria-describedby={describedBy}
                className={css.pin}
                aria-busy={busy}
                data-busy={busy || undefined}
                data-refused={error ? true : undefined}
              >
                {Array.from({ length: LENGTH }, (_, index) => (
                  <span key={index} className={css.cell} data-filled={code[index] ? true : undefined}>
                    <Input
                      bare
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
            </div>
          </main>
          <div data-dark className={`${cadre.foot} ${css.ways}`}>
            <p>
              Code oublié ? <Bouton variant="link" size="sm" label="Utiliser le mot de passe" onPress={onSignOut} />
            </p>
            <Bouton variant="link" size="sm" icon="logout" label="Se déconnecter" onPress={onSignOut} />
          </div>
        </div>
      </PiegeFocus>
    </CadreMarine>
  );
}
