import { screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Droit, DROIT_LOOK } from './Droit';
import { Legende } from './Legende';
import { Matrice } from './Matrice';
import { axeViolations, renderUi } from './testing';

const COLUMNS = [
  { key: 'dev', label: 'Développeur' },
  { key: 'dir', label: 'Directeur', note: 'Votre rôle' },
];
const GROUPS = [
  {
    key: 'config',
    title: 'Configuration',
    rows: [
      {
        key: 'tech',
        label: 'Modifier la configuration technique',
        cells: { dev: <Droit access="delegated" label="Par délégation" detail="technique" />, dir: <Droit access="yes" label="Oui" /> },
      },
    ],
  },
  {
    key: 'cases',
    title: 'Dossiers',
    rows: [
      {
        key: 'read',
        label: 'Voir les dossiers',
        detail: 'Selon le rôle.',
        cells: { dev: <Droit access="no" label="Non" />, dir: <Droit access="limited" label="Ses dossiers" /> },
      },
    ],
  },
];

it('writes the words of each right, its mark only repeating them', async () => {
  renderUi(<Droit access="delegated" label="Par délégation" detail="technique" />);
  const right = screen.getByText('Par délégation').parentElement!.parentElement!;
  // Read whole, the words and the precision keep a space between them.
  expect(right).toHaveTextContent('Par délégation technique');
  expect(right).toHaveAttribute('data-access', 'delegated');
  expect(right.querySelector('[aria-hidden] svg')).not.toBeNull();
  expect(await axeViolations(document.body)).toEqual([]);
  // Four kinds, four shapes: they read without colour.
  expect(new Set(Object.values(DROIT_LOOK).map((look) => look.icon)).size).toBe(4);
});

it('groups the rows under their theme, each cell named by its row and its column', async () => {
  renderUi(<Matrice caption="Rôles et permissions" hideCaption rowHeader="Action" columns={COLUMNS} groups={GROUPS} highlight="dir" />);
  const table = screen.getByRole('table', { name: 'Rôles et permissions' });
  expect(screen.getByRole('group', { name: 'Rôles et permissions' })).toHaveAttribute('tabindex', '0');
  expect(
    within(table.querySelector('thead')!)
      .getAllByRole('columnheader')
      .map((cell) => cell.textContent),
  ).toEqual(['Action', 'Développeur', 'Directeur Votre rôle']);
  expect(within(table).getAllByRole('rowgroup')).toHaveLength(3);
  expect(within(table).getByRole('rowheader', { name: 'Voir les dossiers Selon le rôle.' })).toBeVisible();
  const row = within(table).getByRole('rowheader', { name: 'Modifier la configuration technique' }).closest('tr')!;
  const cells = within(row).getAllByRole('cell');
  expect(cells.map((cell) => cell.textContent)).toEqual(['Par délégation technique', 'Oui']);
  // A card names the column before its cell; the role of whoever reads is set apart.
  expect(cells.map((cell) => cell.getAttribute('data-label'))).toEqual(['Développeur', 'Directeur · Votre rôle']);
  expect(cells.map((cell) => cell.hasAttribute('data-highlight'))).toEqual([false, true]);
  expect(within(table).getByText('Configuration').closest('th')).toHaveAttribute('scope', 'rowgroup');
  expect(await axeViolations(document.body)).toEqual([]);
});

it('lets a legend draw its terms as the page does', () => {
  renderUi(<Legende title="Comment lire le tableau" items={[{ term: 'Oui', mark: <Droit access="yes" label="Oui" />, text: 'Droit propre du rôle.' }]} />);
  const term = screen.getByRole('term');
  expect(term).toHaveTextContent('Oui');
  expect(term.querySelector('[data-access="yes"]')).not.toBeNull();
  expect(screen.getByRole('definition')).toHaveTextContent('Droit propre du rôle.');
});
