import { useId, useRef, type ClipboardEvent, type KeyboardEvent } from 'react';
import { CadreChamp, describedByOf } from './CadreChamp';
import { Input } from './shadcn/input';
import css from './ChampCode.module.css';
import type { LayoutProps } from './types';

export interface ChampCodeProps extends LayoutProps {
  label: string;
  /** Number of boxes: 6 for a code of an authentication application or of a SMS, 4 for the lock code or an access code. */
  length: number;
  /** What is typed so far, without spaces: « 600181 », « KXPM ». */
  value: string;
  onChange: (value: string) => void;
  /** Called once every box is filled (again after a change): the submission of a code that needs no button. */
  onComplete?: (value: string) => void;
  /** Digits (the default), or letters put in capitals, I and O left out (an access code of a debtor never has them). */
  accept?: 'digits' | 'letters';
  error?: string;
  help?: string;
  /** Dots in place of the characters typed (lock code). */
  mask?: boolean;
  /** `autocomplete="one-time-code"`: the code received by SMS is proposed by the telephone. */
  oneTimeCode?: boolean;
  autoFocus?: boolean;
  disabled?: boolean;
  size?: 'md' | 'lg';
  /** Label, boxes and help centred in their column (sign-in of the payment portal). */
  centered?: boolean;
}

const NOUN = { digits: 'Chiffre', letters: 'Lettre' };
/** The accepted characters of a text typed or pasted (« 123 456 », « kx-pm »): spaces, dashes and the rest are dropped. */
export function codeOf(text: string, accept: 'digits' | 'letters' = 'digits') {
  return accept === 'digits'
    ? text.replace(/\D/gu, '')
    : (text
        .toUpperCase()
        .match(/[A-HJ-NP-Z]/gu)
        ?.join('') ?? '');
}

/**
 * A code of a fixed number of characters, one box each (19/12/2026: our own boxes, drawn with the tokens, in place of
 * Mantine's PinInput): the next box takes the focus, Retour arrière empties a box and goes back, the arrows move, a paste
 * fills the boxes from the first one.
 */
export function ChampCode(props: ChampCodeProps) {
  const id = useId();
  const { label, length, value, error, help, accept = 'digits', size = 'lg' } = props;
  const root = useRef<HTMLDivElement>(null);
  const completed = useRef<string | null>(null);
  const describedBy = describedByOf(id, help, error);
  const code = value.slice(0, length);
  const focus = (index: number) => root.current?.querySelectorAll('input')[Math.max(0, Math.min(index, length - 1))]?.focus();
  const change = (typed: string) => {
    const next = codeOf(typed, accept).slice(0, length);
    props.onChange(next);
    if (next.length === length && completed.current !== next) {
      completed.current = next;
      props.onComplete?.(next);
    } else if (next.length < length) completed.current = null;
  };
  // A paste is filtered first: « 123 456 » or « 123-456 » fill the six boxes.
  const paste = (event: ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    if (props.disabled) return;
    const kept = codeOf(event.clipboardData.getData('text'), accept).slice(0, length);
    if (!kept) return;
    change(kept);
    focus(kept.length);
  };
  const type = (index: number, text: string) => {
    // The last character accepted of what the box holds now: a box already filled takes the new one.
    const char = codeOf(text, accept).slice(-1);
    if (!char) return;
    const at = Math.min(index, code.length);
    change(code.slice(0, at) + char + code.slice(at + 1));
    focus(at + 1);
  };
  const key = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Backspace') {
      event.preventDefault();
      // The box, or the one before when it is already empty.
      const at = index < code.length ? index : index - 1;
      if (at >= 0) change(code.slice(0, at) + code.slice(at + 1));
      focus(index - 1);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      focus(index + (event.key === 'ArrowLeft' ? -1 : 1));
    }
  };
  return (
    <CadreChamp id={id} label={label} labelAs="span" help={help} error={error} centered={props.centered} layout={props.layout}>
      <div ref={root} id={id} role="group" aria-labelledby={`${id}-label`} aria-describedby={describedBy} className={css.row}>
        {Array.from({ length }, (_, index) => (
          <div key={index} className={css.cell}>
            <Input
              bare
              className={css.box}
              value={code[index] ?? ''}
              onChange={(event) => type(index, event.currentTarget.value)}
              onKeyDown={(event) => key(index, event)}
              onPaste={paste}
              onFocus={(event) => event.currentTarget.select()}
              type={props.mask ? 'password' : accept === 'digits' ? 'tel' : 'text'}
              inputMode={accept === 'digits' ? 'numeric' : 'text'}
              autoComplete={index === 0 && props.oneTimeCode ? 'one-time-code' : 'off'}
              autoFocus={index === 0 && props.autoFocus}
              disabled={props.disabled}
              aria-label={`${NOUN[accept]} ${index + 1} sur ${length}`}
              aria-describedby={describedBy}
              aria-invalid={error ? true : undefined}
              data-invalid={error ? true : undefined}
              data-size={size}
              autoCapitalize={accept === 'letters' ? 'characters' : 'off'}
              spellCheck={false}
            />
          </div>
        ))}
      </div>
    </CadreChamp>
  );
}
