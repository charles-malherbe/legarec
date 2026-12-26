import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { Carte } from './Carte';
import { Champ } from './Champ';
import { DepotFichiers } from './DepotFichiers';
import { explained, Information } from './Information';
import { Reglage } from './Reglage';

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

it('is beside the title of a card, the label of a field and of a file drop, which keep their names', async () => {
  render(
    <>
      <Carte title="Barème" info="Ce que chaque facteur regarde." />
      <Champ label="Identifiant" info="Pour vous connecter." value="" onChange={() => {}} />
      <DepotFichiers label="Fichier" hint="CSV" info="Une case par contact." accept=".csv" files={[]} onChange={() => {}} />
    </>,
  );
  expect(screen.getByRole('heading', { name: 'Barème' })).toBeVisible();
  expect(screen.getByRole('textbox', { name: 'Identifiant' })).toBeVisible();
  expect(screen.queryByText('Pour vous connecter.')).toBeNull();
  for (const [title, text] of [
    ['Barème', 'Ce que chaque facteur regarde.'],
    ['Identifiant', 'Pour vous connecter.'],
    ['Fichier', 'Une case par contact.'],
  ] as const) {
    await userEvent.click(screen.getByRole('button', { name: `Informations : ${title}` }));
    expect(screen.getByRole('dialog', { name: title })).toHaveTextContent(text);
    await userEvent.keyboard('{Escape}');
  }
});

it('leaves a short text on the page and takes a long one, for a text written in the catalogue of the settings', () => {
  const short = 'Test : aucun courrier réel ne part. Production : les lettres et LRAR sont postées et facturées.';
  const long = `${short} ${short}`;
  expect(explained(short)).toEqual({ description: short });
  expect(explained(long)).toEqual({ info: long });
  render(
    <>
      <Reglage label="Mode" description={short} />
      <Reglage label="Banque" description={long} />
    </>,
  );
  expect(screen.getByText(short)).toBeVisible();
  expect(screen.queryByText(long)).toBeNull();
  expect(screen.getByRole('button', { name: 'Informations : Banque' })).toBeVisible();
});
