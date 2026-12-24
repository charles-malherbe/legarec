import { render, screen, within } from '@testing-library/react';
import QRCode from 'qrcode';
import { MemoryRouter } from 'react-router';
import { expect, it } from 'vitest';
import { ApplicationPage, GOOGLE_PLAY } from './ApplicationPage';

it('leads to the application in Google Play, by its button as by its QR code, and to the espace (24/12/2026)', async () => {
  render(<ApplicationPage />, { wrapper: MemoryRouter });
  expect(screen.getByRole('heading', { level: 1, name: 'Applications Legarec' })).toBeVisible();
  expect(GOOGLE_PLAY).toBe('https://play.google.com/store/apps/details?id=fr.legarec.espace');
  expect(screen.getByRole('link', { name: 'Télécharger sur Google Play' })).toHaveAttribute('href', GOOGLE_PLAY);
  const drawn = decodeURIComponent((await screen.findByRole('img', { name: 'QR code de la fiche Google Play' })).getAttribute('src')!.replace(/^[^,]*,/u, ''));
  expect(drawn).toBe(await QRCode.toString(GOOGLE_PLAY, { type: 'svg', errorCorrectionLevel: 'M', margin: 2, color: { dark: '#001B4D', light: '#FFFFFF' } }));
  expect(screen.getByRole('link', { name: 'Ouvrir l’espace' })).toHaveAttribute('href', '/');
});

it('says that Apple waits, and offers Windows and Mac as « Bientôt » until their installers are published (24/12/2026)', () => {
  render(<ApplicationPage />, { wrapper: MemoryRouter });
  expect(within(screen.getByRole('region', { name: 'iPhone et iPad' })).getByText('En attente de développement')).toBeVisible();
  const desktop = within(screen.getByRole('region', { name: 'Ordinateur' }));
  for (const system of ['Windows', 'Mac'])
    expect(desktop.getByRole('button', { name: new RegExp(`Télécharger pour ${system}`, 'u') })).toHaveAccessibleDescription('Bientôt disponible.');
});
