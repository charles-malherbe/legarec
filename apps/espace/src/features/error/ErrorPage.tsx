import { ApiError } from '@legarec/platform';
import { Limite, PageErreur, referenceErreur, type ErrorKind } from '@legarec/ui';
import { createContext, use, useEffect, type ReactNode } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { HostContext, type FailureProps } from '../../app/host';

const KINDS = { 403: 'forbidden', 404: 'not-found', 500: 'error' } as const satisfies Record<number, ErrorKind>;

/**
 * What went wrong, as whatever holds the portal says it: the pages shared with the other portals in a browser (14/12/2026),
 * the screens of the desktop application in its window (28/12/2026). `reference` comes from the API, never generated here.
 */
export function ErrorScreen(props: FailureProps) {
  const { Failure } = use(HostContext);
  if (Failure) return <Failure {...props} />;
  const { kind, error, reference, onRetry, text, framed } = props;
  return <PageErreur portal="espace" kind={kind} reference={reference ?? referenceErreur(error)} onRetry={onRetry} text={text} embedded={framed} />;
}

/** The error pages of the espace. */
export function ErrorPage({ code = 404, reference }: { code?: keyof typeof KINDS; reference?: string }) {
  return <ErrorScreen kind={KINDS[code]} reference={reference} />;
}

const DEMO: Record<string, ErrorKind> = { '403': 'forbidden', '404': 'not-found', '500': 'error', session: 'session' };

/**
 * `/erreur-demo` (« Erreur » of scripts/ecrans.json): the page of each error, `?code=403`, `500` or `session`; 404 by default.
 * The desktop application has a screen for each answer of the service: `?code=429`, `501`, `502`, `503`, `504`, and `reseau`
 * for a computer without a network.
 */
export function ErrorDemoPage() {
  const [params] = useSearchParams();
  const code = params.get('code') ?? '';
  const { Failure } = use(HostContext);
  if (Failure && code === 'reseau') return <Failure kind="session" error={new TypeError('Failed to fetch')} />;
  if (Failure && /^[45]\d\d$/u.test(code) && !(code in DEMO)) return <Failure kind="session" error={new ApiError(Number(code), null)} />;
  return <ErrorScreen kind={DEMO[code] ?? 'not-found'} />;
}

/**
 * Shown inside the shell when the current role cannot open a screen, or what it asks for is not found: the same card as
 * the error pages, under the bar of the espace, which stays.
 */
export function AccessDenied({ code = 403, text }: { code?: 403 | 404; text?: string }) {
  return <ErrorScreen kind={KINDS[code]} text={text} framed />;
}

/** How the frame learns that the address leads nowhere: its bar then names the page as the screen does. */
export const LostContext = createContext<(lost: boolean) => void>(() => undefined);

/** An address that leads to no screen, inside the frame of the portal (the desktop application, 28/12/2026). */
export function LostPage() {
  const tell = use(LostContext);
  useEffect(() => {
    tell(true);
    return () => tell(false);
  }, [tell]);
  return <AccessDenied code={404} />;
}

/**
 * A screen that fails shows the page of the incident, never a blank page (14/12/2026); a new address forgets what failed on
 * the former one. `framed`: inside the frame of the portal, which then stays (the desktop application, 28/12/2026).
 */
export function ErrorBoundary({ framed, children }: { framed?: boolean; children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <Limite resetKey={pathname} fallback={(retry, error) => <ErrorScreen kind="error" error={error} onRetry={retry} framed={framed} />}>
      {children}
    </Limite>
  );
}
