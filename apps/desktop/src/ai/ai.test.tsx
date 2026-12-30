import { App } from '@legarec/espace/src/app/App';
import { HostContext, WEB } from '@legarec/espace/src/app/host';
import { setAccount } from '@legarec/espace/src/mocks/state';
import { mockApi } from '@legarec/espace/src/testing';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aiReady } from './ready';

const notify = vi.hoisted(() => vi.fn(() => Promise.resolve(true)));
vi.mock('@legarec/platform', async (original) => ({ ...(await original<object>()), notify }));
mockApi();
afterEach(() => {
  notify.mockClear();
  vi.restoreAllMocks();
});

describe('what the AI was asked, once ready', () => {
  it('is said by a notification of the computer only when the window is not looked at', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    aiReady('Le résumé de l’appel est prêt : il attend votre validation.');
    expect(notify).not.toHaveBeenCalled();
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    aiReady('Le résumé de l’appel est prêt : il attend votre validation.');
    expect(notify).toHaveBeenCalledExactlyOnceWith('Assistant IA', 'Le résumé de l’appel est prêt : il attend votre validation.');
  });

  it('is told to the host when the summary of a call asked by « Résumer » has come, and applies nothing', async () => {
    const ready = vi.fn();
    setAccount('cl');
    render(
      <MemoryRouter initialEntries={['/appels']}>
        <HostContext value={{ ...WEB, aiReady: ready, quiet: true }}>
          <App />
        </HostContext>
      </MemoryRouter>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Raccrocher' }, { timeout: 5000 }));
    expect(ready).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole('button', { name: 'Résumer' }));
    expect(await screen.findByText('Assistant IA · résumé de l’appel')).toBeVisible();
    await waitFor(() => expect(ready).toHaveBeenCalledExactlyOnceWith('Le résumé de l’appel est prêt : il attend votre validation.'));
    // No name of a debtor in the words, and the sheet is still to qualify.
    expect(screen.getByText('À qualifier')).toBeVisible();
  });
});
