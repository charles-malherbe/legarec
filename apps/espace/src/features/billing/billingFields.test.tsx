import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setCentsSeparator } from '@legarec/contracts';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { mockApi, openAs } from '../../testing';

const server = mockApi();

/** The words of the page shown, the real document, without its styles. */
const page = () => {
  const frame = within(screen.getByRole('region', { name: 'Aperçu du document' })).getByTitle<HTMLIFrameElement>(/^(?:Facture|Devis|Contrat) /u);
  const body = new DOMParser().parseFromString(frame.srcdoc, 'text/html').body;
  body.querySelectorAll('style').forEach((item) => item.remove());
  return body.textContent.replace(/\s+/gu, ' ');
};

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
    await userEvent.click(await screen.findByRole('radio', { name: /^Contrat/ }));
    expect(screen.getByLabelText('Taux de commission')).toHaveValue('8');
    expect(screen.getByLabelText('Frais d’ouverture par dossier')).toHaveValue('15');
    expect(screen.getByRole('combobox', { name: 'Préavis de résiliation' })).toHaveValue('3 mois');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Reconductible' }));
    await waitFor(() => expect(page()).toMatch(/12 mois, non reconductible/u));
    await userEvent.clear(screen.getByLabelText('Taux de commission'));
    await userEvent.type(screen.getByLabelText('Taux de commission'), '9,5');
    await waitFor(() => expect(page()).toMatch(/9,5 % HT/u));
    // The fee is an amount: its decimal point, typed with a comma or a point (13/12/2026); the rate keeps its comma.
    await userEvent.clear(screen.getByLabelText('Frais d’ouverture par dossier'));
    await userEvent.type(screen.getByLabelText('Frais d’ouverture par dossier'), '15,5');
    expect(screen.getByLabelText('Frais d’ouverture par dossier')).toHaveValue('15.5');
    await waitFor(() => expect(page()).toMatch(/15\.5 € HT/u));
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
      await waitFor(() => expect(page()).toMatch(/15,5 € HT/u));
    });
  });
});

describe('the preview is the document itself (27/12/2026)', () => {
  it('shows the page of the PDF with what is typed, its provisional number and what the firm still has to fill in', async () => {
    openAs('ad', '/facturation');
    const label = await screen.findByLabelText('Désignation, ligne 1');
    await userEvent.clear(label);
    await userEvent.type(label, 'Frais de greffe');
    const price = screen.getByLabelText('Prix unitaire HT, ligne 1');
    await userEvent.clear(price);
    await userEvent.type(price, '100');
    await waitFor(() => expect(page()).toMatch(/Frais de greffe.*120\.00/u));
    expect(page()).toMatch(/N° de facture ?FA-2026-0118/u);
    // What the drawing never had: the payment terms and the due day of the model.
    expect(page()).toMatch(/Règlement/u);
    const preview = within(screen.getByRole('region', { name: 'Aperçu du document' }));
    expect(preview.getByText(/^À compléter avant d’émettre : /u)).toBeVisible();
    await userEvent.click(preview.getByRole('button', { name: 'Agrandir' }));
    expect(within(await screen.findByRole('dialog')).getByTitle(/^Facture FA-2026-0118/u)).toBeInTheDocument();
  });

  it('says so when the page cannot be written, and leaves the form as it is', async () => {
    server.use(http.post('/api/billing/preview', () => new HttpResponse(null, { status: 500 })));
    openAs('ad', '/facturation');
    expect(await screen.findByText('Aperçu indisponible')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Enregistrer le brouillon' })).toBeEnabled();
  });
});
