import { screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ListeBarres } from './ListeBarres';
import { axeViolations, renderUi } from './testing';

const AGING = [
  { name: 'Non échu', value: 400 },
  { name: '0 – 30 jours', value: 300 },
  { name: 'Plus de 90 jours', value: 0 },
];

it('writes each name and value, and says them all to screen readers', async () => {
  renderUi(<ListeBarres label="Encours par ancienneté" data={AGING} valueFormatter={(value) => `${value} €`} />);
  expect(screen.getByRole('img', { name: 'Encours par ancienneté : Non échu 400 €, 0 – 30 jours 300 €, Plus de 90 jours 0 €' })).toBeVisible();
  expect(screen.getByText('0 – 30 jours')).toBeVisible();
  expect(screen.getByText('300 €')).toBeVisible();
  expect(await axeViolations(document.body)).toEqual([]);
});

it('draws each bar at the exact share of the longest, behind its name', () => {
  renderUi(<ListeBarres label="Encours par ancienneté" data={AGING} />);
  const sizes = AGING.map((item) => screen.getByText(item.name).style.getPropertyValue('--liste-barres-taille'));
  expect(sizes).toEqual(['100%', '75%', '0%']);
  // The name keeps the whole line: a short bar never squeezes it.
  expect(screen.getByText('Plus de 90 jours').style.width).toBe('100%');
  // The figures in fr-FR by default.
  expect(screen.getByText('400')).toBeVisible();
});
