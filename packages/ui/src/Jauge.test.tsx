import { screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Jauge } from './Jauge';
import { axeViolations, renderUi } from './testing';

it('draws the rate as an image that says it, its figure written beside it', async () => {
  renderUi(
    <Jauge value={107} max={107} target={100} label="107 % de l’objectif du mois">
      <span>Nov. : 107 % de l’objectif</span>
    </Jauge>,
  );
  const image = screen.getByRole('img', { name: '107 % de l’objectif du mois' });
  // An image, not a meter whose value would stop at the end of its arc.
  expect(screen.queryByRole('meter')).toBeNull();
  expect(image.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  expect(screen.getByText('Nov. : 107 % de l’objectif')).toBeVisible();
  expect(await axeViolations(document.body)).toEqual([]);
});

it('marks the goal only when one is given', () => {
  const plain = renderUi(
    <Jauge value={54} label="Taux de recouvrement : 54 %">
      54 %
    </Jauge>,
  );
  expect(plain.container.querySelectorAll('svg path[fill="var(--data-2)"]')).toHaveLength(0);
  plain.unmount();
  const { container } = renderUi(
    <Jauge value={54} target={50} label="Taux de recouvrement : 54 %">
      54 %
    </Jauge>,
  );
  expect(container.querySelectorAll('svg path[fill="var(--data-2)"]')).toHaveLength(1);
});

it('takes the colour of a level from the theme when given one', () => {
  const { container } = renderUi(
    <Jauge value={62} label="Score BODACC 62 sur 100, risque élevé" tone="danger">
      62/100
    </Jauge>,
  );
  expect(container.innerHTML).toContain('var(--solid-danger)');
});
