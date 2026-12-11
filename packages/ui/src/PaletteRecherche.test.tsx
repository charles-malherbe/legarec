import { createSpotlight } from '@mantine/spotlight';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { PaletteRecherche, type SearchHit } from './PaletteRecherche';
import { axeViolations, renderUi } from './testing';

Element.prototype.scrollIntoView = vi.fn();
const hit = (id: string, group: string): SearchHit => ({ id, group, title: `Titre ${id}`, sub: 'Page', href: `/${id}`, initials: '→' });
const HITS = [hit('a', 'Débiteurs'), hit('p', 'Pages'), hit('b', 'Débiteurs')];
const opened = vi.fn();
const [store, { open, close }] = createSpotlight();
function Palette() {
  const [query, setQuery] = useState('');
  return (
    <PaletteRecherche
      store={store}
      onClose={close}
      query={query}
      onQuery={setQuery}
      hits={query === 'rien' ? [] : query ? HITS : HITS.slice(0, 1)}
      onOpen={(item) => opened(item.id)}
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
