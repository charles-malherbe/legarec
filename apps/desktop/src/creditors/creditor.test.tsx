import { App } from '@legarec/espace/src/app/App';
import { HostContext } from '@legarec/espace/src/app/host';
import { setAccount } from '@legarec/espace/src/mocks/state';
import { mockApi } from '@legarec/espace/src/testing';
import { AffichageCompact } from '@legarec/ui';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axeViolations } from '../../../../packages/ui/src/testing';
import { DesktopFrame } from '../frame/DesktopFrame';
import { forgetNative } from '../testing/native';
import { CreditorWindow } from './CreditorWindow';

vi.mock('@tauri-apps/api/core', async () => ({ invoke: (await import('../testing/native')).invoke }));
vi.mock('@tauri-apps/api/webviewWindow', async () => {
  const { windowOf } = await import('../testing/native');
  const main = windowOf('main');
  return { getCurrentWebviewWindow: () => main };
});
mockApi();
afterEach(forgetNative);

const open = (account = 'ad', path = '/creanciers/md') => {
  setAccount(account);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <HostContext value={{ Frame: DesktopFrame, Creditor: CreditorWindow, quiet: true }}>
        <AffichageCompact value>
          <App />
        </AffichageCompact>
      </HostContext>
    </MemoryRouter>,
  ).container;
};
const ready = () => screen.findByRole('link', { name: 'Bâtiplus SAS' }, { timeout: 5000 });

describe('a creditor in the window of the application (02/01/2027)', () => {
  it('lists its own debtors only, with the pages of « Débiteurs », beside its mandate', async () => {
    const container = open();
    await ready();
    expect(screen.getByRole('heading', { level: 1, name: 'Matériaux Delta' })).toBeInTheDocument();
    const rows = within(screen.getByRole('table', { name: 'Dossiers' }))
      .getAllByRole('row')
      .slice(1);
    expect(screen.getByRole('navigation', { name: 'Pagination des débiteurs' })).toHaveTextContent(`1–${rows.length} sur ${rows.length} débiteurs`);
    expect(screen.queryByRole('link', { name: 'Hélio Énergie' })).not.toBeInTheDocument();
    expect(await screen.findByRole('complementary', { name: 'Mandat et contact' })).toHaveTextContent('Honoraires amiable');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows the debtor chosen in place of the mandate, and comes back to it', async () => {
    open();
    await userEvent.click(await ready());
    expect(await screen.findByRole('complementary', { name: 'Dossier sélectionné' })).toHaveTextContent('Bâtiplus SAS');
    expect(screen.queryByRole('complementary', { name: 'Mandat et contact' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Revenir au créancier' }));
    expect(await screen.findByRole('complementary', { name: 'Mandat et contact' })).toBeInTheDocument();
  });

  it('keeps the other sections of the creditor, and gives a claims officer no right to change it', async () => {
    open('hb', '/creanciers/md?onglet=convention');
    expect(await screen.findByRole('heading', { name: 'Convention de mandat' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Interlocuteur créancier' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Modifier/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Ajouter un débiteur/ })).not.toBeInTheDocument();
  });
});
