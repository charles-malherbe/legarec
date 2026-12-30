import { useId, useRef, type ClipboardEvent, type KeyboardEvent } from 'react';
import { Icone } from './Icone';
import { Input } from './shadcn/input';
import css from './ChampCases.module.css';
import type { LayoutProps } from './types';

/** A run of boxes to fill (a number) or a text printed between them, never typed (« LGR- », « - »). */
export type MotifCases = (number | string)[];
export interface ChampCasesProps extends LayoutProps {
  label: string;
  /** What is typed so far, without the printed texts: « 732829320 », « KXPM », « 600181 ». */
  value: string;
  motif: MotifCases;
  /** Digits only, or letters only (put in capitals, I and O left out: an access code never has them). */
  accept: 'digits' | 'letters';
  help?: string;
  error?: string;
  size?: 'md' | 'lg';
  onChange: (value: string) => void;
  /** The printed texts shown one fixed box per character, filled in advance and never typed (« L », « G », « R », « - »). */
  printedBoxes?: boolean;
  /** Each run of boxes drawn as a group, a wider space between two runs: a SIREN read « XXX XXX XXX ». */
  groups?: boolean;
  /** Label, boxes and help centred in their column (sign-in of the payment portal). */
  centered?: boolean;
}

const KEPT = { digits: /\d/gu, letters: /[A-HJ-NP-Z]/gu };
const NOUN = { digits: 'chiffre', letters: 'lettre' };
/**
 * The accepted characters of what was typed or pasted: the printed texts are taken out first, so that a whole
 * reference pasted (« LGR-2026-00181 ») fills only its own boxes.
 */
export function keptOf(text: string, motif: MotifCases, accept: ChampCasesProps['accept']) {
  let rest = text.toUpperCase();
  for (const part of motif) if (typeof part === 'string' && part.trim()) rest = rest.replace(part.toUpperCase(), ' ');
  const kept = rest.match(KEPT[accept])?.join('') ?? '';
  // « 2026-00181 » pasted without its « LGR- » where « LGR-20 » is printed: the printed « 20 » is not typed twice.
  const total = motif.reduce<number>((sum, part) => sum + (typeof part === 'number' ? part : 0), 0);
  const printed = typeof motif[0] === 'string' ? (motif[0].toUpperCase().match(KEPT[accept])?.join('') ?? '') : '';
  return printed && kept.length === total + printed.length && kept.startsWith(printed) ? kept.slice(printed.length) : kept;
}

/** One box per character: the next box takes the focus, Retour arrière goes back, a paste fills them all. */
export function ChampCases({
  label,
  value,
  motif,
  accept,
  help,
  error,
  size = 'lg',
  onChange,
  printedBoxes = false,
  groups = false,
  centered = false,
  layout,
}: ChampCasesProps) {
  const id = useId();
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const total = motif.reduce<number>((sum, part) => sum + (typeof part === 'number' ? part : 0), 0);
  const chars = value.slice(0, total);
  const focus = (index: number) => boxes.current[Math.max(0, Math.min(total - 1, index))]?.focus();
  /** Writes `typed` from box `index` on, then moves to the box after the last one written. */
  const put = (index: number, typed: string) => {
    const kept = keptOf(typed, motif, accept);
    if (!kept) return;
    const cells = Array.from({ length: total }, (_, at) => chars[at] ?? '');
    const start = Math.min(index, chars.length);
    for (let at = 0; at < kept.length && start + at < total; at += 1) cells[start + at] = kept[at] ?? '';
    onChange(cells.join(''));
    focus(start + kept.length);
  };
  const remove = (index: number) => onChange(chars.slice(0, index) + chars.slice(index + 1));
  const onKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Backspace') {
      event.preventDefault();
      if (chars[index]) remove(index);
      else if (index > 0) {
        remove(index - 1);
        focus(index - 1);
      }
    } else if (event.key === 'Delete') {
      event.preventDefault();
      remove(index);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      focus(index - 1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      focus(Math.min(index + 1, chars.length));
    } else if (event.key === 'Home') {
      event.preventDefault();
      focus(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      focus(chars.length);
    }
  };
  const onPaste = (index: number, event: ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    const text = event.clipboardData.getData('text');
    const kept = keptOf(text, motif, accept);
    // A whole identifier pasted replaces what was there; a few characters go where the focus is.
    if (kept.length >= total) {
      onChange(kept.slice(0, total));
      focus(total - 1);
    } else put(index, text);
  };
  const describedBy = error ? `${id}-err` : help ? `${id}-help` : undefined;
  let at = 0;
  return (
    <div className={css.root} style={layout} data-centered={centered || undefined}>
      <span id={`${id}-label`} className={css.label}>
        {label}
      </span>
      <div
        role="group"
        aria-labelledby={`${id}-label`}
        aria-describedby={describedBy}
        className={css.row}
        data-printed-boxes={printedBoxes || undefined}
        data-groups={groups || undefined}
      >
        {motif.map((part, partIndex) => {
          if (typeof part === 'string' && printedBoxes)
            return (
              <span key={partIndex} aria-hidden className={css.run}>
                {[...part].map((char, charIndex) => (
                  <span key={charIndex} className={css.fixed} data-size={size}>
                    {char}
                  </span>
                ))}
              </span>
            );
          if (typeof part === 'string')
            return (
              <span key={partIndex} aria-hidden className={css.printed}>
                {part}
              </span>
            );
          const run = Array.from({ length: part }, () => at++);
          return (
            <span key={partIndex} className={css.run}>
              {run.map((index) => (
                <Input
                  bare
                  key={index}
                  ref={(element) => {
                    boxes.current[index] = element;
                  }}
                  className={css.box}
                  data-size={size}
                  data-invalid={error ? true : undefined}
                  type="text"
                  value={chars[index] ?? ''}
                  aria-label={`${label}, ${NOUN[accept]} ${index + 1} sur ${total}`}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={describedBy}
                  inputMode={accept === 'digits' ? 'numeric' : 'text'}
                  autoComplete="off"
                  autoCapitalize={accept === 'letters' ? 'characters' : 'off'}
                  spellCheck={false}
                  // What is typed replaces the character of the box; a box after the first empty one writes there (no gap).
                  onFocus={(event) => event.currentTarget.select()}
                  onChange={(event) => {
                    const typed = event.currentTarget.value.replace(chars[index] ?? '', '') || event.currentTarget.value;
                    put(index, typed);
                  }}
                  onKeyDown={(event) => onKeyDown(index, event)}
                  onPaste={(event) => onPaste(index, event)}
                />
              ))}
            </span>
          );
        })}
      </div>
      {help && !error && (
        <span id={`${id}-help`} className={css.help}>
          {help}
        </span>
      )}
      {error && (
        <span id={`${id}-err`} role="alert" className={css.error}>
          <Icone icon="alert" size={14} />
          {error}
        </span>
      )}
    </div>
  );
}
