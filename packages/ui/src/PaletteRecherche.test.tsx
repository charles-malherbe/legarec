import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, useSyncExternalStore } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { matchedParts, PaletteRecherche, type SearchHit } from './PaletteRecherche';
import { axeViolations, renderUi } from './testing';

Element.prototype.scrollIntoView = vi.fn();
const hit = (id: string, group: string, kind: SearchHit['kind']): SearchHit => ({
  id,
  group,
  title: `Titre ${id}`,
  sub: 'Page',
  href: `/${id}`,
  initials: '→',
  kind,
});
const HITS = [hit('a', 'Débiteurs', 'debtor'), hit('p', 'Pages', 'page'), hit('b', 'Débiteurs', 'debtor')];
const opened = vi.fn();
// Whether the palette is open, outside the component as the store of the Topbar was.
const shownStore = { value: false, listeners: new Set<() => void>() };
const setShown = (value: boolean) => {
  shownStore.value = value;
  shownStore.listeners.forEach((listener) => listener());
};
const useShown = () =>
  useSyncExternalStore(
    (listener) => {
      shownStore.listeners.add(listener);
      return () => shownStore.listeners.delete(listener);
    },
    () => shownStore.value,
  );
const open = () => setShown(true);
const close = () => setShown(false);
afterEach(() => act(() => close()));
function Palette({ error, onRetry }: { error?: boolean; onRetry?: () => void }) {
  const [query, setQuery] = useState('');
  const shown = useShown();
  return (
    <PaletteRecherche
      opened={shown}
      onClose={close}
      query={query}
      onQuery={setQuery}
      hits={query === 'rien' ? [] : query ? HITS : HITS.slice(0, 1)}
      onOpen={(item) => opened(item.id)}
      error={error}
      onRetry={onRetry}
    />
  );
}
const input = () => screen.findByPlaceholderText('Débiteur, SIRET, SIREN, facture…');
const active = () => document.getElementById(screen.getByRole('combobox').getAttribute('aria-activedescendant') ?? '')?.textContent;

it('is a named window whose list is followed by the arrows, in the order of the screen', async () => {
  renderUi(<Palette />);
  act(() => open());
  const field = await input();
  await waitFor(() => expect(field).toHaveFocus());
  expect(screen.getByRole('dialog', { name: 'Rechercher dans Legarec' })).toBeVisible();
  expect(await axeViolations(document.body)).toEqual([]);
  await userEvent.type(field, 'titre');
  expect(screen.getByRole('group', { name: 'Débiteurs' })).toBeVisible();
  await waitFor(() => expect(active()).toContain('Titre a'));
  await userEvent.keyboard('{ArrowDown}');
  await waitFor(() => expect(active()).toContain('Titre b'));
  expect(screen.getByRole('option', { selected: true })).toHaveTextContent('Titre b');
  await userEvent.keyboard('{Enter}');
  expect(opened).toHaveBeenCalledWith('b');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('opens the first answer with Entrée, and says when there is none', async () => {
  opened.mockClear();
  renderUi(<Palette />);
  act(() => open());
  await userEvent.type(await input(), 'rien');
  expect(screen.getByRole('status')).toHaveTextContent('Aucun résultat pour « rien ».');
  expect(screen.queryByRole('listbox')).toBeNull();
  await userEvent.keyboard('{Enter}');
  expect(opened).not.toHaveBeenCalled();
  await userEvent.type(await input(), 't');
  await waitFor(() => expect(active()).toContain('Titre a'));
  await userEvent.keyboard('{Enter}');
  expect(opened).toHaveBeenCalledWith('a');
});

it('says how many results there are, and shows the words typed in each of them (13/12/2026)', async () => {
  renderUi(<Palette />);
  act(() => open());
  await userEvent.type(await input(), 'TITRE b');
  expect(screen.getByRole('status')).toHaveTextContent('3 résultats');
  const marked = (name: RegExp) => [...screen.getByRole('option', { name }).querySelectorAll('mark')].map((mark) => mark.textContent);
  expect(marked(/Titre b/)).toEqual(['Titre', 'b']);
  expect(marked(/Titre a/)).toEqual(['Titre']);
  // A page shows what it is: its mark is an icon, not a letter.
  expect(screen.getByRole('option', { name: /Titre p/ }).querySelector('[data-kind="page"] svg')).not.toBeNull();
});

it('keeps a SIRET whole, out of reach of the click-to-call extension, the words typed in bold within it (13/12/2026)', async () => {
  const company: SearchHit = { ...hit('s', 'Débiteurs', 'debtor'), sub: 'SIRET 512 384 920 00027 · Paris' };
  function WithCompany() {
    const [query, setQuery] = useState('');
    const shown = useShown();
    return <PaletteRecherche opened={shown} onClose={close} query={query} onQuery={setQuery} hits={[company]} onOpen={() => undefined} />;
  }
  renderUi(<WithCompany />);
  act(() => open());
  await userEvent.type(await input(), '512 paris');
  const option = await screen.findByRole('option', { name: /Titre s/ });
  await waitFor(() => expect(option.querySelectorAll('mark')).toHaveLength(2));
  const numbers = option.querySelectorAll('code');
  expect(numbers).toHaveLength(1);
  expect(numbers[0]).toHaveTextContent('512 384 920 00027');
  expect([...numbers[0]!.querySelectorAll('mark')].map((mark) => mark.textContent)).toEqual(['512']);
  expect(option).toHaveTextContent('SIRET 512 384 920 00027 · Paris');
});

it('says that the search failed, never « Aucun résultat », and tries again (13/12/2026)', async () => {
  const retry = vi.fn();
  renderUi(<Palette error onRetry={retry} />);
  act(() => open());
  const field = await input();
  await userEvent.type(field, 'rien');
  expect(screen.getByRole('alert')).toHaveTextContent('Les débiteurs, créanciers et factures n’ont pas pu être cherchés : le serveur n’a pas répondu.');
  expect(screen.queryByText(/Aucun résultat/)).toBeNull();
  expect(await axeViolations(document.body)).toEqual([]);
  await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
  expect(retry).toHaveBeenCalledOnce();
  expect(field).toHaveFocus();
});

it('empties the field, from the field itself or when nothing is found', async () => {
  renderUi(<Palette />);
  act(() => open());
  const field = await input();
  await userEvent.type(field, 'rien');
  const [beside, below] = screen.getAllByRole('button', { name: 'Effacer la recherche' });
  await userEvent.click(below!);
  expect(field).toHaveValue('');
  expect(field).toHaveFocus();
  expect(screen.getByRole('option', { name: /Titre a/ })).toBeVisible();
  expect(beside).not.toBeInTheDocument();
  await userEvent.type(field, 'titre');
  await userEvent.click(screen.getByRole('button', { name: 'Effacer la recherche' }));
  expect(field).toHaveValue('');
});

it('lets the mouse choose as the arrows do, one result at a time', async () => {
  renderUi(<Palette />);
  act(() => open());
  await userEvent.type(await input(), 'titre');
  await userEvent.hover(screen.getByRole('option', { name: /Titre b/ }));
  await waitFor(() => expect(screen.getByRole('option', { selected: true })).toHaveTextContent('Titre b'));
  expect(active()).toContain('Titre b');
  expect(document.querySelectorAll('[data-selected]')).toHaveLength(1);
});

it('closes with « Fermer », shown when the window takes the whole screen', async () => {
  renderUi(<Palette />);
  act(() => open());
  await input();
  await userEvent.click(screen.getByRole('button', { name: 'Fermer' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('finds the words typed without their accents nor capitals, and a number without its spaces', () => {
  expect(matchedParts('Bâtiplus SAS', 'BATI sas')).toEqual([
    [0, 4],
    [9, 12],
  ]);
  expect(matchedParts('SIRET 512 334 871 00088', '512334')).toEqual([[6, 13]]);
  expect(matchedParts('Échéanciers', 'echeanc')).toEqual([[0, 7]]);
  expect(matchedParts('Relances · relance 2', 'rel')).toEqual([
    [0, 3],
    [11, 14],
  ]);
  expect(matchedParts('Relances', '  ')).toEqual([]);
});
