import { use, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { PaneSlot, windowRem } from './pane';
import css from './SidePane.module.css';

const WIDE_REM = 87.5;
const isWide = () => windowRem() >= WIDE_REM;
const onResize = (changed: () => void) => {
  window.addEventListener('resize', changed);
  return () => window.removeEventListener('resize', changed);
};

export function SidePane({ label, children }: { label: string; children: ReactNode }) {
  const slot = use(PaneSlot);
  const wide = useSyncExternalStore(onResize, isWide);
  if (!slot || !wide) return children;
  return createPortal(
    <aside aria-label={label} className={css.root}>
      {children}
    </aside>,
    slot,
  );
}
