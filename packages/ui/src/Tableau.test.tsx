import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { Tableau } from './Tableau';

const rows = ['C', 'A', 'B'].map((name) => ({ name }));
const drawn = () =>
  within(screen.getAllByRole('rowgroup')[1]!)
    .getAllByRole('row')
    .map((row) => `${row.textContent}${row.hasAttribute('data-striped') ? ' grey' : ''}`);

it('greys one row in two in the order shown, once sorted too, in every table unless told otherwise (24/12/2026)', async () => {
  const columns = [{ key: 'name', label: 'Nom', value: (row: { name: string }) => row.name, sortValue: (row: { name: string }) => row.name }];
  const { rerender } = render(<Tableau columns={columns} rows={rows} rowId={(row) => row.name} />);
  expect(drawn()).toEqual(['C', 'A grey', 'B']);
  await userEvent.click(screen.getByRole('button', { name: 'Nom' }));
  expect(drawn()).toEqual(['A', 'B grey', 'C']);
  rerender(<Tableau striped={false} columns={columns} rows={rows} rowId={(row) => row.name} />);
  expect(drawn()).toEqual(['A', 'B', 'C']);
});

it('sorts words as a French dictionary does and figures by their value (27/12/2026)', async () => {
  type Row = { name: string; amount: number };
  const columns = [
    { key: 'name', label: 'Nom', value: (row: Row) => row.name, sortValue: (row: Row) => row.name },
    { key: 'amount', label: 'Montant', value: (row: Row) => `${row.amount}`, sortValue: (row: Row) => row.amount },
  ];
  const list = [
    { name: 'TransAlp', amount: 9 },
    { name: 'Énergies', amount: 100 },
    { name: 'crédit', amount: 20 },
    { name: 'Matériaux', amount: -5 },
  ];
  render(<Tableau striped={false} columns={columns} rows={list} rowId={(row) => row.name} />);
  await userEvent.click(screen.getByRole('button', { name: 'Nom' }));
  expect(drawn()).toEqual(['crédit20', 'Énergies100', 'Matériaux-5', 'TransAlp9']);
  await userEvent.click(screen.getByRole('button', { name: 'Montant' }));
  expect(drawn()).toEqual(['Énergies100', 'crédit20', 'TransAlp9', 'Matériaux-5']);
});
