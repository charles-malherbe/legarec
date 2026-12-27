import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setupServer } from 'msw/node';
import { MemoryRouter } from 'react-router';
import { afterAll, afterEach, beforeAll, expect } from 'vitest';
import { App } from './app/App';
import { loadOtherPages } from './app/lazyPage';
import { handlers } from './mocks/handlers';
import { publicDataHandlers } from './mocks/publicData';
import { setAccount, state } from './mocks/state';

// Every page is there before the first test: what is checked is the screen, never the time its file takes (19/12/2026).
await loadOtherPages(async () => undefined);

/** Starts MSW for a test file and resets the simulated session between tests. */
export function mockApi() {
  const server = setupServer(...handlers, ...publicDataHandlers);
  beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
  afterEach(() => {
    server.resetHandlers();
    state.failures.clear();
    state.pending = null;
    state.wrongCodes = 0;
    state.priorities.clear();
    setAccount('none');
  });
  afterAll(() => server.close());
  return server;
}
export function openAs(account: string, path: string) {
  setAccount(account);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}
/** What the sheet of Facturation prints around its fields, the words of the document itself. */
export const sheetText = () => screen.getByRole('region', { name: /^(?:Facture|Devis|Contrat|Avoir) à remplir$/u }).textContent.replace(/\s+/gu, ' ');
/** The words of the page of the PDF, opened with « Voir le document », without its styles. */
export async function documentText() {
  const button = screen.getByRole('button', { name: 'Voir le document' });
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
  const frame = within(await screen.findByRole('dialog')).getByTitle<HTMLIFrameElement>(/^(?:Facture|Devis|Contrat|Avoir) /u);
  const { body } = new DOMParser().parseFromString(frame.srcdoc, 'text/html');
  body.querySelectorAll('style').forEach((item) => item.remove());
  return body.textContent.replace(/\s+/gu, ' ');
}
/** Calls the simulated API directly, to check what a role may do beyond the screens. */
export async function call(account: string, path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') {
  setAccount(account);
  return fetch(`/api${path}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
}

// Choosing an option scrolls to it, which jsdom cannot.
Element.prototype.scrollIntoView ??= () => undefined;
/** Chooses in a `ChampChoix`, as one types: the option whose text holds what is typed. */
export async function pick(field: HTMLElement, text: string) {
  await userEvent.click(field);
  await userEvent.clear(field);
  await userEvent.type(field, text);
  await userEvent.click(await screen.findByRole('option', { name: new RegExp(text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'u') }));
}

/** The figures of a page wait behind « Statistiques » (27/12/2026). */
export const showStatistics = async () => userEvent.click(await screen.findByRole('button', { name: 'Statistiques' }, { timeout: 5000 }));
