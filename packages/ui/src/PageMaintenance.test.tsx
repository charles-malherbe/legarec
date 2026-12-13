import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { PageMaintenance } from './PageMaintenance';

afterEach(() => vi.useRealTimers());

const show = (endsAt: string | null, onRetry = vi.fn()) => {
  render(
    <MemoryRouter>
      <MantineProvider>
        <PageMaintenance endsAt={endsAt} onRetry={onRetry} />
      </MantineProvider>
    </MemoryRouter>,
  );
  return onRetry;
};

it('counts down to « Retour prévu », then asks once whether the service is back', () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date('2026-12-13T12:28:55Z'));
  const retry = show('2026-12-13T13:30:00.000Z');
  expect(screen.getByText('Retour prévu aujourd’hui vers 14 h 30')).toBeVisible();
  expect(document.querySelector('ul')).toHaveTextContent('01heure01minute05secondes');
  act(() => void vi.advanceTimersByTime(61 * 60 * 1000 + 5000));
  expect(retry).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('status')).toHaveTextContent('Le retour prévu aujourd’hui vers 14 h 30 prend un peu plus de temps.');
});

it('keeps the firm reachable, without a countdown when no return is said', () => {
  show(null);
  expect(screen.queryByText(/Retour prévu/u)).toBeNull();
  expect(screen.getByRole('link', { name: /Appeler le 01 87 88 02 98/u })).toHaveAttribute('href', 'tel:+33187880298');
  expect(screen.getByRole('link', { name: /Écrire au support/u })).toHaveAttribute('href', 'mailto:support@legarec.fr?subject=Legarec%20en%20maintenance');
  expect(screen.getByRole('button', { name: /Réessayer/u })).toBeVisible();
});
