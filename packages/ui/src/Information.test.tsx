import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { Information } from './Information';

it('opens its details in a window named after its title, closed by its button or Escape (26/12/2026)', async () => {
  render(
    <Information title="Ordinateur">
      <p>Windows 10 et 11</p>
    </Information>,
  );
  expect(screen.queryByText('Windows 10 et 11')).toBeNull();
  const button = screen.getByRole('button', { name: 'Informations : Ordinateur' });
  await userEvent.click(button);
  expect(screen.getByRole('dialog', { name: 'Ordinateur' })).toHaveTextContent('Windows 10 et 11');
  await userEvent.click(screen.getByRole('button', { name: 'Fermer' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  await waitFor(() => expect(button).toHaveFocus());
  await userEvent.keyboard('{Enter}');
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull();
});
