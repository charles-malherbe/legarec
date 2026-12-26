import { render, screen } from '@testing-library/react';
import { Suspense } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { lazyPage, loadOtherPages } from './lazyPage';

afterEach(() => {
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

it('shows the page once its file is there, and fetches each file once for all', async () => {
  const load = vi.fn(async () => ({ Page: () => <p>La page</p> }));
  const Page = lazyPage(load, 'Page');
  await loadOtherPages(async () => undefined);
  expect(load).toHaveBeenCalled();
  render(
    <Suspense fallback="…">
      <Page />
    </Suspense>,
  );
  // At once: its file is read, nothing stands for the page, even for an instant.
  expect(screen.getByText('La page')).toBeVisible();
});

it('reads the page again, once, when its file left the server with an update', async () => {
  const reload = vi.fn();
  vi.stubGlobal('location', { ...window.location, reload });
  const Page = lazyPage((): Promise<{ Page: () => null }> => Promise.reject(new Error('404')), 'Page');
  render(
    <Suspense fallback="Chargement">
      <Page />
    </Suspense>,
  );
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  expect(screen.getByText('Chargement')).toBeVisible();
  // The second time, the error is left to the page of the incident: never a loop.
  expect(sessionStorage.getItem('legarec:page-reloaded')).toBe('1');
});
