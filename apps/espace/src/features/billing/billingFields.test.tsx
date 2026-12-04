import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, openAs } from '../../testing';

mockApi();

describe('the fields of « Créer depuis un modèle » (03/12/2026)', () => {
  it('writes a price as an amount and totals each line', async () => {
    openAs('ad', '/facturation');
    const price = await screen.findByLabelText('Prix unitaire HT, ligne 1');
    await userEvent.clear(price);
    await userEvent.type(price, '1200,5');
    await userEvent.tab();
    expect(price).toHaveValue('1 200,50');
    expect(screen.getByLabelText('Total HT, ligne 1')).toHaveTextContent(/1\s200,50\s€/u);
  });

  it('types the terms of a contract as a rate, an amount, a date and durations', async () => {
    openAs('ad', '/facturation');
    await userEvent.click(await screen.findByRole('button', { name: /^Contrat/ }));
    expect(screen.getByLabelText('Taux de commission')).toHaveValue('8');
    expect(screen.getByLabelText('Frais d’ouverture par dossier')).toHaveValue('15');
    expect(screen.getByRole('combobox', { name: 'Préavis de résiliation' })).toHaveValue('3 mois');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Reconductible' }));
    const sheet = screen.getByRole('article', { name: 'Aperçu du document' });
    expect(within(sheet).getByText(/12 mois, non reconductible/u)).toBeVisible();
    await userEvent.clear(screen.getByLabelText('Taux de commission'));
    await userEvent.type(screen.getByLabelText('Taux de commission'), '9,5');
    expect(within(sheet).getByText(/Commission de 9,5 % HT/u)).toBeVisible();
  });
});
