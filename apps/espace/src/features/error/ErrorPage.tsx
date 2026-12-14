import { PageErreur, type ErrorKind } from '@legarec/ui';
import { useSearchParams } from 'react-router';

const KINDS = { 403: 'forbidden', 404: 'not-found', 500: 'error' } as const satisfies Record<number, ErrorKind>;

/** The error pages of the espace, in the frame shared with the other portals (14/12/2026). `reference` comes from the API, never generated in the browser. */
export function ErrorPage({ code = 404, reference }: { code?: keyof typeof KINDS; reference?: string }) {
  return <PageErreur portal="espace" kind={KINDS[code]} reference={reference} />;
}

const DEMO: Record<string, ErrorKind> = { '403': 'forbidden', '404': 'not-found', '500': 'error', session: 'session' };

/** `/erreur-demo` (« Erreur » of scripts/ecrans.json): the page of each error, `?code=403`, `500` or `session`; 404 by default. */
export function ErrorDemoPage() {
  const [params] = useSearchParams();
  return <PageErreur portal="espace" kind={DEMO[params.get('code') ?? ''] ?? 'not-found'} />;
}

/**
 * Shown inside the shell when the current role cannot open a screen, or what it asks for is not found: the same card as
 * the error pages, under the bar of the espace, which stays.
 */
export function AccessDenied({ code = 403, text }: { code?: 403 | 404; text?: string }) {
  return <PageErreur portal="espace" kind={KINDS[code]} text={text} embedded />;
}
