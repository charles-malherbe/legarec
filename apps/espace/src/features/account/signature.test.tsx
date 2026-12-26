import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { getResponse, http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { MemoryRouter } from 'react-router';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { App } from '../../app/App';
import { handlers } from '../../mocks/handlers';
import { setAccount } from '../../mocks/state';

const server = setupServer(...handlers);
beforeAll(() => server.listen());
afterEach(() => {
  server.resetHandlers();
  setAccount('none');
});
afterAll(() => server.close());
const open = () => {
  setAccount('cl');
  render(
    <MemoryRouter initialEntries={['/compte']}>
      <App />
    </MemoryRouter>,
  );
};

it('shows the signature as the messages carry it: emblem, colours of the firm, three links, and nothing that runs', async () => {
  open();
  const frame = await screen.findByTitle('Votre signature e-mail');
  expect(frame).toHaveAttribute('sandbox', '');
  const html = frame.getAttribute('srcdoc') ?? '';
  expect(html).toMatch(/^<!DOCTYPE html>/u);
  for (const said of ['Content-Security-Policy', 'https://media.legarec.fr/marque/legarec-embleme-couleur.png', '#FCBE03', 'href="tel:', 'href="mailto:', 'href="https://www.legarec.fr"'])
    expect(html).toContain(said);
});

it('keeps the text of the signature while the firm has not given its telephone or its address', async () => {
  server.use(
    http.get('/api/account', async ({ request }) => {
      const answer = (await (await getResponse(handlers, request))!.json()) as object;
      return HttpResponse.json({ ...answer, signatureHtml: null });
    }),
  );
  open();
  expect(await screen.findByText(/Responsable du recouvrement\s+\S+@legarec\.fr/u)).toBeInTheDocument();
  expect(screen.queryByTitle('Votre signature e-mail')).toBeNull();
});
