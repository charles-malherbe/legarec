import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setCentsSeparator } from '@legarec/contracts';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { mockApi, documentText, openAs, sheetText } from '../../testing';
import { axeViolations } from '../../../../../packages/ui/src/testing';

const server = mockApi();

describe('the fields of the sheet (03/12/2026)', () => {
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
    await userEvent.click(await screen.findByRole('radio', { name: /^Contrat/ }));
    expect(screen.getByLabelText('Taux de commission')).toHaveValue('8');
    expect(screen.getByLabelText('Frais d’ouverture par dossier')).toHaveValue('15');
    expect(screen.getByRole('combobox', { name: 'Préavis de résiliation' })).toHaveValue('3 mois');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Reconductible' }));
    await waitFor(() => expect(sheetText()).toMatch(/12 mois, non reconductible/u));
    await userEvent.clear(screen.getByLabelText('Taux de commission'));
    await userEvent.type(screen.getByLabelText('Taux de commission'), '9,5');
    await waitFor(() => expect(sheetText()).toMatch(/9,5 % HT/u));
    // The fee is an amount: its decimal point, typed with a comma or a point (13/12/2026); the rate keeps its comma.
    await userEvent.clear(screen.getByLabelText('Frais d’ouverture par dossier'));
    await userEvent.type(screen.getByLabelText('Frais d’ouverture par dossier'), '15,5');
    expect(screen.getByLabelText('Frais d’ouverture par dossier')).toHaveValue('15.5');
    await waitFor(() => expect(sheetText()).toMatch(/15\.5 € HT/u));
  });

  describe('under the comma chosen by the firm (14/12/2026)', () => {
    afterEach(() => setCentsSeparator('point'));

    it('writes the price and the fee with the comma, read with a point as well', async () => {
      setCentsSeparator('comma');
      openAs('ad', '/facturation');
      const price = await screen.findByLabelText('Prix unitaire HT, ligne 1');
      // No amount is given as an example (24/12/2026).
      expect(price).toHaveValue('0');
      await userEvent.clear(price);
      await userEvent.type(price, '1200.5');
      await userEvent.tab();
      expect(price).toHaveValue('1\u202f200,50');
      expect(screen.getByLabelText('Total HT, ligne 1')).toHaveTextContent(/1\s200,50\s€/u);
      await userEvent.click(screen.getByRole('radio', { name: /^Contrat/ }));
      await userEvent.clear(screen.getByLabelText('Frais d’ouverture par dossier'));
      await userEvent.type(screen.getByLabelText('Frais d’ouverture par dossier'), '15.5');
      expect(screen.getByLabelText('Frais d’ouverture par dossier')).toHaveValue('15,5');
      await waitFor(() => expect(sheetText()).toMatch(/15,5 € HT/u));
    });
  });
});

describe('the sheet says what the document says (27/12/2026)', () => {
  it('prints the words of the PDF around its fields, its provisional number, and names what the firm still has to fill in', async () => {
    openAs('ad', '/facturation');
    const label = await screen.findByLabelText('Désignation, ligne 1');
    await userEvent.clear(label);
    await userEvent.type(label, 'Frais de greffe');
    const price = screen.getByLabelText('Prix unitaire HT, ligne 1');
    await userEvent.clear(price);
    await userEvent.type(price, '100');
    expect(sheetText()).toMatch(/N° de facture ?FA-2026-0118 ?provisoire/u);
    expect(sheetText()).toMatch(/Net à payer TTC ?120\.00/u);
    // The payment terms of the model, read from the page itself.
    await waitFor(() => expect(sheetText()).toMatch(/Règlement/u));
    expect(screen.getByText('À compléter avant d’émettre')).toBeVisible();
    const printed = await documentText();
    expect(printed).toMatch(/Frais de greffe.*120\.00/u);
    // Every sentence of the sheet is one of the document.
    const sheet = screen.getByRole('region', { name: 'Facture à remplir' });
    const sentences = [...sheet.querySelectorAll('[aria-busy] :is(p, h3)')].map((node) => node.textContent.replace(/\s+/gu, ' '));
    expect(sentences.length).toBeGreaterThan(2);
    for (const sentence of sentences) expect(printed).toContain(sentence);
  });

  it('says so when the words cannot be read, and leaves the sheet as it is', async () => {
    server.use(http.post('/api/billing/preview', () => new HttpResponse(null, { status: 500 })));
    openAs('ad', '/facturation');
    expect(await screen.findByText('Texte du modèle indisponible')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Enregistrer le brouillon' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Voir le document' })).toBeDisabled();
  });
});

describe('the sheet with the keyboard (27/12/2026)', () => {
  it('goes to the next line with Entrée, adds one after the last, and keeps the focus on the lines when one is removed', async () => {
    openAs('ad', '/facturation');
    const first = await screen.findByLabelText('Désignation, ligne 1');
    await userEvent.type(first, '{Enter}');
    expect(screen.getByLabelText('Désignation, ligne 2')).toHaveFocus();
    await userEvent.keyboard('Frais de greffe');
    await userEvent.type(screen.getByLabelText('Prix unitaire HT, ligne 1'), '{Enter}');
    expect(screen.getByLabelText('Prix unitaire HT, ligne 2')).toHaveFocus();
    await userEvent.keyboard('35,2');
    // Written as an amount even when Entrée leaves the field.
    await userEvent.keyboard('{Enter}');
    expect(screen.getByLabelText('Prix unitaire HT, ligne 2')).toHaveValue('35.20');
    expect(screen.getByLabelText('Désignation, ligne 3')).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer la ligne 3' }));
    expect(screen.getByLabelText('Désignation, ligne 2')).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer la ligne 1' }));
    expect(screen.getByLabelText('Désignation, ligne 1')).toHaveValue('Frais de greffe');
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer la ligne 1' }));
    expect(screen.getByRole('button', { name: 'Ajouter une ligne' })).toHaveFocus();
  });

  it('says in a few words what is missing, and leaves a blank line out', async () => {
    openAs('ad', '/facturation');
    const issue = await screen.findByRole('button', { name: 'Émettre la facture' });
    expect(screen.getByText('Indiquez un prix.')).toBeVisible();
    await userEvent.type(screen.getByLabelText('Prix unitaire HT, ligne 1'), '50');
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter une ligne' }));
    expect(issue).toBeEnabled();
    await userEvent.type(screen.getByLabelText('Prix unitaire HT, ligne 2'), '10');
    expect(screen.getByText('Nommez la ligne 2.')).toBeVisible();
    expect(issue).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Enregistrer le brouillon' })).toBeDisabled();
  });

  it('moves from one type to the next with the arrows, and opens a new sheet with N', async () => {
    openAs('ad', '/facturation');
    (await screen.findByRole('radio', { name: /^Facture/u })).focus();
    await userEvent.keyboard('{ArrowRight}');
    await waitFor(() => expect(screen.getByRole('radio', { name: /^Devis/u })).toHaveFocus());
    await userEvent.click(screen.getByRole('button', { name: /^Fermer la feuille/u }));
    expect(screen.queryByRole('region', { name: /à remplir$/u })).toBeNull();
    await userEvent.keyboard('n');
    expect(await screen.findByRole('region', { name: 'Facture à remplir' })).toBeVisible();
  });

  it('has no accessibility fault, on the white sheet and on the blue one', async () => {
    openAs('ad', '/facturation');
    const sheet = await screen.findByRole('region', { name: 'Facture à remplir' });
    expect(await axeViolations(sheet)).toEqual([]);
    await userEvent.click(screen.getByRole('radio', { name: /^Avoir/u }));
    const blue = await screen.findByRole('region', { name: 'Avoir à remplir' });
    await within(blue).findByLabelText(/^Motif/u);
    expect(blue).toHaveAttribute('data-ton', 'bleue');
    expect(await axeViolations(blue)).toEqual([]);
  });
});
