import { render, screen, within } from '@testing-library/react';
import QRCode from 'qrcode';
import { MemoryRouter } from 'react-router';
import { expect, it } from 'vitest';
import { ApplicationPage, GOOGLE_PLAY } from './ApplicationPage';

it('leads to the application in Google Play, by its button as by its QR code, and to the espace (24/12/2026)', async () => {
  render(<ApplicationPage />, { wrapper: MemoryRouter });
  expect(screen.getByRole('heading', { level: 1, name: 'Application Android Legarec' })).toBeVisible();
  expect(GOOGLE_PLAY).toBe('https://play.google.com/store/apps/details?id=fr.legarec.espace');
  expect(screen.getByRole('link', { name: 'Disponible sur Google Play' })).toHaveAttribute('href', GOOGLE_PLAY);
  const drawn = decodeURIComponent((await screen.findByRole('img', { name: 'QR code de la fiche Google Play' })).getAttribute('src')!.replace(/^[^,]*,/u, ''));
  expect(drawn).toBe(await QRCode.toString(GOOGLE_PLAY, { type: 'svg', errorCorrectionLevel: 'M', margin: 2, color: { dark: '#001B4D', light: '#FFFFFF' } }));
  expect(within(screen.getByRole('main')).getAllByRole('link', { name: 'espace.legarec.fr' })).toHaveLength(2);
  // The legal pages are those of the espace: this address has none.
  expect(screen.getByRole('link', { name: 'Mentions légales' })).toHaveAttribute('href', 'https://espace.legarec.fr/mentions-legales');
});
