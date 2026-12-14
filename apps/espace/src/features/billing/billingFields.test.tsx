import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setCentsSeparator } from '@legarec/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { mockApi, openAs } from '../../testing';

mockApi();

describe('the fields of « Créer depuis un modèle » (03/12/2026)', () => {
  it('writes a price as an amount and totals each line', async () => {
    openAs('ad', '/facturation');
    const price = await screen.findByLabelText('Prix unitaire HT, ligne 1');
    await userEvent.clear(price);
    await userEvent.type(price, '1200,5');
    await userEvent.tab();
    // Typed with a comma or a point, written with the decimal point of every amount (13/12/2026).
    expect(price).toHaveValue('1 200.50');
    expect(screen.getByLabelText('Total HT, ligne 1')).toHaveTextContent(/1\s200\.50\s€/u);
    await userEvent.clear(price);
    await userEvent.type(price, '99.9');
    await userEvent.tab();
    expect(price).toHaveValue('99.90');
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
    // The fee is an amount: its decimal point, typed with a comma or a point (13/12/2026); the rate keeps its comma.
    await userEvent.clear(screen.getByLabelText('Frais d’ouverture par dossier'));
    await userEvent.type(screen.getByLabelText('Frais d’ouverture par dossier'), '15,5');
    expect(screen.getByLabelText('Frais d’ouverture par dossier')).toHaveValue('15.5');
    expect(within(sheet).getByText(/frais d’ouverture de 15\.5 € HT par dossier/u)).toBeVisible();
  });

  describe('under the comma chosen by the firm (14/12/2026)', () => {
    afterEach(() => setCentsSeparator('point'));

    it('writes the price and the fee with the comma, read with a point as well', async () => {
      setCentsSeparator('comma');
      openAs('ad', '/facturation');
      const price = await screen.findByLabelText('Prix unitaire HT, ligne 1');
      // The unit price of the template is prefilled with the comma too.
      expect((price as HTMLInputElement).value).toMatch(/^\d+,\d{2}$/u);
      await userEvent.clear(price);
      await userEvent.type(price, '1200.5');
      await userEvent.tab();
      expect(price).toHaveValue('1\u202f200,50');
      expect(screen.getByLabelText('Total HT, ligne 1')).toHaveTextContent(/1\s200,50\s€/u);
      await userEvent.click(screen.getByRole('button', { name: /^Contrat/ }));
      await userEvent.clear(screen.getByLabelText('Frais d’ouverture par dossier'));
      await userEvent.type(screen.getByLabelText('Frais d’ouverture par dossier'), '15.5');
      expect(screen.getByLabelText('Frais d’ouverture par dossier')).toHaveValue('15,5');
      const sheet = screen.getByRole('article', { name: 'Aperçu du document' });
      expect(within(sheet).getByText(/frais d’ouverture de 15,5 € HT par dossier/u)).toBeVisible();
    });
  });
});
