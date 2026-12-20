import '@testing-library/jest-dom/vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useState } from 'react';
import { Link, MemoryRouter, Route, Routes, useSearchParams } from 'react-router';
import { expect, it } from 'vitest';
import { AnnonceDePage, titreDePage } from './AnnonceDePage';

function Later() {
  const [name, setName] = useState('');
  return (
    <>
      <h1>{name}</h1>
      <button type="button" onClick={() => setName('Bâtiplus SAS')}>
        Charger
      </button>
    </>
  );
}
function Tabs() {
  const [, setParams] = useSearchParams();
  return (
    <>
      <h1>Liste</h1>
      <button type="button" onClick={() => setParams({ onglet: 'litige' })}>
        Litige
      </button>
    </>
  );
}
const open = () =>
  render(
    <StrictMode>
      <MemoryRouter initialEntries={['/debiteurs']}>
        <nav>
          <Link to="/debiteurs/b">Bâtiplus</Link>
        </nav>
        <AnnonceDePage section="Débiteurs" />
        <main>
          <Routes>
            <Route path="/debiteurs" element={<Tabs />} />
            <Route path="/debiteurs/b" element={<Later />} />
          </Routes>
        </main>
      </MemoryRouter>
    </StrictMode>,
  );

it('names the page, then the part of the portal, then the firm', () => {
  expect(titreDePage('Bâtiplus SAS', 'Débiteurs')).toBe('Bâtiplus SAS · Débiteurs · Legarec');
  expect(titreDePage('Débiteurs', 'Débiteurs')).toBe('Débiteurs · Legarec');
  expect(titreDePage('Connexion')).toBe('Connexion · Legarec');
});

it('titles the page from its h1 once its data came, and after a navigation puts the focus on it and says it', async () => {
  open();
  await waitFor(() => expect(document.title).toBe('Liste · Débiteurs · Legarec'));
  // The first load leaves the focus where the browser puts it.
  expect(screen.getByRole('heading', { name: 'Liste' })).not.toHaveFocus();
  await userEvent.click(screen.getByRole('link', { name: 'Bâtiplus' }));
  await act(async () => userEvent.click(screen.getByRole('button', { name: 'Charger' })));
  await waitFor(() => expect(document.title).toBe('Bâtiplus SAS · Débiteurs · Legarec'));
  expect(screen.getByRole('status')).toHaveTextContent('Bâtiplus SAS · Débiteurs · Legarec');
});

it('moves the focus to the title of the new page, not when only the tab changes', async () => {
  render(
    <MemoryRouter initialEntries={['/a']}>
      <nav>
        <Link to="/b">Aller</Link>
      </nav>
      <AnnonceDePage />
      <main>
        <Routes>
          <Route path="/a" element={<Tabs />} />
          <Route path="/b" element={<h1>Page B</h1>} />
        </Routes>
      </main>
    </MemoryRouter>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Litige' }));
  expect(screen.getByRole('button', { name: 'Litige' })).toHaveFocus();
  await userEvent.click(screen.getByRole('link', { name: 'Aller' }));
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Page B' })).toHaveFocus());
  expect(screen.getByRole('status')).toHaveTextContent('Page B · Legarec');
});

/** The page of the calls: one title while its data comes, another element once it is there. */
function Redrawn() {
  const [step, setStep] = useState(0);
  return (
    <>
      <h1 key={step}>Appels</h1>
      <button type="button" onClick={() => setStep(step + 1)}>
        Recevoir
      </button>
    </>
  );
}

it('gives the focus to the title drawn again with the data, unless the person went elsewhere', async () => {
  render(
    <MemoryRouter initialEntries={['/a']}>
      <nav>
        <Link to="/b">Aller</Link>
      </nav>
      <AnnonceDePage />
      <main>
        <Routes>
          <Route path="/a" element={<h1>Page A</h1>} />
          <Route path="/b" element={<Redrawn />} />
        </Routes>
      </main>
    </MemoryRouter>,
  );
  await userEvent.click(screen.getByRole('link', { name: 'Aller' }));
  const first = await screen.findByRole('heading', { name: 'Appels' });
  await waitFor(() => expect(first).toHaveFocus());
  // The data comes by itself: the focus is still on the title.
  const button = screen.getByRole('button', { name: 'Recevoir' });
  act(() => button.click());
  expect(first).not.toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Appels' })).toHaveFocus());
  // The person is on the button: the focus stays there.
  await userEvent.click(button);
  expect(button).toHaveFocus();
});
