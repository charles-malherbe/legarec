import { useEffect, useRef, type ReactNode } from 'react';
import { Bouton } from './Bouton';
import layout from './layout.module.css';
import css from './VoletDetail.module.css';

export interface VoletDetailProps {
  /** Names the pane: « Suivi du dossier ». */
  label: string;
  /** What is chosen in the list; null leaves the whole window to the list. */
  detail: ReactNode;
  /** Another value starts the pane again from the top. */
  shown?: string;
  /** Without it, the pane is always there. */
  onClose?: () => void;
  children: ReactNode;
}

/**
 * A list and what is chosen in it, side by side in the desktop application (27/12/2026): each has its own scroll and the page
 * has none. In a narrow window, the pane comes over the right of the list. Échap closes it.
 */
export function VoletDetail({ label, detail, shown, onClose, children }: VoletDetailProps) {
  const pane = useRef<HTMLElement>(null);
  useEffect(() => {
    if (pane.current) pane.current.scrollTop = 0;
  }, [shown]);
  return (
    <div data-panes="any" className={css.window}>
      <div className={css.panes} data-open={!!detail || undefined} data-fixed={!onClose || undefined}>
        <div className={css.list}>{children}</div>
        {detail && (
          <aside
            ref={pane}
            aria-label={label}
            className={`${layout.card} ${css.detail}`}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && !event.defaultPrevented) onClose?.();
            }}
          >
            {onClose && (
              <div className={css.close}>
                <Bouton variant="ghost" size="sm" iconOnly icon="x" label="Fermer le volet" onPress={onClose} />
              </div>
            )}
            {detail}
          </aside>
        )}
      </div>
    </div>
  );
}
