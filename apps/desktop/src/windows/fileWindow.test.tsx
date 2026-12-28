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

vi.mock('@tauri-apps/api/core', async () => ({ invoke: (await import('../testing/native')).invoke }));
vi.mock('@tauri-apps/api/webviewWindow', async () => {
  const { windowOf } = await import('../testing/native');
  const main = windowOf('main');
  return { getCurrentWebviewWindow: () => main };
});
mockApi();
afterEach(forgetNative);

const open = (path: string, account = 'cl') => {
  setAccount(account);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <HostContext value={{ Frame: DesktopFrame, quiet: true }}>
        <AffichageCompact value>
          <App />
        </AffichageCompact>
      </HostContext>
    </MemoryRouter>,
  ).container;
};

describe('a file in the application', () => {
  it('keeps where the debtor stands beside every section', async () => {
    const container = open('/debiteurs/demo');
    const about = within(await screen.findByRole('complementary', { name: 'Informations du dossier' }, { timeout: 5000 }));
    expect(about.getByText('Prochaine action')).toBeVisible();
    expect(about.getByText('Relances envoyées')).toBeVisible();
    // Once in the page: the head of the web application says it above.
    expect(screen.getAllByText('Relances envoyées')).toHaveLength(1);
    await userEvent.click(screen.getByRole('tab', { name: /^Échanges/u }));
    expect(about.getByText('Prochaine action')).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('gives each part of a creditor its own scroll', async () => {
    const container = open('/creanciers/demo');
    expect(await screen.findByRole('complementary', { name: 'Mandat et contact' }, { timeout: 5000 })).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: 'Activité' }));
    expect(screen.queryByRole('complementary', { name: 'Mandat et contact' })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });
});
