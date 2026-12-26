import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setupServer } from 'msw/node';
import { MemoryRouter } from 'react-router';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { App } from '../../app/App';
import { handlers } from '../../mocks/handlers';
import { setAccount } from '../../mocks/state';

const server = setupServer(...handlers);
beforeAll(() => server.listen());
afterEach(() => {
  vi.unstubAllGlobals();
  setAccount('none');
});
afterAll(() => server.close());

const open = async () => {
  setAccount('cl');
  const user = userEvent.setup();
  const view = render(
    <MemoryRouter initialEntries={['/compte']}>
      <App />
    </MemoryRouter>,
  );
  await screen.findByRole('link', { name: /poste 101/u }, { timeout: 5000 });
  return { user, ...view };
};

it('shows the whole signature of the messages, and copies it with its colours (26/12/2026)', async () => {
  const { user, container } = await open();
  // The model chosen by the user: the gold bar, no picture and no address of the site.
  expect(container.innerHTML).toContain('#FCBE03');
  expect(screen.queryByRole('link', { name: /www\./u })).toBeNull();
  const given: Record<string, Blob>[] = [];
  vi.stubGlobal(
    'ClipboardItem',
    class {
      constructor(kinds: Record<string, Blob>) {
        given.push(kinds);
      }
    },
  );
  const write = vi.spyOn(navigator.clipboard, 'write').mockResolvedValue();
  await user.click(screen.getByRole('button', { name: 'Copier la signature' }));
  await waitFor(() => expect(write).toHaveBeenCalledOnce());
  expect(given[0]!['text/html']!.size).toBeGreaterThan(500);
  expect(await given[0]!['text/plain']!.text()).toBe(
    [
      'Camille LAURENT',
      'Responsable du recouvrement',
      'Tél. 01 87 88 02 98, poste 101',
      'cl@legarec.fr',
      '[ADRESSE DU CABINET]',
      '',
      'Ce message est confidentiel. S’il ne vous est pas destiné, merci de le signaler à l’expéditeur et de le supprimer.',
    ].join('\n'),
  );
  expect(await screen.findByText(/^Signature copiée/u)).toBeInTheDocument();
  expect(await axeViolations(container)).toEqual([]);
});

it('copies the words alone where the browser takes nothing else', async () => {
  const { user } = await open();
  vi.stubGlobal('ClipboardItem', undefined);
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  await user.click(screen.getByRole('button', { name: 'Copier la signature' }));
  await waitFor(() => expect(write).toHaveBeenCalledWith(expect.stringContaining('Camille LAURENT\nResponsable du recouvrement')));
});
