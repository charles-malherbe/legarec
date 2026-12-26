import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import QRCode from 'qrcode';
import { MemoryRouter } from 'react-router';
import { expect, it } from 'vitest';
import { ApplicationPage, DESKTOP, GOOGLE_PLAY } from './ApplicationPage';

it('leads to the application in Google Play, by its button as by its QR code, and back to the sign-in (24/12/2026)', async () => {
  render(<ApplicationPage />, { wrapper: MemoryRouter });
  expect(screen.getByRole('heading', { level: 1, name: 'Applications Legarec' })).toBeVisible();
  expect(GOOGLE_PLAY).toBe('https://play.google.com/store/apps/details?id=fr.legarec.espace');
  expect(screen.getByRole('link', { name: 'Télécharger sur Google Play' })).toHaveAttribute('href', GOOGLE_PLAY);
  const drawn = decodeURIComponent((await screen.findByRole('img', { name: 'QR code de la fiche Google Play' })).getAttribute('src')!.replace(/^[^,]*,/u, ''));
  expect(drawn).toBe(await QRCode.toString(GOOGLE_PLAY, { type: 'svg', errorCorrectionLevel: 'M', margin: 2, color: { dark: '#001B4D', light: '#FFFFFF' } }));
  expect(screen.getByRole('link', { name: 'Retour à la connexion' })).toHaveAttribute('href', '/connexion');
});

it('gives the installers of Windows and Mac with what each system will ask behind an « i » (26/12/2026)', async () => {
  render(<ApplicationPage />, { wrapper: MemoryRouter });
  const desktop = within(screen.getByRole('region', { name: 'Ordinateur' }));
  expect(desktop.getByRole('link', { name: 'Télécharger pour Windows' })).toHaveAttribute('href', DESKTOP.windows);
  expect(desktop.getByRole('link', { name: 'Télécharger pour Mac' })).toHaveAttribute('href', DESKTOP.mac);
  for (const address of Object.values(DESKTOP)) expect(address).toMatch(/^https:\/\/github\.com\/charles-malherbe\/legarec\/releases\/download\/bureau-v/u);
  expect(screen.queryByText(/Exécuter quand même/u)).toBeNull();
  await userEvent.click(desktop.getByRole('button', { name: 'Informations : Ordinateur' }));
  expect(await screen.findByRole('dialog', { name: 'Ordinateur' })).toHaveTextContent(/Exécuter quand même/u);
  expect(screen.queryByText(/iPhone/u)).toBeNull();
});
