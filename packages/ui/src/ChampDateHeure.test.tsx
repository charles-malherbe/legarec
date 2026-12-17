import '@testing-library/jest-dom/vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { ChampDateHeure } from './ChampDateHeure';
import { axeViolations, renderUi } from './testing';

afterEach(() => vi.useRealTimers());

function Harness({ initial = '', onChange }: { initial?: string; onChange: (value: string) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <ChampDateHeure
      label="Début programmé"
      help="Heure de Paris"
      value={value}
      min="2026-12-17T10:00:00.000Z"
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}
const show = (initial?: string) => {
  const changed = vi.fn();
  renderUi(<Harness initial={initial} onChange={changed} />);
  return changed;
};

it('shows an instant on the clocks of Paris, its label and its help linked', () => {
  show('2026-12-18T21:00:00.000Z');
  const field = screen.getByRole('button', { name: 'Début programmé' });
  expect(field).toHaveTextContent('18/12/2026 à 22:00');
  expect(field).toHaveAccessibleDescription('Heure de Paris');
});

it('is picked with the keyboard alone: opened, the day moved with the arrows, the time typed, then validated', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-17T10:00:00.000Z'));
  const changed = show();
  const user = userEvent.setup();
  await user.tab();
  expect(screen.getByRole('button', { name: 'Début programmé' })).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(screen.getByRole('dialog')).toBeVisible();
  // Before the first instant allowed, the days cannot be picked.
  expect(screen.getByRole('button', { name: '16 décembre 2026' })).toBeDisabled();
  // The focus enters the calendar on its month (the previous one is before the first instant allowed); then today, the
  // day the calendar offers first.
  const today = screen.getByRole('button', { name: '17 décembre 2026' });
  const path: string[] = [];
  for (let step = 0; step < 6 && document.activeElement !== today; step += 1) {
    await user.tab();
    path.push(document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName ?? '');
  }
  expect(path).toEqual(['Mois suivant', '17 décembre 2026']);
  await user.keyboard('{ArrowRight}');
  expect(screen.getByRole('button', { name: '18 décembre 2026' })).toHaveFocus();
  await user.keyboard('{Enter}');
  // The day picked, the hours come next by themselves.
  expect(screen.getByRole('spinbutton', { name: 'Heures' })).toHaveFocus();
  await user.keyboard('2200');
  await user.tab();
  expect(screen.getByRole('button', { name: 'Valider la date et l’heure' })).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(changed).toHaveBeenLastCalledWith('2026-12-18T21:00:00.000Z');
  expect(screen.getByRole('button', { name: 'Début programmé' })).toHaveTextContent('18/12/2026 à 22:00');
});

it('can be emptied, and passes axe open and closed', async () => {
  const changed = show('2026-12-18T21:00:00.000Z');
  expect(await axeViolations(document.body)).toEqual([]);
  await userEvent.click(screen.getByRole('button', { name: 'Effacer : Début programmé' }));
  expect(changed).toHaveBeenLastCalledWith('');
  await userEvent.click(screen.getByRole('button', { name: 'Début programmé' }));
  expect(await axeViolations(document.body)).toEqual([]);
});
