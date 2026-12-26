import { diffLines, diffWordsWithSpace } from 'diff';
import { Fragment, useState, type ReactNode } from 'react';
import css from './Differences.module.css';
import { Button } from './shadcn/button';
import type { LayoutProps } from './types';

export interface DifferencesProps extends LayoutProps {
  /** What the comparison is, for assistive technologies: « Changements par rapport à la version 2 ». */
  label: string;
  previous: string;
  current: string;
}

type Kind = 'same' | 'removed' | 'added';
interface Line {
  kind: Kind;
  text: string;
  /** Its number in the previous text, then in the current one. */
  before?: number;
  after?: number;
  /** The words that change, for a line removed then added in its place. */
  words?: ReactNode;
}
const CONTEXT = 3;
const linesOf = (value: string) => value.replace(/\n$/u, '').split('\n');

/** The words of `from` and `to` that differ, marked on the side of `side`. */
function marked(from: string, to: string, side: 'removed' | 'added'): ReactNode {
  return diffWordsWithSpace(from, to).map((part, index) => {
    if (side === 'removed' ? part.added : part.removed) return null;
    const changed = side === 'removed' ? part.removed : part.added;
    return changed ? (
      <mark key={index} className={css.word}>
        {part.value}
      </mark>
    ) : (
      <Fragment key={index}>{part.value}</Fragment>
    );
  });
}

function compare(previous: string, current: string): Line[] {
  const lines: Line[] = [];
  let before = 1;
  let after = 1;
  const parts = diffLines(previous, current);
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index]!;
    const next = parts[index + 1];
    if (part.removed && next?.added) {
      // A block replaced: its lines removed then added, the words that change marked line by line.
      const gone = linesOf(part.value);
      const come = linesOf(next.value);
      gone.forEach((text, at) => lines.push({ kind: 'removed', text, before: before++, words: marked(text, come[at] ?? '', 'removed') }));
      come.forEach((text, at) => lines.push({ kind: 'added', text, after: after++, words: marked(gone[at] ?? '', text, 'added') }));
      index += 1;
    } else if (part.removed) linesOf(part.value).forEach((text) => lines.push({ kind: 'removed', text, before: before++ }));
    else if (part.added) linesOf(part.value).forEach((text) => lines.push({ kind: 'added', text, after: after++ }));
    else linesOf(part.value).forEach((text) => lines.push({ kind: 'same', text, before: before++, after: after++ }));
  }
  return lines;
}

const SIGN: Record<Kind, string> = { same: ' ', removed: '−', added: '+' };
const SAID: Record<Kind, string> = { same: '', removed: 'Supprimé : ', added: 'Ajouté : ' };

/**
 * The lines changed between two texts (14/12/2026; our own since 19/12/2026, in place of the Diff of
 * @mantine/code-highlight, on the `diff` library): removed then added, the words that change marked, three lines around
 * each change and the rest folded. Read by line, with its numbers before and after.
 */
export function Differences({ label, previous, current, layout }: DifferencesProps) {
  const [opened, setOpened] = useState<Set<number>>(new Set());
  if (previous === current)
    return (
      <p className={css.none} style={layout}>
        Aucun changement par rapport à la version en service.
      </p>
    );
  const lines = compare(previous, current);
  const near = lines.map((_, index) => lines.slice(Math.max(0, index - CONTEXT), index + CONTEXT + 1).some((line) => line.kind !== 'same'));
  // Runs of unchanged lines far from any change, folded behind a button.
  const rows: ReactNode[] = [];
  for (let index = 0; index < lines.length;) {
    if (!near[index] && !opened.has(index)) {
      let end = index;
      while (end < lines.length && !near[end]) end += 1;
      const hidden = end - index;
      const start = index;
      rows.push(
        <div key={`fold-${start}`} className={css.fold}>
          <Button
            variant="bare"

            className={css.expand}
            onClick={() => setOpened((now) => new Set([...now, ...Array.from({ length: hidden }, (_, at) => start + at)]))}
          >
            Afficher {hidden} ligne{hidden > 1 ? 's' : ''} sans changement
          </Button>
        </div>,
      );
      index = end;
      continue;
    }
    const line = lines[index]!;
    rows.push(
      <div key={index} className={css.line} data-kind={line.kind}>
        <span aria-hidden className={css.number}>
          {line.before ?? ''}
        </span>
        <span aria-hidden className={css.number}>
          {line.after ?? ''}
        </span>
        <span aria-hidden className={css.sign}>
          {SIGN[line.kind]}
        </span>
        <span className={css.code}>
          {SAID[line.kind] && <span className={css.said}>{SAID[line.kind]}</span>}
          {line.words ?? line.text}
        </span>
      </div>,
    );
    index += 1;
  }
  return (
    <section aria-label={label} className={css.root} style={layout}>
      <div className={css.diff}>{rows}</div>
    </section>
  );
}
