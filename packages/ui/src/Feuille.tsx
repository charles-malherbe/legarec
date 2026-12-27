import type { ReactNode } from 'react';
import css from './Feuille.module.css';

export interface FeuilleProps {
  /** Names the sheet: « Facture à remplir ». */
  label: string;
  /** `bleue`: a credit note, told apart from an invoice at a glance; its title says it too. */
  ton?: 'blanche' | 'bleue';
  children: ReactNode;
}

/**
 * A sheet one types on (27/12/2026): paper, light in both modes (`data-feuille`, styles.css of the tokens), and the fields
 * placed on it lose their box for a line to write on. Its parts follow the width of the sheet, not that of the screen.
 */
export function Feuille({ label, ton = 'blanche', children }: FeuilleProps) {
  return (
    <section aria-label={label} data-feuille data-ton={ton} className={css.feuille}>
      {children}
    </section>
  );
}
