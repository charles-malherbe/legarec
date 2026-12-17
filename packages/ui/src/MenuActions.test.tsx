import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { MenuActions } from './MenuActions';
import { axeViolations, renderUi } from './testing';

describe('MenuActions (17/12/2026)', () => {
  it('opens its menu from the keyboard and acts on the item chosen', async () => {
    const onPress = vi.fn();
    const { container } = renderUi(
      <MenuActions
        label="Plus d’actions"
        items={[
          { label: 'Envoyer une relance', onPress },
          { label: 'Proposer un échéancier', href: '/echeanciers' },
        ]}
      />,
    );
    const button = screen.getByRole('button', { name: /Plus d’actions/u });
    expect(await axeViolations(container)).toEqual([]);
    button.focus();
    await userEvent.keyboard('{Enter}');
    const item = await screen.findByRole('menuitem', { name: 'Envoyer une relance' });
    expect(screen.getByRole('menuitem', { name: 'Proposer un échéancier' })).toBeInTheDocument();
    await userEvent.click(item);
    expect(onPress).toHaveBeenCalledOnce();
  });
});
