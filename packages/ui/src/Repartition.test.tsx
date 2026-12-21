import { screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Repartition } from './Repartition';
import { axeViolations, renderUi } from './testing';

const STATUSES = [
  { name: 'En relance', value: 31, color: 'var(--info)', href: '/dossiers?statut=REMINDING' },
  { name: 'Soldé', value: 12, color: 'var(--success)', href: '/dossiers?statut=SETTLED' },
  { name: 'Contentieux', value: 0, color: 'var(--danger)' },
];

it('draws the shares as a ring that says them, each figure written in the legend', async () => {
  renderUi(<Repartition label="Dossiers par statut" data={STATUSES} />);
  expect(screen.getByRole('img', { name: 'Dossiers par statut : En relance 31, Soldé 12, Contentieux 0' })).toBeInTheDocument();
  // A share whose list exists opens it; the figure is in the name of the link.
  expect(screen.getByRole('link', { name: 'En relance 31' })).toHaveAttribute('href', '/dossiers?statut=REMINDING');
  expect(screen.queryByRole('link', { name: /Contentieux/ })).toBeNull();
  expect(screen.getByText('Contentieux')).toBeVisible();
  expect(await axeViolations(document.body)).toEqual([]);
});

it('writes the values as asked', () => {
  renderUi(
    <Repartition label="Montants par statut" data={[{ name: 'Soldé', value: 1200, color: 'var(--success)' }]} valueFormatter={(value) => `${value} €`} />,
  );
  expect(screen.getByRole('img', { name: 'Montants par statut : Soldé 1200 €' })).toBeInTheDocument();
  // The figure, then its unit written smaller (Chiffre).
  expect(screen.getByText('1200').closest('strong')).toHaveTextContent('1200 €');
});

it('draws steps that follow each other as one bar, a share of nothing left out of it but written', async () => {
  const { container } = renderUi(<Repartition variant="bar" label="Dossiers par statut" data={STATUSES} />);
  const bar = screen.getByRole('img', { name: 'Dossiers par statut : En relance 31, Soldé 12, Contentieux 0' });
  expect([...bar.children].map((part) => (part as HTMLElement).style.flexGrow)).toEqual(['31', '12']);
  expect(screen.getByText('Contentieux')).toBeVisible();
  expect(container.querySelector('svg')).toBeNull();
  expect(await axeViolations(document.body)).toEqual([]);
});
