import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { act, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { PageMaintenance } from './PageMaintenance';
import { axeViolations } from './testing';

afterEach(() => vi.useRealTimers());

const show = (endsAt: string | null, onRetry = vi.fn(), more: { startsAt?: string; message?: string } = {}) => {
  render(
    <MemoryRouter>
      <>
        <PageMaintenance endsAt={endsAt} onRetry={onRetry} {...more} />
      </>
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

it('says the return first, then the time left second by second, days included (14/12/2026)', () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date('2026-12-14T16:00:00Z'));
  show('2026-12-16T08:30:00.000Z');
  const countdown = screen.getByText('Retour prévu le 16/12/2026 vers 09 h 30').closest('div')!;
  // The sentence comes before the figures, which a screen reader does not read every second.
  expect(countdown.textContent).toMatch(/^Retour prévu le 16\/12\/2026 vers 09\u00a0h\u00a030Temps restant/u);
  const left = within(countdown).getByText('Temps restant').parentElement!;
  expect(left).toHaveAttribute('aria-hidden', 'true');
  expect(left.querySelector('ul')).toHaveTextContent('01jour16heures30minutes00seconde');
  act(() => void vi.advanceTimersByTime(1000));
  expect(left.querySelector('ul')).toHaveTextContent('01jour16heures29minutes59secondes');
});

it('keeps the firm reachable, without a countdown when no return is said', () => {
  show(null);
  expect(screen.queryByText(/Retour prévu/u)).toBeNull();
  expect(screen.getByRole('link', { name: /Appeler le 01 87 88 02 98/u })).toHaveAttribute('href', 'tel:+33187880298');
  expect(screen.getByRole('link', { name: /Écrire au support/u })).toHaveAttribute('href', 'mailto:support@legarec.fr?subject=Legarec%20en%20maintenance');
  expect(screen.getByRole('button', { name: /Réessayer/u })).toBeVisible();
});

it('takes the focus on its title, offers « Mode malvoyant » and the dark mode, and passes axe (14/12/2026)', async () => {
  show('2026-12-13T13:30:00.000Z');
  expect(screen.getByRole('heading', { level: 1, name: 'Legarec est en maintenance' })).toHaveFocus();
  expect(document.title).toBe('Legarec est en maintenance · Legarec');
  const display = within(screen.getByRole('banner')).getByRole('group', { name: 'Affichage' });
  expect(within(display).getByRole('button', { name: 'Mode malvoyant' })).toBeVisible();
  expect(within(display).getByRole('button', { name: 'Mode sombre' })).toBeVisible();
  // Nothing can be opened while it lasts: the brand leads nowhere.
  expect(within(screen.getByRole('banner')).queryByRole('link')).toBeNull();
  expect(await axeViolations(document.body)).toEqual([]);
});

it('says the message of the firm as plain text, when the scheduled maintenance started, then the countdown (17/12/2026)', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date('2026-12-18T22:15:00Z'));
  show('2026-12-19T05:00:00.000Z', vi.fn(), { startsAt: '2026-12-18T21:00:00.000Z', message: 'Mise à jour <b>annuelle</b> de la base.' });
  const message = screen.getByText('Message du cabinet').parentElement!;
  // Written as it is: never read as HTML.
  expect(message).toHaveTextContent('Mise à jour <b>annuelle</b> de la base.');
  expect(message.querySelector('b')).toBeNull();
  expect(screen.getByText('Maintenance commencée aujourd’hui à 22 h 00.')).toBeVisible();
  expect(screen.getByText('Retour prévu le 19/12/2026 vers 06 h 00')).toBeVisible();
  expect(document.querySelector('ul')).toHaveTextContent('06heures45minutes00seconde');
  // The message comes before the countdown.
  expect(document.body.textContent?.indexOf('Message du cabinet')).toBeLessThan(document.body.textContent?.indexOf('Retour prévu') ?? 0);
  vi.useRealTimers();
  expect(await axeViolations(document.body)).toEqual([]);
});

it('draws the page served by Caddy in the dark theme of the portals, not in navy on navy (26/12/2026)', () => {
  const root = `${import.meta.dirname}/../../..`;
  const page = readFileSync(`${root}/infra/caddy/maintenance/index.html`, 'utf8');
  const styles = readFileSync(`${root}/packages/tokens/src/styles.css`, 'utf8');
  const dark = /:root\[data-theme='dark'\] \{[^}]*--encre:[^}]*\}/u.exec(styles)![0];
  const drawn = /prefers-color-scheme: dark\) \{[\s\S]*?:root \{([^}]*)\}/u.exec(page)![1]!;
  const names = {
    page: 'surface-2',
    card: 'surface',
    line: 'border',
    'badge-bg': 'warning-bg',
    'badge-fg': 'warning-fg',
    fill: 'marine',
    'fill-hover': 'marine-hover',
  };
  for (const [here, token] of Object.entries(names)) {
    const value = new RegExp(`--${here}: (#\\w{6});`, 'u').exec(drawn)?.[1];
    expect(value, here).toBeDefined();
    expect(dark, here).toContain(`--${token}: ${value};`);
  }
});
