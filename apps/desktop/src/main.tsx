import '@legarec/tokens/styles.css';
import '@legarec/tokens/tailwind.css';
import './natif.css';
import { setCentsSeparator } from '@legarec/contracts';
import { onCentsSeparator } from '@legarec/platform';
import { StrictMode, useEffect, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { appWindow, native, type About } from './native/bridge';
import { behaveAsAnApplication, followTheTheme, paintTheWindow } from './native/feel';
import { installHost } from './native/host';
import { askEarly, nobodyIsThere } from './native/transport';

type Screen = (about: About) => ReactNode;
/** Read while the native side answers (26/12/2026): what can be done at once is not done one after the other. */
async function screenOf(label: string): Promise<Screen> {
  if (label === 'recherche') {
    const { QuickSearch } = await import('./windows/QuickSearch');
    return (about) => <QuickSearch mac={about.mac} />;
  }
  if (label === 'appel') {
    const { CallWindow } = await import('./windows/CallWindow');
    return () => <CallWindow />;
  }
  if (label === 'widget') {
    const { DayWidget } = await import('./windows/DayWidget');
    return (about) => <DayWidget about={about} />;
  }
  const [{ PortalWindow }, { loadPageAt }] = await Promise.all([import('./windows/PortalWindow'), import('@legarec/espace/src/app/App')]);
  await loadPageAt(window.location.pathname);
  return (about) => <PortalWindow about={about} detached={label !== 'main'} />;
}

/** What the first screen will ask: the session and the menu, then the dashboard or the case. */
function firstQuestions(): string[] {
  const { pathname } = window.location;
  const key = /^\/debiteurs\/([^/]+)$/u.exec(pathname)?.[1];
  // Their files are read beside the others, and not once those are there.
  if (pathname === '/') import('@legarec/espace/src/features/dashboard/DashboardPage').catch(() => undefined);
  if (key) import('@legarec/espace/src/features/cases/CasePage').catch(() => undefined);
  return ['/auth/session', '/shell', ...(pathname === '/' ? ['/dashboard?creditor=all'] : []), ...(key ? [`/cases/${key}`] : [])];
}

/** The window stays hidden until this first screen: it opens as an application does, already drawn. */
function Drawn({ children }: { children: ReactNode }) {
  useEffect(() => native.ready(), []);
  return children;
}

async function start() {
  if (import.meta.env.DEV && !('__TAURI_INTERNALS__' in window)) await (await import('./dev/simulation')).simulate();
  const { label } = appWindow();
  const small = ['recherche', 'appel', 'widget'].includes(label);
  const screen = screenOf(label);
  const first = small ? [] : firstQuestions();
  const about = await native.about();
  if (about.signedIn) askEarly(first);
  else if (!small) nobodyIsThere();
  installHost(about.identifier);
  behaveAsAnApplication();
  onCentsSeparator(setCentsSeparator);
  document.documentElement.dataset.window = small ? 'small' : 'portal';
  // The theme is chosen in the main window: a small one, always there, takes it at its next change.
  if (small) window.addEventListener('storage', ({ key }) => void (key === 'lg-display' && window.location.reload()));
  if (!small) {
    paintTheWindow();
    followTheTheme();
  }
  const shown = (await screen)(about);
  const container = document.getElementById('root');
  if (container)
    createRoot(container).render(
      <StrictMode>
        <Drawn>{shown}</Drawn>
      </StrictMode>,
    );
}

void start();
