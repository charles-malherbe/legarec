import { Icone } from '@legarec/ui';
import { useEffect, useState } from 'react';
import { appWindow } from '../native/bridge';
import css from './WindowControls.module.css';

/**
 * The buttons of the window on Windows, above everything, the sign-in page and a dialog included: a window can always be
 * moved, reduced and closed. macOS draws its own, on the left.
 */
export function WindowControls({ mac }: { mac: boolean }) {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    if (mac) return;
    const read = () => void appWindow().isMaximized().then(setMaximized);
    read();
    window.addEventListener('resize', read);
    return () => window.removeEventListener('resize', read);
  }, [mac]);
  return (
    <div className={css.root} data-mac={mac || undefined}>
      <div data-tauri-drag-region className={css.strip} />
      {!mac && (
        <div role="group" aria-label="Fenêtre" className={css.buttons}>
          {/* Out of the way of the keyboard, as in every window: Alt + Espace, Alt + F4. */}
          <button type="button" tabIndex={-1} aria-label="Réduire" onClick={() => void appWindow().minimize()}>
            <Icone icon="minus" size={14} />
          </button>
          <button type="button" tabIndex={-1} aria-label={maximized ? 'Restaurer' : 'Agrandir'} onClick={() => void appWindow().toggleMaximize()}>
            <Icone icon={maximized ? 'window-restore' : 'window-maximize'} size={13} />
          </button>
          <button type="button" tabIndex={-1} aria-label="Fermer" data-close onClick={() => void appWindow().close()}>
            <Icone icon="x" size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
