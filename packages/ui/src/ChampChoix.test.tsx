import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { ChampChoix, CHOIX_MAX, type ChampChoixProps } from './ChampChoix';
import { axeViolations, renderUi } from './testing';

Element.prototype.scrollIntoView = vi.fn();
const OPTIONS = [
  { value: 'md', label: 'Matériaux Delta', hint: 'SIREN 552 100 554' },
  { value: 'ta', label: 'TransAlp Leasing' },
  { value: 'ez', label: 'Électricité Zéphyr' },
];
function Field(props: Partial<ChampChoixProps>) {
  const [value, setValue] = useState(props.value ?? '');
  return (
    <>
      <ChampChoix label="Créancier" options={OPTIONS} {...props} value={value} onChange={setValue} />
      <output data-testid="value">{value}</output>
    </>
  );
}
const field = () => screen.getByRole('combobox', { name: /^Créancier/ });
const value = () => screen.getByTestId('value').textContent;

it('finds an option without accents, and takes it with the keyboard alone', async () => {
  renderUi(<Field />);
  await userEvent.tab();
  expect(field()).toHaveFocus();
  await userEvent.keyboard('electricite');
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Électricité Zéphyr']);
  await waitFor(() => expect(screen.getByRole('option')).toHaveAttribute('data-combobox-selected'));
  expect(screen.getByText('1 résultat. Entrée pour choisir Électricité Zéphyr.')).toBeInTheDocument();
  await userEvent.keyboard('{Enter}');
  expect(value()).toBe('ez');
  expect(field()).toHaveValue('Électricité Zéphyr');
  expect(field()).toHaveAttribute('aria-expanded', 'false');
});

it('finds what is said under the label, and says when nothing matches', async () => {
  renderUi(<Field emptyText="Aucun créancier." />);
  await userEvent.type(field(), '552 100');
  expect(screen.getByRole('option')).toHaveTextContent('Matériaux Delta');
  await userEvent.type(field(), 'zzz');
  expect(screen.queryByRole('option')).toBeNull();
  expect(screen.getAllByText('Aucun créancier.')).toHaveLength(2);
});

it('forgets what is typed and left without choosing', async () => {
  renderUi(<Field value="md" />);
  await userEvent.type(field(), 'trans');
  await userEvent.tab();
  expect(value()).toBe('md');
  expect(field()).toHaveValue('Matériaux Delta');
});

it.each([
  [false, ''],
  [true, 'md'],
])('once emptied (required: %s), holds « %s »', async (required, expected) => {
  renderUi(<Field value="md" required={required} />);
  await userEvent.clear(field());
  await userEvent.tab();
  expect(value()).toBe(expected);
});

it('asks the API as one types, filters nothing itself and keeps the name of what is chosen', async () => {
  const asked = vi.fn();
  function Remote() {
    const [text, setText] = useState('');
    return (
      <Field
        options={text ? [{ value: 'x1', label: 'Bâtiplus SAS' }] : []}
        loading={false}
        onSearch={(next) => {
          asked(next);
          setText(next);
        }}
      />
    );
  }
  renderUi(<Remote />);
  await userEvent.type(field(), '83');
  expect(asked).toHaveBeenLastCalledWith('83');
  await userEvent.click(screen.getByRole('option', { name: 'Bâtiplus SAS' }));
  expect(value()).toBe('x1');
  // The list has gone back to nothing: the name stays.
  expect(asked).toHaveBeenLastCalledWith('');
  expect(field()).toHaveValue('Bâtiplus SAS');
});

it('draws fifty options at most, and says so', async () => {
  renderUi(<Field options={Array.from({ length: CHOIX_MAX + 10 }, (_, index) => ({ value: `${index}`, label: `Créancier ${index}` }))} />);
  await userEvent.click(field());
  expect(screen.getAllByRole('option')).toHaveLength(CHOIX_MAX);
  expect(screen.getByText('50 premiers résultats sur 60 : précisez votre recherche.')).toBeVisible();
});

it('links its label, its help and its error, and passes axe open or closed', async () => {
  const { rerender } = renderUi(<Field help="Parmi les vôtres." />);
  expect(field()).toHaveAccessibleDescription('Parmi les vôtres.');
  expect(await axeViolations(document.body)).toEqual([]);
  await userEvent.click(field());
  expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(3);
  expect(await axeViolations(document.body)).toEqual([]);
  rerender(<></>);
  renderUi(<Field error="Choisissez un créancier." />);
  expect(field()).toHaveAccessibleDescription('Choisissez un créancier.');
  expect(field()).toBeInvalid();
});
