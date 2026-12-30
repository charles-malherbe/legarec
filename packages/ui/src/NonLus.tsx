import css from './NonLus.module.css';

/** « 7 », « 99+ » beyond. */
export const unreadText = (count: number) => (count > 99 ? '99+' : String(count));

export interface NonLusProps {
  /** At 0, or before it is known, nothing is drawn. */
  count: number | undefined;
  /** What it counts, for a screen reader: « non lus ». Without it, what holds the pill says it. */
  label?: string;
  /** `new` (by default), in blue: it has just come; `alert`, in pink: the bell; `action`, in pale gold: it waits for someone of the firm. */
  tone?: 'new' | 'alert' | 'action';
  /** Over the corner of the icon it counts for; what holds them is positioned. */
  corner?: boolean;
}

/** The number of what is not read, drawn the same way on the bell, in the menu and on the tabs (26/12/2026, request of the user). */
export function NonLus({ count, label, tone = 'new', corner }: NonLusProps) {
  if (!count) return null;
  return (
    <span className={css.root} data-tone={tone} data-corner={corner || undefined}>
      {unreadText(count)}
      {label && <span className={css.hidden}> {label}</span>}
    </span>
  );
}
