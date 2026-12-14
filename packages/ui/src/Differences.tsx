import { Diff } from '@mantine/code-highlight';
import '@mantine/code-highlight/styles.layer.css';
import css from './Differences.module.css';
import type { LayoutProps } from './types';

export interface DifferencesProps extends LayoutProps {
  /** What the comparison is, for assistive technologies: « Changements par rapport à la version 2 ». */
  label: string;
  previous: string;
  current: string;
}

/**
 * The lines changed between two texts (`Diff` of @mantine/code-highlight, 14/12/2026): removed then added, the words that
 * change marked, three lines around each change and the rest folded. Read by line, with its numbers before and after.
 */
export function Differences({ label, previous, current, layout }: DifferencesProps) {
  if (previous === current)
    return (
      <p className={css.none} style={layout}>
        Aucun changement par rapport à la version en service.
      </p>
    );
  return (
    <section aria-label={label} className={css.root} style={layout}>
      <Diff
        previousValue={previous}
        currentValue={current}
        diffMethod="words"
        contextLines={3}
        expandLabel={(hidden) => `Afficher ${hidden} ligne${hidden > 1 ? 's' : ''} sans changement`}
        classNames={{ root: css.diff }}
      />
    </section>
  );
}
