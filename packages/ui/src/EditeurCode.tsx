import { useId, useImperativeHandle, useRef, type Ref } from 'react';
import css from './EditeurCode.module.css';
import type { LayoutProps } from './types';

/** What a screen asks of the editor: write at the cursor, or lead to a line named by a check. */
export interface EditeurCodeHandle {
  /** Writes `text` in place of the selection, then puts the cursor after it. */
  insert: (text: string) => void;
  /** Selects on line `line` (from 1) the first of `parts` it holds, or the whole line, scrolls to it and gives the focus to the editor. */
  goToLine: (line: number, parts?: readonly string[]) => void;
  /** The text before the cursor: where an insertion would go. */
  before: () => string;
}
export interface EditeurCodeProps extends LayoutProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  help?: string;
  /** Lines with a problem, marked in the margin of numbers: an error, or a warning. */
  marks?: ReadonlyMap<number, 'error' | 'warning'>;
  /** Long lines wrapped on the width of the field: the numbers are then hidden, as a line may take several rows. */
  wrap?: boolean;
  ref?: Ref<EditeurCodeHandle>;
}

/**
 * The text of a file written in the espace (Handlebars and HTML, 14/12/2026), with the number of each line beside it: a
 * plain text field (Mantine 9.8 has no editor of code), so that the browser keeps everything it gives (undo, search, spelling off, every assistive technology).
 * Lines are not wrapped: a number stays on its line, and the field scrolls inside itself. Tab leaves the field, as anywhere.
 */
export function EditeurCode({ label, value, onChange, help, marks, wrap = false, ref, layout }: EditeurCodeProps) {
  const id = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const count = value.split('\n').length;
  const follow = () => {
    if (area.current && gutter.current) gutter.current.scrollTop = area.current.scrollTop;
  };
  useImperativeHandle(ref, () => ({
    insert: (text) => {
      const field = area.current;
      const start = field?.selectionStart ?? value.length;
      const end = field?.selectionEnd ?? value.length;
      onChange(value.slice(0, start) + text + value.slice(end));
      requestAnimationFrame(() => {
        field?.focus();
        field?.setSelectionRange(start + text.length, start + text.length);
      });
    },
    goToLine: (line, parts = []) => {
      const field = area.current;
      if (!field) return;
      const lines = value.split('\n');
      const at = Math.min(Math.max(line, 1), lines.length);
      const start = lines.slice(0, at - 1).reduce((sum, text) => sum + text.length + 1, 0);
      const text = lines[at - 1] ?? '';
      const part = parts.find((item) => text.includes(item)) ?? '';
      const found = part ? text.indexOf(part) : -1;
      const height = parseFloat(getComputedStyle(field).lineHeight) || 0;
      field.scrollTop = Math.max(0, (at - 1) * height - field.clientHeight / 3);
      // The part named by the check, brought into view on a long line: the browser scrolls to the caret as it takes the focus.
      field.blur();
      if (found >= 0) field.setSelectionRange(start + found, start + found + part.length);
      else field.setSelectionRange(start, start + text.length);
      if (found < 0) field.scrollLeft = 0;
      field.focus();
      follow();
    },
    before: () => value.slice(0, area.current?.selectionStart ?? value.length),
  }));
  return (
    <div className={css.root} style={layout}>
      <label htmlFor={id} className={css.label}>
        {label}
      </label>
      {help && (
        <span id={`${id}-aide`} className={css.help}>
          {help}
        </span>
      )}
      <div className={css.frame} data-wrap={wrap || undefined}>
        {!wrap && (
          <div ref={gutter} className={css.gutter} aria-hidden="true">
            {Array.from({ length: count }, (_, index) => (
              <span key={index} data-mark={marks?.get(index + 1)}>
                {index + 1}
              </span>
            ))}
          </div>
        )}
        {/* A native field: the label and the help above are its own, and nothing of an input of Mantine is needed here. */}
        <textarea
          ref={area}
          id={id}
          className={css.input}
          value={value}
          onChange={(event) => onChange(event.currentTarget.value)}
          onScroll={follow}
          wrap={wrap ? 'soft' : 'off'}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          aria-describedby={help ? `${id}-aide` : undefined}
        />
      </div>
    </div>
  );
}
