import { Icone } from '@legarec/ui';
import { useEffect, useRef, useState } from 'react';
import { appWindow, native, onNative } from '../native/bridge';
import css from './WindowControls.module.css';

type Place = [number, number, number, number];

/**
 * The buttons of the window on Windows, above everything, the sign-in page and a dialog included: a window can always be
 * reduced and closed. macOS draws its own, on the left. `whole`: the main window, which has one size, all of the screen
 * (26/12/2026, request of the user): nothing to move nor to enlarge.
 */
export function WindowControls({ mac, whole = false }: { mac: boolean; whole?: boolean }) {
  const [maximized, setMaximized] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  // On Windows 11, a window of the system lies over « Agrandir » (snap.rs): it says what the mouse does there.
  const [mouse, setMouse] = useState('');
  useEffect(() => {
    if (mac || whole) return;
    const read = () => {
      void appWindow().isMaximized().then(setMaximized);
      const place = button.current?.getBoundingClientRect();
      const { devicePixelRatio: scale } = window;
      if (place) native.placeMaximize([place.left * scale, place.top * scale, place.width * scale, place.height * scale].map(Math.round) as Place);
    };
    read();
    window.addEventListener('resize', read);
    // The bar is higher with the frame than on the sign-in page.
    const sized = new ResizeObserver(read);
    if (button.current) sized.observe(button.current);
    const stop = onNative<string>('maximize', setMouse);
    return () => {
      window.removeEventListener('resize', read);
      sized.disconnect();
      stop();
    };
  }, [mac, whole]);
  return (
    <div className={css.root} data-mac={mac || undefined}>
      {!whole && <div data-tauri-drag-region className={css.strip} />}
      {!mac && (
        <div role="group" aria-label="Fenêtre" className={css.buttons}>
          {/* Out of the way of the keyboard, as in every window: Alt + Espace, Alt + F4. */}
          <button type="button" tabIndex={-1} aria-label="Réduire" onClick={() => void appWindow().minimize()}>
            <Icone icon="minus" size={14} />
          </button>
          {!whole && (
            <button
              ref={button}
              data-mouse={mouse || undefined}
              type="button"
              tabIndex={-1}
              aria-label={maximized ? 'Restaurer' : 'Agrandir'}
              onClick={() => void appWindow().toggleMaximize()}
            >
              <Icone icon={maximized ? 'window-restore' : 'window-maximize'} size={13} />
            </button>
          )}
          <button type="button" tabIndex={-1} aria-label="Fermer" data-close onClick={() => void appWindow().close()}>
            <Icone icon="x" size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
