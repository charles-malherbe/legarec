import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Suspense } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { lazyPart, loadParts } from './lazyPart';

const reload = vi.fn();
beforeEach(() => {
  reload.mockClear();
  vi.stubGlobal('location', { ...window.location, reload });
});
afterEach(() => {
  sessionStorage.clear();
  vi.unstubAllGlobals();
});
const gone = (): Promise<{ Part: () => null }> => Promise.reject(new Error('404'));
const show = (Part: React.ComponentType) =>
  render(
    <>
      <h1>Tableau de bord</h1>
      <Suspense fallback="Chargement">
        <Part />
      </Suspense>
    </>,
  );

it('draws the part once its file is there', async () => {
  show(lazyPart(async () => ({ Part: () => <p>Le graphique</p> }), 'Part'));
  expect(await screen.findByText('Le graphique')).toBeVisible();
  expect(reload).not.toHaveBeenCalled();
});

it('reads the page again once when the file of a chart is gone, then leaves the chart out', async () => {
  const first = show(lazyPart(gone, 'Part'));
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  first.unmount();
  show(lazyPart(gone, 'Part'));
  await vi.waitFor(() => expect(screen.queryByText('Chargement')).toBeNull());
  expect(screen.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible();
  expect(reload).toHaveBeenCalledTimes(1);
});

it('asks before it reads again a page one works in', async () => {
  show(lazyPart(gone, 'Part', { ask: true }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Cette partie n’a pas pu se charger');
  expect(reload).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Recharger la page' }));
  expect(reload).toHaveBeenCalledTimes(1);
});

it('is drawn with the page once its file was read in advance, unless it is heavy', async () => {
  const heavy = vi.fn(async () => ({ Part: () => <p>La visionneuse</p> }));
  lazyPart(heavy, 'Part', { heavy: true });
  const Part = lazyPart(async () => ({ Part: () => <p>Le graphique</p> }), 'Part');
  await loadParts();
  show(Part);
  // At once: nothing stands for it, even for an instant.
  expect(screen.getByText('Le graphique')).toBeVisible();
  expect(heavy).not.toHaveBeenCalled();
});
