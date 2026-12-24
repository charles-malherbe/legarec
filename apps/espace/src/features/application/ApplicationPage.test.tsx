import { render, screen, within } from '@testing-library/react';
import QRCode from 'qrcode';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { ApplicationPage, DESKTOP, GOOGLE_PLAY } from './ApplicationPage';
import { deviceOf } from './device';

it('leads to the application in Google Play, by its button as by its QR code, and to the espace (24/12/2026)', async () => {
  render(<ApplicationPage />, { wrapper: MemoryRouter });
  expect(screen.getByRole('heading', { level: 1, name: 'Applications Legarec' })).toBeVisible();
  expect(GOOGLE_PLAY).toBe('https://play.google.com/store/apps/details?id=fr.legarec.espace');
  expect(screen.getByRole('link', { name: 'Télécharger sur Google Play' })).toHaveAttribute('href', GOOGLE_PLAY);
  const drawn = decodeURIComponent((await screen.findByRole('img', { name: 'QR code de la fiche Google Play' })).getAttribute('src')!.replace(/^[^,]*,/u, ''));
  expect(drawn).toBe(await QRCode.toString(GOOGLE_PLAY, { type: 'svg', errorCorrectionLevel: 'M', margin: 2, color: { dark: '#001B4D', light: '#FFFFFF' } }));
  expect(screen.getByRole('link', { name: 'Ouvrir l’espace' })).toHaveAttribute('href', '/');
});

it('says that Apple waits, and gives the installers of Windows and Mac with what each system will ask (24/12/2026)', () => {
  render(<ApplicationPage />, { wrapper: MemoryRouter });
  expect(within(screen.getByRole('region', { name: 'iPhone et iPad' })).getByText('En attente de développement')).toBeVisible();
  const desktop = within(screen.getByRole('region', { name: 'Ordinateur' }));
  expect(desktop.getByRole('link', { name: 'Télécharger pour Windows' })).toHaveAttribute('href', DESKTOP.windows);
  expect(desktop.getByRole('link', { name: 'Télécharger pour Mac' })).toHaveAttribute('href', DESKTOP.mac);
  for (const address of Object.values(DESKTOP)) expect(address).toMatch(/^https:\/\/github\.com\/charles-malherbe\/legarec\/releases\/download\/bureau-v/u);
  expect(desktop.getByText(/Exécuter quand même/u)).toBeVisible();
});

afterEach(() => vi.restoreAllMocks());

it('puts the device of the visitor first, and names it (24/12/2026)', () => {
  const cards = () => screen.getAllByRole('heading', { level: 2 }).map((title) => title.textContent);
  const { unmount } = render(<ApplicationPage />, { wrapper: MemoryRouter });
  expect(cards()).toEqual(['Téléphone Android', 'iPhone et iPad', 'Ordinateur']);
  expect(screen.queryByText('Votre appareil')).toBeNull();
  unmount();
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)');
  render(<ApplicationPage />, { wrapper: MemoryRouter });
  expect(cards()).toEqual(['iPhone et iPad', 'Téléphone Android', 'Ordinateur']);
  expect(within(screen.getByRole('region', { name: 'iPhone et iPad' })).getByText('Votre appareil')).toBeVisible();
});

it.each([
  ['Mozilla/5.0 (Linux; Android 16; Pixel 9)', 5, 'android'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5, 'apple'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0, 'mac'],
  ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 10, 'windows'],
  ['Mozilla/5.0 (X11; Linux x86_64)', 0, null],
])('reads %s with %i touch points as %s', (userAgent, maxTouchPoints, device) => {
  expect(deviceOf({ userAgent, maxTouchPoints })).toBe(device);
});
