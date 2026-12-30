import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { ChampCouleur } from './ChampCouleur';

it('takes a colour from the picker or as it is typed, and only once it is one', async () => {
  const chosen = vi.fn();
  function Field() {
    const [value, setValue] = useState('#002B74');
    return (
      <ChampCouleur
        label="Couleur"
        value={value}
        onChange={(next) => {
          chosen(next);
          setValue(next);
        }}
      />
    );
  }
  render(<Field />);
  const typed = screen.getByRole('textbox', { name: 'Couleur' });
  await userEvent.clear(typed);
  await userEvent.type(typed, 'fcbe');
  expect(chosen).not.toHaveBeenCalled();
  await userEvent.type(typed, '03');
  expect(chosen.mock.calls).toEqual([['#FCBE03']]);
  // Left half-written: the colour stays the one it was.
  await userEvent.type(typed, '{Backspace}');
  fireEvent.blur(typed);
  expect(typed).toHaveValue('#FCBE03');
  fireEvent.change(screen.getByLabelText('Couleur : choisir dans la palette'), { target: { value: '#112233' } });
  expect(typed).toHaveValue('#112233');
});
