import { readFileSync } from 'node:fs';
import { screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Tableau } from './Tableau';
import { renderUi } from './testing';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

it('never cuts a figure: label, amount and subtitle go to the next line', () => {
  expect(read('./Indicateur.module.css')).not.toMatch(/text-overflow|white-space: nowrap/u);
});
it('gives each cell its label, for the cards shown from 150 % of text', () => {
  renderUi(
    <Tableau
      caption="Factures"
      columns={[
        { key: 'ref', label: 'Référence', value: (row: { ref: string; amount: string }) => row.ref },
        { key: 'amount', label: 'Montant', align: 'right', value: (row) => row.amount },
      ]}
      rows={[{ ref: 'F-2026-118', amount: '1 284 560 €' }]}
      rowId={(row) => row.ref}
    />,
  );
  expect(screen.getByRole('group', { name: 'Factures' })).toHaveAttribute('data-cards');
  expect(screen.getByText('1 284 560 €').closest('td')).toHaveAttribute('data-label', 'Montant');
  // The cards only take effect from 150 %, and a long table keeps scrolling.
  expect(read('./Tableau.module.css')).toMatch(/data-text-size='150'.*\.root\[data-cards\]/u);
});
