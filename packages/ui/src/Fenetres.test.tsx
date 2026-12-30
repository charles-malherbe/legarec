import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { FenetresProvider, useFenetre, useSuiviFenetre } from './Fenetres';
import { axeViolations, renderUi } from './testing';

function Openers() {
  const open = useFenetre();
  return ['Facture', 'Preuve', 'Contrat'].map((title) => (
    <button key={title} onClick={() => open({ id: title, title, content: <p>Contenu {title}</p> })}>
      {title}
    </button>
  ));
}
const start = () =>
  renderUi(
    <FenetresProvider>
      <Openers />
    </FenetresProvider>,
  );
const opened = () => screen.queryAllByRole('dialog').map((node) => node.getAttribute('aria-label'));

it('opens two windows at most, one on each side', async () => {
  start();
  await userEvent.click(screen.getByRole('button', { name: 'Facture' }));
  await userEvent.click(screen.getByRole('button', { name: 'Preuve' }));
  expect(opened()).toEqual(['Facture', 'Preuve']);
  const left = (name: string) => parseInt(screen.getByRole('dialog', { name }).style.left, 10);
  expect(left('Facture')).toBeLessThan(left('Preuve'));
  await userEvent.click(screen.getByRole('button', { name: 'Contrat' }));
  expect(opened()).toEqual(['Preuve', 'Contrat']);
  expect(await axeViolations(document.body)).toEqual([]);
});
it('opens once the same one', async () => {
  start();
  await userEvent.click(screen.getByRole('button', { name: 'Facture' }));
  await userEvent.click(screen.getByRole('button', { name: 'Facture' }));
  expect(opened()).toEqual(['Facture']);
});
it('is placed and closed with the keyboard, and gives the focus back', async () => {
  start();
  const opener = screen.getByRole('button', { name: 'Facture' });
  await userEvent.click(opener);
  const box = screen.getByRole('dialog', { name: 'Facture' });
  expect(box).toContainElement(document.activeElement as HTMLElement);
  const before = box.style.left;
  await userEvent.tab();
  expect(within(box).getByRole('button', { name: 'À gauche : Facture' })).toHaveFocus();
  await userEvent.tab();
  await userEvent.keyboard('{Enter}');
  expect(box.style.left).not.toBe(before);
  await userEvent.keyboard('{Escape}');
  expect(opened()).toEqual([]);
  expect(opener).toHaveFocus();
});
it('shows what the page shows now in a window left open, opens none by itself, and closes it', async () => {
  function Page() {
    const open = useFenetre();
    const follow = useSuiviFenetre();
    return (
      <>
        <button onClick={() => open({ id: 'apercu', title: 'Facture 1', content: <p>Première page</p> })}>Voir</button>
        <button onClick={() => follow('apercu', { title: 'Facture 2', content: <p>Page suivante</p> })}>Écrire</button>
        <button onClick={() => follow('apercu', null)}>Quitter</button>
      </>
    );
  }
  renderUi(
    <FenetresProvider>
      <Page />
    </FenetresProvider>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Écrire' }));
  expect(opened()).toEqual([]);
  await userEvent.click(screen.getByRole('button', { name: 'Voir' }));
  const place = screen.getByRole('dialog', { name: 'Facture 1' }).style.left;
  await userEvent.click(screen.getByRole('button', { name: 'Écrire' }));
  const window = screen.getByRole('dialog', { name: 'Facture 2' });
  expect(within(window).getByText('Page suivante')).toBeVisible();
  expect(within(window).queryByText('Première page')).toBeNull();
  expect(window.style.left).toBe(place);
  await userEvent.click(screen.getByRole('button', { name: 'Quitter' }));
  expect(opened()).toEqual([]);
});
