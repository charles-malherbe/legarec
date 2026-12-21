import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Bulle } from './Bulle';

describe('Bulle', () => {
  it('opens its details on a click, named by its title, and closes with Escape', async () => {
    render(
      <Bulle label="3 factures" ariaLabel="Factures de Bâtiplus" title="Factures du dossier">
        <p>F-2026-0712</p>
      </Bulle>,
    );
    const button = screen.getByRole('button', { name: 'Factures de Bâtiplus' });
    await userEvent.click(button);
    expect(await screen.findByRole('dialog', { name: 'Factures du dossier' })).toHaveTextContent('F-2026-0712');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button).toHaveFocus();
  });
});
