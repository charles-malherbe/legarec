import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { expect, it } from 'vitest';
import { FenetresProvider, useFenetre } from './Fenetres';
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
    <MemoryRouter>
      <FenetresProvider>
        <Openers />
      </FenetresProvider>
    </MemoryRouter>,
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
