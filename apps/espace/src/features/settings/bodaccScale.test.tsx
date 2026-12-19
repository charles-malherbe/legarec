import { BODACC_FACTORS, BODACC_SCALE, bodaccFactor } from '@legarec/contracts';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { mockApi, openAs } from '../../testing';

mockApi();

it('details the score of the BODACC under its switch: levels, whole scale, limits (19/12/2026)', async () => {
  const { container } = openAs('dev', '/parametres/techniques/bodacc');
  const bands = await screen.findByRole('list', { name: 'Niveaux du score' });
  expect(
    within(bands)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual(['Faible0 à 24', 'Moyen25 à 49', 'Élevé50 à 74', 'Critique75 à 100']);
  const scale = screen.getByRole('table', { name: 'Barème du score BODACC' });
  for (const factor of bodaccFactor.options) {
    const row = within(scale).getByRole('row', { name: new RegExp(`^${BODACC_FACTORS[factor].label}`, 'u') });
    for (const rule of BODACC_SCALE[factor].rules) expect(within(row).getByText(rule.when).nextElementSibling).toHaveTextContent(String(rule.points));
  }
  expect(await axeViolations(container)).toEqual([]);
});

it('adds up the findings chosen, stops at 100 and starts again from nothing', async () => {
  openAs('dev', '/parametres/techniques/bodacc');
  const sum = await screen.findByRole('table', { name: 'Calcul du score simulé' });
  const value = (label: string) => within(sum).getByRole('rowheader', { name: label }).parentElement!.lastElementChild!.textContent;
  expect(value('Somme des points')).toBe('0');
  await userEvent.selectOptions(screen.getByLabelText('Procédure collective'), 'Redressement judiciaire en cours · 60 points');
  await userEvent.selectOptions(screen.getByLabelText('Changements récents'), 'Un seul a changé · 5 points');
  expect([value('Procédure collective'), value('Changements récents'), value('Somme des points')]).toEqual(['60', '5', '65']);
  expect(screen.getByRole('img', { name: 'Score simulé : 65 sur 100, risque élevé' })).toBeVisible();
  expect(within(sum).queryByText('Score, plafonné à 100')).toBeNull();
  await userEvent.selectOptions(screen.getByLabelText('Radiation'), 'Radiation publiée · 80 points');
  expect([value('Somme des points'), value('Score, plafonné à 100')]).toEqual(['145', '100']);
  expect(screen.getByRole('img', { name: 'Score simulé : 100 sur 100, risque critique' })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Tout remettre à zéro' }));
  expect(value('Somme des points')).toBe('0');
});
