import { App } from '@legarec/espace/src/app/App';
import { HostContext } from '@legarec/espace/src/app/host';
import { setAccount } from '@legarec/espace/src/mocks/state';
import { mockApi } from '@legarec/espace/src/testing';
import { setNativeHost, type NativeHost } from '@legarec/platform';
import { AffichageCompact } from '@legarec/ui';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axeViolations } from '../../../../packages/ui/src/testing';
import { DesktopFrame } from '../frame/DesktopFrame';
import { forgetNative } from '../testing/native';
import { AccountWindow } from './AccountWindow';

vi.mock('@tauri-apps/api/core', async () => ({ invoke: (await import('../testing/native')).invoke }));
vi.mock('@tauri-apps/api/webviewWindow', async () => {
  const { windowOf } = await import('../testing/native');
  const main = windowOf('main');
  return { getCurrentWebviewWindow: () => main };
});
mockApi();
afterEach(() => {
  forgetNative();
  setNativeHost(null);
});

const open = (path = '/compte', account = 'ad') => {
  setAccount(account);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <HostContext value={{ Frame: DesktopFrame, Account: AccountWindow, quiet: true }}>
        <AffichageCompact value>
          <App />
        </AffichageCompact>
      </HostContext>
    </MemoryRouter>,
  ).container;
};
const column = async () => within(await screen.findByRole('navigation', { name: 'Sections du compte' }, { timeout: 5000 }));
const sectionTitle = () =>
  screen.getByRole('heading', { level: 2, name: /^(Profil|Activité|Sécurité et connexion|Coffre|Notifications|Préférences|Kit média|Kit modèles)$/u });

describe('« Mon compte » in the desktop application', () => {
  it('says who is signed in, and gathers the sections of the web application by what they are about', async () => {
    const container = open();
    const nav = await column();
    expect(nav.getByText('Marie DUBREUIL')).toBeVisible();
    expect(nav.getByText('Directeur')).toBeVisible();
    for (const group of ['Moi', 'Sécurité', 'Réglages', 'Cabinet']) expect(nav.getByRole('group', { name: group })).toBeVisible();
    expect(
      within(nav.getByRole('group', { name: 'Sécurité' }))
        .getAllByRole('button')
        .map((item) => item.textContent),
    ).toEqual([expect.stringContaining('Sécurité et connexion'), expect.stringContaining('Coffre')]);
    // No tabs here: the column is the only way through the sections.
    expect(screen.queryByRole('tablist', { name: 'Sections du compte' })).toBeNull();
    expect(sectionTitle()).toHaveTextContent('Profil');
    expect(await screen.findByRole('heading', { name: 'Informations personnelles' }, { timeout: 5000 })).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('opens the section named in the address, under its name and what it holds', async () => {
    open('/compte?onglet=securite');
    await column();
    expect(sectionTitle()).toHaveTextContent('Sécurité et connexion');
    expect(screen.getByText(/^Mot de passe, double authentification, sessions ouvertes/u)).toBeVisible();
    // The parts of a long section are named at its head, to jump to them.
    const parts = within(await screen.findByRole('navigation', { name: 'Dans cette section' }, { timeout: 5000 }));
    expect(parts.getAllByRole('button').map((item) => item.textContent)).toEqual(
      expect.arrayContaining(['Mot de passe', 'Double authentification', 'Sessions actives']),
    );
    const jumped = vi.fn();
    const card = screen.getByRole('heading', { name: 'Sessions actives' }).closest('section')!;
    card.scrollIntoView = jumped;
    await userEvent.click(parts.getByRole('button', { name: 'Sessions actives' }));
    expect(jumped).toHaveBeenCalledOnce();
  });

  it('goes from one section to another from the column, and keeps it in the address', async () => {
    open();
    const nav = await column();
    await userEvent.click(nav.getByRole('button', { name: /Préférences/u }));
    await waitFor(() => expect(sectionTitle()).toHaveTextContent('Préférences'));
    expect(nav.getByRole('button', { name: /Préférences/u })).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByRole('heading', { name: 'Affichage' })).toBeVisible();
    // A short section names no parts.
    expect(screen.queryByRole('navigation', { name: 'Dans cette section' })).toBeNull();
  });

  it('says in the column that the double authentication waits to be turned on', async () => {
    open();
    const nav = await column();
    expect(await nav.findByRole('button', { name: /Sécurité et connexion.*Double authentification à activer/u }, { timeout: 5000 })).toBeVisible();
  });

  it('holds the Word files of the web application, and says once where one was saved', async () => {
    const saveFile = vi.fn();
    setNativeHost({ send: (path: string, init: RequestInit) => fetch(`/api${path}`, init), saveFile } as unknown as NativeHost);
    open('/compte?onglet=kit-modeles');
    await column();
    expect(sectionTitle()).toHaveTextContent('Kit modèles');
    const take = await screen.findByRole('button', { name: 'Télécharger : Facture' }, { timeout: 5000 });
    expect(screen.getByRole('button', { name: 'Aperçu : Facture' })).toBeVisible();
    await userEvent.click(take);
    await waitFor(() => expect(saveFile).toHaveBeenCalledWith(expect.any(Blob), 'modele-facture.docx'), { timeout: 5000 });
    // The frame of the application says it itself, once the file is on the computer.
    await waitFor(() => expect(take).toBeEnabled());
    expect(screen.queryByText('Fichier Word téléchargé.')).toBeNull();
  });
});
