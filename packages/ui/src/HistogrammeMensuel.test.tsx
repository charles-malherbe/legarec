import { screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { HistogrammeMensuel } from './HistogrammeMensuel';
import { axeViolations, renderUi } from './testing';

const MONTHS = [
  { label: 'Sept.', amount: 9_810_000 },
  { label: 'Oct.', amount: 11_420_000 },
  { label: 'Nov.', amount: 12_840_000 },
];
const thousands = (amount: number) => `${Math.round(amount / 100_000)} k€`;

it('draws a bar a month that says them, each month and its figure written under its bar, and the goal in its legend', async () => {
  renderUi(<HistogrammeMensuel label="Recouvré par mois" data={MONTHS} target={12_000_000} valueFormatter={thousands} />);
  expect(screen.getByRole('img', { name: 'Recouvré par mois : Sept. 98 k€, Oct. 114 k€, Nov. 128 k€ ; objectif 120 k€' })).toBeInTheDocument();
  expect(screen.getByText('Oct.')).toBeVisible();
  // The current month, last, stands out.
  expect(screen.getByText('128 k€').parentElement).toHaveAttribute('data-last');
  expect(screen.getByText('98 k€').parentElement).not.toHaveAttribute('data-last');
  expect(screen.getByText('Objectif 120 k€')).toBeVisible();
  expect(await axeViolations(document.body)).toEqual([]);
});

it('draws no goal without one, and says the amounts as asked', () => {
  renderUi(
    <HistogrammeMensuel label="Recouvré par mois" data={MONTHS} target={0} valueFormatter={thousands} describeValue={(amount) => `${amount / 100} €`} />,
  );
  expect(screen.getByRole('img', { name: 'Recouvré par mois : Sept. 98100 €, Oct. 114200 €, Nov. 128400 €' })).toBeInTheDocument();
  expect(screen.queryByText(/^Objectif/u)).toBeNull();
});
