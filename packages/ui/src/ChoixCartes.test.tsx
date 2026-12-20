import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { ChoixCartes } from './ChoixCartes';

function Choice() {
  const [value, setValue] = useState('a');
  return (
    <ChoixCartes
      label="Type"
      value={value}
      layout="grid"
      options={[
        { value: 'a', label: 'Facture', hint: 'Commission', icon: 'invoice' },
        { value: 'b', label: 'Devis', hint: 'Prospects' },
      ]}
      onChange={setValue}
    />
  );
}

describe('ChoixCartes', () => {
  it('is a group of round choices, named, chosen with a click', async () => {
    render(<Choice />);
    const group = screen.getByRole('radiogroup', { name: 'Type' });
    expect(group).toBeVisible();
    expect(screen.getByRole('radio', { name: /^Facture/u })).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByRole('radio', { name: /^Devis/u }));
    expect(screen.getByRole('radio', { name: /^Devis/u })).toHaveAttribute('aria-checked', 'true');
  });
});
