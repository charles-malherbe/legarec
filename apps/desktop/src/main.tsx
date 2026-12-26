import '@legarec/tokens/styles.css';
import '@legarec/tokens/tailwind.css';
import './natif.css';
import { setCentsSeparator } from '@legarec/contracts';
import { onCentsSeparator } from '@legarec/platform';
import { StrictMode, useEffect, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { native, type About } from './native/bridge';

async function screenOf(label: string, about: About): Promise<ReactNode> {
  if (label === 'recherche') {
    const { QuickSearch } = await import('./windows/QuickSearch');
    return <QuickSearch mac={about.mac} />;
  }
  if (label === 'appel') {
    const { CallWindow } = await import('./windows/CallWindow');
    return <CallWindow />;
  }
  const { PortalWindow } = await import('./windows/PortalWindow');
  return <PortalWindow about={about} detached={label !== 'main'} />;
}

/** The window stays hidden until this first screen: it opens as an application does, already drawn. */
function Drawn({ children }: { children: ReactNode }) {
  useEffect(() => native.ready(), []);
  return children;
}

async function start() {
  if (import.meta.env.DEV && !('__TAURI_INTERNALS__' in window)) await (await import('./dev/simulation')).simulate();
  // After the simulation: it plays the native side.
  const [{ installHost }, { behaveAsAnApplication, followTheTheme, paintTheWindow }, { appWindow }] = await Promise.all([
    import('./native/host'),
    import('./native/feel'),
    import('./native/bridge'),
  ]);
  const about = await native.about();
  installHost(about.identifier);
  behaveAsAnApplication();
  onCentsSeparator(setCentsSeparator);
  const { label } = appWindow();
  const small = label === 'recherche' || label === 'appel';
  document.documentElement.dataset.window = small ? 'small' : 'portal';
  // The theme is chosen in the main window: a small one, always there, takes it at its next change.
  if (small) window.addEventListener('storage', ({ key }) => void (key === 'lg-display' && window.location.reload()));
  if (!small) {
    paintTheWindow();
    followTheTheme();
  }
  const container = document.getElementById('root');
  if (container)
    createRoot(container).render(
      <StrictMode>
        <Drawn>{await screenOf(label, about)}</Drawn>
      </StrictMode>,
    );
}

void start();
