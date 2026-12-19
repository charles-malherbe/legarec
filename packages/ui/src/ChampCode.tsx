import { PinInput } from '@mantine/core';
import { useEffect, useId, useRef, type ClipboardEvent } from 'react';
import { CadreChamp, describedByOf } from './CadreChamp';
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

const ACCEPTED = { digits: /^[0-9]+$/u, letters: /^[a-hj-np-zA-HJ-NP-Z]+$/u };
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
 * A code of a fixed number of characters, one box each (PinInput of Mantine, drawn with the tokens): the next box takes the
 * focus, Retour arrière goes back, the arrows move, a paste fills the boxes from the first one.
 */
export function ChampCode(props: ChampCodeProps) {
  const id = useId();
  const { label, length, value, error, help, accept = 'digits', size = 'lg' } = props;
  const root = useRef<HTMLDivElement>(null);
  const completed = useRef<string | null>(null);
  const describedBy = describedByOf(id, help, error);
  // Each box says the help or the error: Mantine writes its own `aria-describedby` over the one given to a box.
  useEffect(() => {
    root.current?.querySelectorAll('input').forEach((box) => {
      if (describedBy) box.setAttribute('aria-describedby', describedBy);
      else box.removeAttribute('aria-describedby');
    });
  });
  const change = (typed: string) => {
    const next = codeOf(typed, accept).slice(0, length);
    props.onChange(next);
    if (next.length === length && completed.current !== next) {
      completed.current = next;
      props.onComplete?.(next);
    } else if (next.length < length) completed.current = null;
  };
  // A paste is filtered first: « 123 456 » or « 123-456 » fill the six boxes, where PinInput would refuse them.
  const paste = (event: ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    if (props.disabled) return;
    const kept = codeOf(event.clipboardData.getData('text'), accept).slice(0, length);
    if (!kept) return;
    change(kept);
    const boxes = root.current?.querySelectorAll('input');
    boxes?.[Math.min(kept.length, length - 1)]?.focus();
  };
  return (
    <CadreChamp id={id} label={label} labelAs="span" help={help} error={error} centered={props.centered} layout={props.layout}>
      <PinInput
        unstyled
        rootRef={root}
        id={id}
        length={length}
        value={value.slice(0, length)}
        onChange={change}
        type={ACCEPTED[accept]}
        inputMode={accept === 'digits' ? 'numeric' : 'text'}
        inputType={props.mask ? 'password' : accept === 'digits' ? 'tel' : 'text'}
        mask={props.mask}
        oneTimeCode={props.oneTimeCode ?? false}
        autoFocus={props.autoFocus}
        disabled={props.disabled}
        error={Boolean(error)}
        placeholder=""
        classNames={{ root: css.row, pinInput: css.cell, input: css.box }}
        aria-labelledby={`${id}-label`}
        aria-describedby={describedBy}
        getInputProps={(index) => ({
          'aria-label': `${NOUN[accept]} ${index + 1} sur ${length}`,
          'aria-invalid': error ? true : undefined,
          'data-invalid': error ? true : undefined,
          'data-size': size,
          autoCapitalize: accept === 'letters' ? 'characters' : 'off',
          spellCheck: false,
          onPaste: paste,
        })}
      />
    </CadreChamp>
  );
}
